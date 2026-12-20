//! Apps › YouTube stays signed in (Core 1.4.0, review "Apps, YouTube stays signed in").
//!
//! YouTube's TV page used a browser profile of its own ("youtube-site-webview"), apart from YouTube Music's,
//! and choosing to sign in on the TV page sent it to Google's sign-in page, which Google often refuses inside an
//! embedded browser. Now:
//! - the TV page uses YouTube Music's profile, so one sign-in covers both. Existing YouTube Music sign-ins keep
//!   working because nothing moves: the TV page simply opens in the profile YouTube Music already has (the old
//!   TV profile stays on disk, untouched).
//! - the TV page signs in its own way, from the phone: it shows a code to type at youtube.com/activate. If the
//!   page tries Google's sign-in page instead, Core stays on the TV page and tells the player to use the phone.
//! Core never reads, copies or stores the sign-in; it lives inside the browser profile. Two hooks in
//! site_viewer.rs (UPSTREAM.md).

use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{Emitter, Url};

/// The one browser profile YouTube and YouTube Music share (YouTube Music's, so its sign-in carries over).
pub(crate) const SHARED_PROFILE: &str = "youtube-music-webview";

static LAST_NOTICE: AtomicU64 = AtomicU64::new(0);

/// Google's interactive sign-in pages. Passive checks (`passive=…`) and the SetSID return stay allowed.
fn interactive_sign_in(url: &Url) -> bool {
    if url.host_str() != Some("accounts.google.com") { return false; }
    let passive = url.query_pairs().any(|(key, _)| key == "passive");
    let path = url.path().to_ascii_lowercase();
    !passive && ["/servicelogin", "/signin", "/v3/signin", "/accountchooser", "/addsession", "/o/oauth2"]
        .iter().any(|prefix| path.starts_with(prefix))
}

/// The TV page's navigation filter: Aster's own rule (`allowed`), minus Google's sign-in pages, which turn
/// into a nudge to sign in from the phone instead.
pub(crate) fn navigation(app: &tauri::AppHandle, url: &Url, allowed: bool) -> bool {
    if !allowed { return false; }
    if !interactive_sign_in(url) { return true; }
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    if now.saturating_sub(LAST_NOTICE.swap(now, Ordering::Relaxed)) > 5 {
        crate::log::info("[core] YouTube: Google's sign-in page held back; the TV page signs in from the phone");
        let _ = app.emit_to("main", "core-youtube-phone-sign-in", ());
    }
    false
}

#[cfg(test)]
mod tests {
    use super::interactive_sign_in;
    #[test]
    fn holds_back_only_interactive_sign_in() {
        let url = |value: &str| value.parse::<tauri::Url>().unwrap();
        assert!(interactive_sign_in(&url("https://accounts.google.com/ServiceLogin?service=youtube")));
        assert!(interactive_sign_in(&url("https://accounts.google.com/v3/signin/identifier?continue=x")));
        assert!(!interactive_sign_in(&url("https://accounts.google.com/ServiceLogin?passive=true&continue=x")));
        assert!(!interactive_sign_in(&url("https://accounts.youtube.com/accounts/SetSID")));
        assert!(!interactive_sign_in(&url("https://consent.google.com/ml")));
    }
}
