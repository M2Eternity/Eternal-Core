//! YouTube Music: the next song is made ready while the current one plays (Core 1.4.0, review "Music").
//!
//! Aster's player looks each song's audio up (yt-dlp) only when it is the song's turn, so every song starts
//! after a few seconds of silence. As soon as a song starts, Core looks the next one up in the background and
//! keeps the answer; when the queue reaches it, the player takes the answer instead of asking again. With
//! shuffle on, Core picks which song comes next at the same moment, and the player follows that pick.
//! Answers are kept 20 minutes (YouTube's audio addresses expire after a few hours). Two hooks in
//! youtube_music.rs call this module (UPSTREAM.md).

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use crate::youtube_audio::YouTubeAudio;

const KEEP: Duration = Duration::from_secs(20 * 60);

#[derive(Default)]
struct State {
    /// Looked-up audio by video id.
    ready: HashMap<String, (Instant, YouTubeAudio)>,
    /// Ids being looked up now.
    busy: Vec<String>,
    /// The id shuffle should play next, chosen when the current song started.
    shuffle_pick: Option<String>,
}

static STATE: LazyLock<Mutex<State>> = LazyLock::new(|| Mutex::new(State::default()));

/// The audio for `id`: the prepared answer when there is a fresh one, otherwise looked up now.
pub(crate) async fn resolve(app: tauri::AppHandle, id: String) -> Result<YouTubeAudio, String> {
    if let Ok(mut state) = STATE.lock() {
        if let Some((at, audio)) = state.ready.remove(&id) {
            if at.elapsed() < KEEP {
                crate::log::info("[core] YouTube Music: next song was ready");
                return Ok(audio);
            }
        }
    }
    crate::youtube_audio::resolve_youtube_audio(app, id).await
}

/// A song just started: prepare the one after it. `upcoming` is the queue after the current song, as video
/// ids, in order. With `shuffle`, one of them is picked now and remembered for [`shuffle_choice`].
pub(crate) fn ahead(app: &tauri::AppHandle, upcoming: Vec<String>, shuffle: bool) {
    if upcoming.is_empty() { return; }
    let next = if shuffle {
        let index = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default().subsec_nanos() as usize % upcoming.len();
        upcoming[index].clone()
    } else { upcoming[0].clone() };
    {
        let Ok(mut state) = STATE.lock() else { return };
        state.shuffle_pick = shuffle.then(|| next.clone());
        state.ready.retain(|_, (at, _)| at.elapsed() < KEEP);
        if state.ready.len() > 8 { state.ready.clear(); }
        if state.ready.contains_key(&next) || state.busy.contains(&next) { return; }
        state.busy.push(next.clone());
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        // A moment's grace, so the song that just started gets the network first.
        tokio::time::sleep(Duration::from_secs(3)).await;
        let result = crate::youtube_audio::resolve_youtube_audio(app, next.clone()).await;
        let Ok(mut state) = STATE.lock() else { return };
        state.busy.retain(|id| id != &next);
        match result {
            Ok(audio) => { state.ready.insert(next, (Instant::now(), audio)); }
            Err(_) => crate::log::info("[core] YouTube Music: couldn't prepare the next song; it will load on its turn"),
        }
    });
}

/// With shuffle on: where in `upcoming` the song picked by [`ahead`] is, if it is still there.
pub(crate) fn shuffle_choice(upcoming: &[String]) -> Option<usize> {
    let pick = STATE.lock().ok()?.shuffle_pick.take()?;
    upcoming.iter().position(|id| id == &pick)
}
