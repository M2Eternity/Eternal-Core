//! Core 2.4.0: Settings › Health › Music, the self-check (review 2.3.0: "signed in, the count in each list, one song
//! and one upload played silently for 5 seconds, a Next, with times; a red line names the broken step").
//!
//! Each step is one line with a tick or a cross and its time, and the same line goes to the log under
//! `[core:music] self-check`. Nothing is played aloud: the song and the Next are decoded from their addresses with
//! nothing sent to the speakers, and the upload plays in Core's YouTube Music page at volume 0 (only while nothing
//! else plays, since the page can hold one song at a time). Nothing from the account is read or logged.

use serde::Serialize;
use serde_json::{json, Value};
use std::time::{Duration, Instant};
use tauri::AppHandle;

#[derive(Serialize, Clone)]
struct Step { id: &'static str, state: &'static str, title: String, detail: String, ms: Option<u128> }

fn step(steps: &mut Vec<Step>, id: &'static str, state: &'static str, title: &str, detail: String, ms: Option<u128>) {
    let mark = match state { "ok" => "ok", "bad" => "FAILED", "warn" => "needs a look", _ => "skipped" };
    crate::log::info(&format!("[core:music] self-check: {title}: {mark}{}{}", if detail.is_empty() { String::new() } else { format!(" ({detail})") },
        ms.map(|ms| format!(", {ms} ms")).unwrap_or_default()));
    steps.push(Step { id, state, title: title.to_owned(), detail, ms });
}

/// The first song of a saved list that isn't an upload (`uploads`: the first upload).
fn first_song(lists: &Value, uploads: bool) -> Option<(String, String)> {
    let names: &[&str] = if uploads { &["uploads"] } else { &["songs"] };
    names.iter().flat_map(|name| lists[*name]["items"].as_array().cloned().unwrap_or_default()).find_map(|item| {
        let id = item["id"].as_str()?;
        let upload = item["upload"].as_bool() == Some(true);
        (item["kind"].as_str() == Some("song") && id.len() == 11 && upload == uploads).then(|| (id.to_owned(), item["title"].as_str().unwrap_or("").to_owned()))
    })
}

