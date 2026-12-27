//! Core 3.4.0 (boards M34Browser, Tour31Shop): shops and key sites open inside Core instead of in Edge in front of it.
//!
//! The shop's own page, left as it is, in a full-screen Core window with a profile of its own (web_profiles::SHOPS), so a
//! shop's sign-in never mixes with Steam's, Xbox's or Core's own page storage. The controller works as on Core's other web
//! windows (login_window::track: pointer on the left stick, hold Y for Core's keyboard, B closes). He signs in and pays on
//! the shop's own page; Core never fills in a card or a password and never presses Buy. When the shop sends him to a sign-in
//! that refuses any window that isn't a browser (Google, Apple), that page opens in Edge instead and Core's window closes;
//! Core comes back by itself when Edge closes (site_window::follow). When Core's window can't be made, Buy uses Edge as
//! before. Only the host and path are ever logged, never a query.
//!
//! Core 3.4.0, second round (boards Tour31Shop, M34Browser, M34Motion3): Core's top line above the page (the game, its
//! price at this shop and the steps Sign in, Pay, Your key) in a small window of Core's own (public/shop-bar.html), the
//! shop's window sitting right under it; the D-pad ring that jumps link to link with the pointer following, so A presses
//! it; X opens the page in Edge; and a sign-in that refuses Core's window (Google, Apple) asks "Open it in Edge / Stay
//! here" instead of Edge opening by itself (shop_window.js). The page itself is never restyled, filtered or filled in.

use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "core-shop";
static CURRENT: Mutex<Option<String>> = Mutex::new(None);
/// The sign-in page a shop asked for that refuses Core's window, until he answers the prompt.
static PENDING: Mutex<Option<String>> = Mutex::new(None);
/// The step shown on Core's top line (0: none yet).
static STEP: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);
/// The top line's height at 1080p (the drawing's 56 px), scaled to the screen.
const BAR_1080: f64 = 56.0;

fn log(text: &str) { crate::log::info(&format!("[core:shop] {text}")); }

fn where_(url: &Url) -> String { format!("{}{}", url.host_str().unwrap_or(url.scheme()), url.path()) }

/// Pure: sign-in pages that refuse an embedded window, so they go to Edge.
pub fn refuses_embedded(url: &Url) -> bool {
    matches!(url.host_str(), Some("accounts.google.com" | "appleid.apple.com" | "idmsa.apple.com"))
}

/// Pure: which of the top line's steps a shop's page is (1 Sign in, 2 Pay, 3 Your key), from its address alone; None
/// when the address says nothing (the step stays as it was).
pub fn step_for(url: &Url) -> Option<u8> {
    let text = format!("{}{}", url.host_str().unwrap_or_default(), url.path()).to_ascii_lowercase();
    let has = |words: &[&str]| words.iter().any(|word| text.contains(word));
    if has(&["thank", "success", "complete", "confirmation", "order-received", "/orders", "my-orders", "/library", "/keys", "/downloads"]) { Some(3) }
    else if has(&["checkout", "payment", "/pay", "/cart", "basket", "/order"]) { Some(2) }
    else if has(&["login", "signin", "sign-in", "sign_in", "/auth", "/account/sign", "register"]) { Some(1) }
    else { None }
}

/// Pure: a message from Core's script in the shop page, checked against this window's token.
#[derive(Debug, PartialEq)]
pub enum PageAsk { Point(i32, i32), Edge, OpenEdge, Stay }
pub fn page_ask(text: &str, token: &str) -> Option<PageAsk> {
    let rest = text.strip_prefix("core-shop:")?.strip_prefix(token)?.strip_prefix(':')?;
    match rest {
        "edge" => Some(PageAsk::Edge),
        "open-edge" => Some(PageAsk::OpenEdge),
        "stay" => Some(PageAsk::Stay),
        _ => {
            let (x, y) = rest.strip_prefix("point:")?.split_once(',')?;
            let (x, y) = (x.parse::<i32>().ok()?, y.parse::<i32>().ok()?);
            (0..=16384).contains(&x).then_some(())?;
            (0..=16384).contains(&y).then_some(())?;
            Some(PageAsk::Point(x, y))
        }
    }
}

/// A token for one window's messages: no script of the page can read it (it lives in Core's injected closure).
fn new_token() -> String {
    use std::hash::{BuildHasher, Hasher};
    let mut hasher = std::collections::hash_map::RandomState::new().build_hasher();
    hasher.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or_default());
    format!("{:016x}", hasher.finish())
}

fn accent(app: &AppHandle) -> String {
    app.try_state::<crate::store::AppState>().and_then(|state| {
        let user = state.user.lock().ok()?;
        let value = user.settings.aster.as_ref()?.get("accent")?.as_str()?;
        (value.len() == 7 && value.starts_with('#') && value[1..].bytes().all(|b| b.is_ascii_hexdigit())).then(|| value.to_owned())
    }).unwrap_or_else(|| "#E0314A".into())
}

