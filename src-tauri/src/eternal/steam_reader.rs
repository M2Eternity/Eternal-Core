//! Core 4.1.0 (his 4.0.1 tour, item 27): the one hidden page Steam's own reads share (steam_account_web.rs: friends, the
//! library, family, achievements). Aster makes a window for each read and destroys it after; a friends list takes two, and
//! each of them held Core's main thread for seconds. Here the window is made once and kept: a read sends it to its page, and
//! after the answer it rests on a blank one, so nothing of Steam's runs between reads. It closes five minutes after the last
//! read, at a sign-out, with Core, and after any read that failed (the next one starts from a new page, as before).
//!
//! The page's handlers belong to the window, and a read's answers belong to the read, so the handlers ask [`TURN`] whose turn
//! it is. Reads are one at a time already (steam_account_web.rs's HIDDEN).

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Manager, Url, WebviewWindow};

pub(crate) const LABEL: &str = "steam-community-read";
/// How long the page stays after its last read: the monitor reads the friends every minute or so.
const KEEP: Duration = Duration::from_secs(5 * 60);

/// What the read under way does with what its page says.
#[derive(Clone)]
pub(crate) struct Turn {
    /// A page finished loading.
    pub loaded: Arc<dyn Fn(&WebviewWindow, &Url) + Send + Sync>,
    /// The page wants to go to an address; false stops it there (the answers come back that way).
    pub allowed: Arc<dyn Fn(&Url) -> bool + Send + Sync>,
    pub closed: Arc<dyn Fn() + Send + Sync>,
}

struct Now { turn: Turn, /** A page of this read has begun to load. */ content: bool }
static TURN: Mutex<Option<Now>> = Mutex::new(None);
/// The window in use; one let go says nothing more to anyone.
static WINDOW: AtomicU64 = AtomicU64::new(0);
/// The window in use answered its last read and still stands.
static KEPT: AtomicBool = AtomicBool::new(false);
/// Bumped by every read, so a close planned after one only happens when none came since.
static READS: AtomicU64 = AtomicU64::new(0);

fn in_use(window: u64) -> bool { WINDOW.load(Ordering::Acquire) == window }
fn now(window: u64) -> Option<Turn> {
    if !in_use(window) { return None; }
    TURN.lock().ok()?.as_ref().map(|now| now.turn.clone())
}

/// Pure: whether a page event is this read's own page done loading. The blocked navigation that hands an answer back ends as a
/// "finished" load of the page already there, and a page of the read before can still finish: neither began in this read.
fn own_page(content: &mut bool, finished: bool) -> bool {
    if finished { std::mem::take(content) } else { *content = true; false }
}

fn page_event(window: u64, finished: bool) -> Option<Turn> {
    if !in_use(window) { return None; }
    let mut slot = TURN.lock().ok()?;
    let now = slot.as_mut()?;
    own_page(&mut now.content, finished).then(|| now.turn.clone())
}