/// Runs every step. `quiet`: nothing is playing anywhere in Core (the upload step needs the page to itself).
#[tauri::command]
pub(crate) async fn music_self_check(app: AppHandle, quiet: bool) -> Result<Value, String> {
    let mut steps = Vec::new();
    crate::log::info("[core:music] self-check: started");
    // 1. Signed in, through Core's own YouTube Music page.
    let began = Instant::now();
    match crate::eternal::ytm_page::call(&app, "ready", json!({}), Duration::from_secs(40)).await {
        Ok(answer) if answer["signedIn"].as_bool() == Some(true) =>
            step(&mut steps, "signin", "ok", "Signed in to YouTube Music", String::new(), Some(began.elapsed().as_millis())),
        Ok(_) => {
            step(&mut steps, "signin", "bad", "Signed in to YouTube Music", "YouTube Music says you're signed out".into(), Some(began.elapsed().as_millis()));
            return Ok(json!({ "steps": steps }));
        }
        Err(error) => {
            step(&mut steps, "signin", "bad", "Signed in to YouTube Music", format!("Core's YouTube Music page didn't start ({})", error.chars().take(80).collect::<String>()), None);
            return Ok(json!({ "steps": steps }));
        }
    }
    // 2. The count in each list (the saved library; a list half read says so).
    let lists = crate::eternal::music_library::music_library_saved().await.unwrap_or(Value::Null);
    for (name, title, unit) in [("uploads", "Uploads", "songs"), ("songs", "Songs", "songs"), ("albums", "Albums", "albums"), ("uploadAlbums", "Upload albums", "albums"),
        ("artists", "Artists", "artists"), ("playlists", "Playlists", "playlists")] {
        let list = &lists[name];
        let count = list["items"].as_array().map_or(0, Vec::len);
        let pages = list["pages"].as_u64().unwrap_or(0);
        let (state, detail) = if list.is_null() { ("warn", "not read yet".to_owned()) }
            else if list["complete"].as_bool() == Some(true) { ("ok", format!("{count} {unit} in {pages} pages")) }
            else { ("warn", format!("{count} {unit} so far, stopped after {pages} pages")) };
        step(&mut steps, "count", state, title, detail, None);
    }
    // 3. One song, decoded silently for 5 s.
    let first = first_song(&lists, false);
    let next = lists["songs"]["items"].as_array().and_then(|items| items.iter().filter_map(|item| item["id"].as_str())
        .filter(|id| id.len() == 11).nth(1).map(str::to_owned));
    match first {
        None => step(&mut steps, "song", "warn", "A song plays", "no songs in your library to try".into(), None),
        Some((id, _)) => {
            let began = Instant::now();
            match crate::eternal::ytm_prefetch::source(app.clone(), id.clone()).await {
                Ok(crate::eternal::ytm_prefetch::Source::Stream(media)) => {
                    let lookup = began.elapsed().as_millis();
                    let host = app.clone();
                    let decoded = tauri::async_runtime::spawn_blocking(move || crate::eternal::ytm_native::decode_silently(&host, &media, 5.)).await
                        .map_err(|_| "decoder").and_then(|result| result);
                    match decoded {
                        Ok((sound, seconds)) if seconds >= 4.5 => step(&mut steps, "song", "ok", "A song plays",
                            format!("address in {lookup} ms, first sound {} ms after, {seconds:.1} s played silently", sound.as_millis()), Some(began.elapsed().as_millis())),
                        Ok((_, seconds)) => step(&mut steps, "song", "bad", "A song plays", format!("stopped after {seconds:.1} s (the download or the decoder)"), Some(began.elapsed().as_millis())),
                        Err(_) => step(&mut steps, "song", "bad", "A song plays", "its address was refused (the next lookups are fresh)".into(), Some(began.elapsed().as_millis())),
                    }
                }
                Ok(_) => step(&mut steps, "song", "warn", "A song plays", "the first song is one of your uploads; tried below".into(), None),
                Err(reason) => step(&mut steps, "song", "bad", "A song plays", format!("no address ({})", reason.chars().take(100).collect::<String>()), Some(began.elapsed().as_millis())),
            }
        }
    }
    // 4. A Next: the second song, made ready the way the player readies the next four, then its first sound.
    match next {
        None => step(&mut steps, "next", "skip", "Next", "your library has one song".into(), None),
        Some(id) => {
            let _ = crate::eternal::ytm_prefetch::source(app.clone(), id.clone()).await; // readied ahead, as while a song plays
            let began = Instant::now();
            match crate::eternal::ytm_prefetch::source(app.clone(), id.clone()).await {
                Ok(crate::eternal::ytm_prefetch::Source::Stream(media)) => {
                    let host = app.clone();
                    match tauri::async_runtime::spawn_blocking(move || crate::eternal::ytm_native::decode_silently(&host, &media, 1.)).await.map_err(|_| "decoder").and_then(|r| r) {
                        Ok((_, _)) => {
                            let ms = began.elapsed().as_millis();
                            step(&mut steps, "next", if ms < 1000 { "ok" } else { "warn" }, "Next", format!("press to sound {ms} ms, readied (target under 1 s)"), Some(ms));
                        }
                        Err(_) => step(&mut steps, "next", "bad", "Next", "the next song's address was refused".into(), Some(began.elapsed().as_millis())),
                    }
                }
                Ok(_) => step(&mut steps, "next", "skip", "Next", "the next song is an upload".into(), None),
                Err(reason) => step(&mut steps, "next", "bad", "Next", format!("no address ({})", reason.chars().take(100).collect::<String>()), None),
            }
        }
    }
    // 5. One upload, played silently in Core's YouTube Music page for 5 s.
    match (first_song(&lists, true), quiet) {
        (None, _) => step(&mut steps, "upload", "warn", "An upload plays", "no uploads in your library to try".into(), None),
        (Some(_), false) => step(&mut steps, "upload", "skip", "An upload plays", "skipped while music plays; run it again when it's quiet".into(), None),
        (Some((id, title)), true) => {
            let began = Instant::now();
            let host = app.clone();
            let played = tauri::async_runtime::spawn_blocking(move || -> Result<(u128, f64), &'static str> {
                let mut audio = crate::eternal::ytm_native::Audio::open_page(&host, &id, &title, 0., 0.)?;
                audio.volume(0.);
                let first = Instant::now();
                let mut sounded = None;
                while first.elapsed() < Duration::from_secs(25) {
                    std::thread::sleep(Duration::from_millis(200));
                    let at = audio.elapsed();
                    if at > 0.05 && sounded.is_none() { sounded = Some(began.elapsed().as_millis()); }
                    if at >= 5. || audio.failed() { break; }
                }
                let at = audio.elapsed();
                drop(audio); // the page stops
                Ok((sounded.unwrap_or(0), at))
            }).await.map_err(|_| "page").and_then(|result| result);
            match played {
                Ok((sound, at)) if at >= 4.5 => step(&mut steps, "upload", "ok", "An upload plays", format!("first sound {sound} ms after asking, {at:.1} s played silently"), Some(began.elapsed().as_millis())),
                Ok((_, at)) => step(&mut steps, "upload", "bad", "An upload plays", format!("Core's YouTube Music page stopped at {at:.1} s"), Some(began.elapsed().as_millis())),
                Err(error) if error == crate::eternal::ytm_native::ELSEWHERE => step(&mut steps, "upload", "warn", "An upload plays",
                    "YouTube Music is playing on another device".into(), Some(began.elapsed().as_millis())),
                Err(_) => step(&mut steps, "upload", "bad", "An upload plays", "Core's YouTube Music page didn't start it".into(), Some(began.elapsed().as_millis())),
            }
        }
    }
    crate::log::info("[core:music] self-check: done");
    Ok(json!({ "steps": steps }))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_check_tries_a_song_and_an_upload_from_the_right_lists() {
        let lists = json!({
            "songs": { "items": [{ "kind": "album", "id": "MPREb_x" }, { "kind": "song", "id": "aaaaaaaaaaa", "title": "A" }] },
            "uploads": { "items": [{ "kind": "song", "id": "bbbbbbbbbbb", "title": "B", "upload": true }] },
        });
        assert_eq!(first_song(&lists, false), Some(("aaaaaaaaaaa".into(), "A".into())));
        assert_eq!(first_song(&lists, true), Some(("bbbbbbbbbbb".into(), "B".into())));
        assert_eq!(first_song(&json!({}), true), None);
    }
}