/// Opens a page in Edge, closes Core's shop window, and brings Core back when Edge closes (as round one did for sign-ins).
fn to_edge(app: &AppHandle, label: &str, page: String, why: &str) {
    if let Ok(url) = Url::parse(&page) { log(&format!("{why}: opening {} in Edge", where_(&url))); }
    let app = app.clone();
    let label = label.to_string();
    // Not inside a WebView2 callback: it doesn't like a window closing under it.
    tauri::async_runtime::spawn(async move {
        #[cfg(windows)]
        {
            let follow = app.clone();
            let opened = tauri::async_runtime::spawn_blocking(move || {
                let before = super::site_window::before();
                let id = "core-shop:edge".to_string();
                crate::launcher::open_site_window(&follow, &page, id.clone()).map(|()| super::site_window::follow(follow, before, id))
            }).await;
            if !matches!(opened, Ok(Ok(()))) { log("Edge didn't open"); return; }
        }
        #[cfg(not(windows))]
        let _ = page;
        if let Some(window) = app.get_webview_window(&label) { let _ = window.close(); }
    });
}

fn update_bar(app: &AppHandle, label: &str, info: serde_json::Value) {
    if let Some(bar) = app.get_webview_window(&format!("{label}-bar")) {
        let _ = bar.eval(format!("window.coreBar && window.coreBar({info})"));
    }
}

/// Core's top line: a small window of Core's own across the top of the shop's screen; the shop's window right under it.
/// Without it (it couldn't be made), the shop stays full screen as before.
fn add_bar(app: &AppHandle, shop: &tauri::WebviewWindow, label: &str, info: serde_json::Value) {
    let Ok(Some(monitor)) = shop.current_monitor() else { return; };
    let (origin, size) = (*monitor.position(), *monitor.size());
    let bar_h = ((size.height as f64) * BAR_1080 / 1080.0).round().max(24.0) as u32;
    let made = WebviewWindowBuilder::new(app, format!("{label}-bar"), WebviewUrl::App("shop-bar.html".into()))
        .decorations(false).resizable(false).skip_taskbar(true).focused(false).focusable(false).visible(false)
        .title("Core").owner(shop).and_then(|builder| builder.build());
    let bar = match made { Ok(bar) => bar, Err(error) => { log(&format!("the top line couldn't be made ({error}); the shop stays full screen")); return; } };
    let _ = shop.set_fullscreen(false);
    let _ = shop.set_position(tauri::PhysicalPosition::new(origin.x, origin.y + bar_h as i32));
    let _ = shop.set_size(tauri::PhysicalSize::new(size.width, size.height.saturating_sub(bar_h)));
    let _ = bar.set_position(tauri::PhysicalPosition::new(origin.x, origin.y));
    let _ = bar.set_size(tauri::PhysicalSize::new(size.width, bar_h));
    let ready = bar.clone();
    let _ = ready.show();
    let _ = shop.set_focus();
    // The page may still be loading: fill it in now and again once it has had a moment.
    let _ = ready.eval(format!("window.coreBar && window.coreBar({info})"));
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(600)).await;
        let _ = ready.eval(format!("window.coreBar && window.coreBar({info})"));
    });
    log(&format!("top line up ({bar_h} px)"));
}

/// Pure: what Core's window may show. Web pages only; other schemes (an app link, a file) stay out.
pub fn allowed(url: &Url) -> bool { url.scheme() == "https" || url.scheme() == "about" || url.scheme() == "blob" }