/// The page, on its way to `url` for this read: the kept one, or a new one (made in a still moment unless `urgent`).
pub(crate) async fn open(app: &AppHandle, url: &Url, turn: Turn, urgent: impl Fn() -> bool) -> Result<WebviewWindow, String> {
    READS.fetch_add(1, Ordering::AcqRel);
    if let Ok(mut slot) = TURN.lock() { *slot = Some(Now { turn, content: false }); }
    if KEPT.swap(false, Ordering::AcqRel) {
        if let Some(window) = app.get_webview_window(LABEL) { if window.navigate(url.clone()).is_ok() { return Ok(window); } }
    }
    let this = WINDOW.fetch_add(1, Ordering::AcqRel) + 1;
    // One still there is closing (a close is not immediate), or was left behind by a read given up.
    for attempt in 0..60 {
        let Some(window) = app.get_webview_window(LABEL) else { break };
        if attempt == 20 { let _ = window.destroy(); }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    let _turn = super::hidden_view::turn("Steam's hidden page", urgent).await;
    let mut tries = 0;
    loop {
        tries += 1;
        match build(app, url, this) {
            Ok(window) => {
                window.on_window_event(move |event| {
                    if !matches!(event, tauri::WindowEvent::Destroyed) || !in_use(this) { return; }
                    KEPT.store(false, Ordering::Release);
                    if let Some(turn) = now(this) { (turn.closed)(); }
                });
                return Ok(window);
            }
            // Only the making is tried again, never a read.
            Err(error) if tries == 2 || app.get_webview_window(LABEL).is_some() => { crate::log::warn(&format!("[core:steam] the hidden page wasn't made: {error:?}")); return Err("no window".into()); }
            Err(_) => tokio::time::sleep(Duration::from_millis(650)).await,
        }
    }
}

/// Never shown, never focused, never in the taskbar.
fn build(app: &AppHandle, url: &Url, this: u64) -> tauri::Result<WebviewWindow> {
    let mut builder = tauri::WebviewWindowBuilder::new(app, LABEL, tauri::WebviewUrl::External(url.clone()))
        .data_directory(super::web_profiles::profile(super::web_profiles::STEAM));
    if let Some(args) = crate::login_window::browser_args(app) { builder = builder.additional_browser_args(args); }
    builder.title("Core").inner_size(980.0, 760.0).visible(false).focused(false).focusable(false).skip_taskbar(true)
        .on_page_load(move |view, page| {
            if let Some(turn) = page_event(this, page.event() == tauri::webview::PageLoadEvent::Finished) { (turn.loaded)(&view, page.url()); }
        })
        .on_navigation(move |url| {
            if url.host_str() != Some("aster.invalid") { return true; }
            now(this).is_some_and(|turn| (turn.allowed)(url))
        })
        .build()
}

/// The read is over. One that answered leaves the page for the next; a failed one closes it.
pub(crate) fn done(app: &AppHandle, window: &WebviewWindow, answered: bool) {
    if let Ok(mut slot) = TURN.lock() { *slot = None; }
    if !answered { let _ = window.destroy(); return; }
    // Nothing of Steam's keeps running between reads.
    if let Ok(blank) = Url::parse("about:blank") { if window.navigate(blank).is_err() { let _ = window.destroy(); return; } }
    KEPT.store(true, Ordering::Release);
    let read = READS.load(Ordering::Acquire);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(KEEP).await;
        if READS.load(Ordering::Acquire) == read && KEPT.swap(false, Ordering::AcqRel) { close_window(&app); }
    });
}

/// Core closes, or he signs out of Steam.
pub(crate) fn close_window(app: &AppHandle) {
    KEPT.store(false, Ordering::Release);
    if let Some(window) = app.get_webview_window(LABEL) { let _ = window.destroy(); }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_page_that_began_in_this_read_counts() {
        let mut content = false;
        assert!(!own_page(&mut content, true), "the blank page, or the page of the read before");
        assert!(!own_page(&mut content, false));
        assert!(own_page(&mut content, true), "its own page");
        assert!(!own_page(&mut content, true), "the blocked navigation that carried the answer");
    }

    #[test]
    fn a_window_let_go_says_nothing_more() {
        let said = Arc::new(AtomicU64::new(0));
        let heard = said.clone();
        let turn = Turn { loaded: Arc::new(|_, _| {}), allowed: Arc::new(|_| false), closed: Arc::new(move || { heard.fetch_add(1, Ordering::SeqCst); }) };
        let old = WINDOW.fetch_add(1, Ordering::AcqRel) + 1;
        *TURN.lock().unwrap() = Some(Now { turn, content: false });
        if let Some(turn) = now(old) { (turn.closed)(); }
        WINDOW.fetch_add(1, Ordering::AcqRel);
        assert!(now(old).is_none() && page_event(old, false).is_none());
        assert_eq!(said.load(Ordering::SeqCst), 1);
        *TURN.lock().unwrap() = None;
    }
}
