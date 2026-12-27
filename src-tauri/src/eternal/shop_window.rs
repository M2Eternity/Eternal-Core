//! Core 3.4.0 (boards M34Browser, Tour31Shop): shops and key sites open inside Core instead of in Edge in front of it.
//!
//! The shop's own page, left as it is, in a full-screen Core window with a profile of its own (web_profiles::SHOPS), so a
//! shop's sign-in never mixes with Steam's, Xbox's or Core's own page storage. The controller works as on Core's other web
//! windows (login_window::track: pointer on the left stick, hold Y for Core's keyboard, B closes). He signs in and pays on
//! the shop's own page; Core never fills in a card or a password and never presses Buy. When the shop sends him to a sign-in
//! that refuses any window that isn't a browser (Google, Apple), that page opens in Edge instead and Core's window closes;
//! Core comes back by itself when Edge closes (site_window::follow). When Core's window can't be made, Buy uses Edge as
//! before. Only the host and path are ever logged, never a query.

use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "core-shop";
static CURRENT: Mutex<Option<String>> = Mutex::new(None);

fn log(text: &str) { crate::log::info(&format!("[core:shop] {text}")); }

fn where_(url: &Url) -> String { format!("{}{}", url.host_str().unwrap_or(url.scheme()), url.path()) }

/// Pure: sign-in pages that refuse an embedded window, so they go to Edge.
pub fn refuses_embedded(url: &Url) -> bool {
    matches!(url.host_str(), Some("accounts.google.com" | "appleid.apple.com" | "idmsa.apple.com"))
}

/// Pure: what Core's window may show. Web pages only; other schemes (an app link, a file) stay out.
pub fn allowed(url: &Url) -> bool { url.scheme() == "https" || url.scheme() == "about" || url.scheme() == "blob" }

/// Opens the shop's page in Core's own window. `name` is the window's title (the game).
pub fn open(app: &AppHandle, url: &str, name: &str) -> Result<(), String> {
    let url = Url::parse(url).map_err(|error| error.to_string())?;
    if url.scheme() != "https" { return Err("Not a web page".into()); }
    if let Some(window) = CURRENT.lock().ok().and_then(|label| label.clone()).and_then(|label| app.get_webview_window(&label)) {
        if window.is_visible().unwrap_or(false) && window.navigate(url.clone()).is_ok() {
            let _ = window.set_focus();
            log(&format!("reused the open window for {}", where_(&url)));
            return Ok(());
        }
        let _ = window.destroy();
    }
    static NEXT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let label = format!("{LABEL}-{}", NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
    let builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(url.clone()))
        .data_directory(crate::eternal::web_profiles::profile(crate::eternal::web_profiles::SHOPS));
    let edge = app.clone();
    let closer_label = label.clone();
    let title: String = name.chars().filter(|ch| !ch.is_control()).take(80).collect();
    let window = crate::login_window::configure(app, builder)
        .title(format!("{title} · Core"))
        .on_navigation(move |next| {
            if refuses_embedded(next) {
                log(&format!("{} won't sign in inside Core; opening it in Edge", next.host_str().unwrap_or_default()));
                let app = edge.clone();
                let page = next.to_string();
                let label = closer_label.clone();
                // Not inside the navigation callback: WebView2 doesn't like a window closing under it.
                tauri::async_runtime::spawn(async move {
                    #[cfg(windows)]
                    {
                        let follow = app.clone();
                        let opened = tauri::async_runtime::spawn_blocking(move || {
                            let before = super::site_window::before();
                            let id = "core-shop:edge".to_string();
                            crate::launcher::open_site_window(&follow, &page, id.clone()).map(|()| super::site_window::follow(follow, before, id))
                        }).await;
                        if !matches!(opened, Ok(Ok(()))) { log("Edge didn't open the sign-in"); }
                    }
                    #[cfg(not(windows))]
                    let _ = page;
                    if let Some(window) = app.get_webview_window(&label) { let _ = window.close(); }
                });
                return false;
            }
            let ok = allowed(next);
            if !ok { log(&format!("kept a {}: link from leaving the window", next.scheme())); }
            ok
        })
        .on_page_load(|window, load| {
            if load.event() != tauri::webview::PageLoadEvent::Finished { return; }
            crate::login_window::apply_scrollbar(&window);
            log(&format!("showing {}", where_(load.url())));
        })
        .build()
        .map_err(|error| format!("WebView2 couldn't make the window: {error}"))?;
    crate::login_window::track(&window);
    if let Ok(mut current) = CURRENT.lock() { *current = Some(label.clone()); }
    let handle = app.clone();
    let closed = label.clone();
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            if let Ok(mut current) = CURRENT.lock() { if current.as_deref() == Some(closed.as_str()) { *current = None; } }
            log("shop window closed");
            // Core has the screen back: the after-buy check (a key on the clipboard, a new game) runs as for the Steam window.
            let _ = handle.emit("core-store-window-closed", "shop");
        }
    });
    let _ = window.set_focus();
    log(&format!("opened {} ({label})", where_(&url)));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn google_and_apple_sign_ins_go_to_edge_and_only_web_pages_stay() {
        assert!(refuses_embedded(&Url::parse("https://accounts.google.com/o/oauth2/auth").unwrap()));
        assert!(refuses_embedded(&Url::parse("https://appleid.apple.com/auth").unwrap()));
        assert!(!refuses_embedded(&Url::parse("https://www.fanatical.com/en/game/x").unwrap()));
        assert!(allowed(&Url::parse("https://www.gamesplanet.com/").unwrap()));
        assert!(!allowed(&Url::parse("steam://run/10").unwrap()));
        assert!(!allowed(&Url::parse("file:///C:/x").unwrap()));
    }
}