/// Opens the shop's page in Core's own window. `name` is the window's title (the game); `offer` the top line's second
/// line ("$29.99 at Northwind Keys").
pub fn open(app: &AppHandle, url: &str, name: &str, offer: &str) -> Result<(), String> {
    let url = Url::parse(url).map_err(|error| error.to_string())?;
    if url.scheme() != "https" { return Err("Not a web page".into()); }
    if let Some(window) = CURRENT.lock().ok().and_then(|label| label.clone()).and_then(|label| app.get_webview_window(&label)) {
        if window.is_visible().unwrap_or(false) && window.navigate(url.clone()).is_ok() {
            let _ = window.set_focus();
            update_bar(app, window.label(), serde_json::json!({ "game": name, "offer": offer, "step": step_for(&url).unwrap_or(0) }));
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
    let offer: String = offer.chars().filter(|ch| !ch.is_control()).take(80).collect();
    let token = new_token();
    let script = format!("({})({}, {})", include_str!("shop_window.js"), serde_json::json!(token), serde_json::json!(accent(app)));
    STEP.store(step_for(&url).unwrap_or(0), std::sync::atomic::Ordering::Relaxed);
    let window = crate::login_window::configure(app, builder)
        .title(format!("{title} · Core"))
        .initialization_script(script)
        .on_navigation(move |next| {
            if refuses_embedded(next) {
                // Core 3.4.0 (M34Browser): asked, not done by itself. The page stays; the prompt chooses.
                log(&format!("{} won't sign in inside Core; asking whether to open it in Edge", next.host_str().unwrap_or_default()));
                if let Ok(mut pending) = PENDING.lock() { *pending = Some(next.to_string()); }
                let app = edge.clone();
                let label = closer_label.clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(window) = app.get_webview_window(&label) { let _ = window.eval("window.__coreShop && window.__coreShop.prompt()"); }
                });
                return false;
            }
            let ok = allowed(next);
            if !ok { log(&format!("kept a {}: link from leaving the window", next.scheme())); }
            else if let Some(step) = step_for(next) {
                if STEP.swap(step, std::sync::atomic::Ordering::Relaxed) != step {
                    update_bar(&edge, &closer_label, serde_json::json!({ "step": step }));
                }
            }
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
    listen_page(app, &window, &label, token);
    add_bar(app, &window, &label, serde_json::json!({ "game": title, "offer": offer, "step": STEP.load(std::sync::atomic::Ordering::Relaxed), "accent": accent(app) }));
    let handle = app.clone();
    let closed = label.clone();
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            if let Some(bar) = handle.get_webview_window(&format!("{closed}-bar")) { let _ = bar.destroy(); }
            if let Ok(mut pending) = PENDING.lock() { *pending = None; }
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

/// Core's script in the page asks for three things: move the pointer onto the ringed link (so A presses it), Edge with
/// this page (X), and the prompt's answer. Anything without this window's token is ignored.
#[cfg(windows)]
fn listen_page(app: &AppHandle, window: &tauri::WebviewWindow, label: &str, token: String) {
    use webview2_com::{take_pwstr, WebMessageReceivedEventHandler};
    use windows::core::PWSTR;
    let app = app.clone();
    let label = label.to_string();
    let hwnd = window.hwnd().map(|hwnd| hwnd.0 as usize).unwrap_or_default();
    let _ = window.with_webview(move |webview| unsafe {
        let Ok(core) = webview.controller().CoreWebView2() else { return; };
        let mut cookie = 0;
        let _ = core.add_WebMessageReceived(&WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()); };
            let mut raw = PWSTR::null();
            if args.TryGetWebMessageAsString(&mut raw).is_err() { return Ok(()); }
            match page_ask(&take_pwstr(raw), &token) {
                Some(PageAsk::Point(x, y)) => point_at(hwnd, x, y),
                Some(PageAsk::Edge) => {
                    if let Some(page) = app.get_webview_window(&label).and_then(|window| window.url().ok()) {
                        if page.scheme() == "https" { to_edge(&app, &label, page.to_string(), "X pressed"); }
                    }
                }
                Some(PageAsk::OpenEdge) => {
                    if let Some(page) = PENDING.lock().ok().and_then(|mut pending| pending.take()) { to_edge(&app, &label, page, "he chose Edge for the sign-in"); }
                }
                Some(PageAsk::Stay) => {
                    if let Ok(mut pending) = PENDING.lock() { *pending = None; }
                    log("he stayed in Core's window");
                }
                None => {}
            }
            Ok(())
        })), &mut cookie);
    });
}

#[cfg(not(windows))]
fn listen_page(_app: &AppHandle, _window: &tauri::WebviewWindow, _label: &str, _token: String) {}

/// The pointer onto a point of the shop's page (device pixels from its top left), kept inside the window.
#[cfg(windows)]
fn point_at(hwnd: usize, x: i32, y: i32) {
    use windows_sys::Win32::{Foundation::{POINT, RECT}, Graphics::Gdi::ClientToScreen, UI::WindowsAndMessaging::{GetClientRect, SetCursorPos}};
    if hwnd == 0 { return; }
    let window = hwnd as windows_sys::Win32::Foundation::HWND;
    let mut client = RECT { left: 0, top: 0, right: 0, bottom: 0 };
    let mut corner = POINT { x: 0, y: 0 };
    unsafe {
        if GetClientRect(window, &mut client) == 0 || ClientToScreen(window, &mut corner) == 0 { return; }
        let x = x.clamp(0, (client.right - 1).max(0));
        let y = y.clamp(0, (client.bottom - 1).max(0));
        SetCursorPos(corner.x + x, corner.y + y);
    }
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

    #[test]
    fn steps_come_from_the_address_and_messages_need_the_token() {
        let step = |url: &str| step_for(&Url::parse(url).unwrap());
        assert_eq!(step("https://shop.example/account/login?next=/cart"), Some(1));
        assert_eq!(step("https://shop.example/checkout/payment"), Some(2));
        assert_eq!(step("https://shop.example/checkout/thank-you"), Some(3));
        assert_eq!(step("https://shop.example/game/tide-runner"), None);
        assert_eq!(page_ask("core-shop:abc:point:120,48", "abc"), Some(PageAsk::Point(120, 48)));
        assert_eq!(page_ask("core-shop:abc:edge", "abc"), Some(PageAsk::Edge));
        assert_eq!(page_ask("core-shop:zzz:edge", "abc"), None);
        assert_eq!(page_ask("core-shop:abc:point:-5,10", "abc"), None);
        assert_eq!(page_ask("core-shop:abc:open-edge", "abc"), Some(PageAsk::OpenEdge));
        assert_ne!(new_token(), "");
    }
}
