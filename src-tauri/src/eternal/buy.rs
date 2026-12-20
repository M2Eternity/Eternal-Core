//! Buy (Core 1.3.0, reworked in 1.4.0): the three ways to pay for a Steam store game, each on the seller's own
//! page. Core never fills in payment details and never signs in anywhere.
//!
//! - "Cheapest • <shop>": an official shop that sells Steam keys (keyshops.rs), the game's page there, from
//!   IsThereAnyDeal's link or gg.deals' (ggdeals_page.rs), in its own Edge app window, opened and adopted like a
//!   website on the Apps tab (launcher::open_site_window). Edge's profile keeps Vonn's sign-ins at the shops.
//! - "Steam": the game in Steam's own store in Big Picture. While Core can see Steam's pages (Steam's UI connection,
//!   the same one Core uses for downloads), it watches for the store to close, as when Vonn backs out or finishes
//!   buying, and then closes Big Picture (if Core opened it) and comes back in front. Without that connection, or
//!   if Big Picture doesn't come up, the game's page opens in Core's own signed-in store window (store_window.rs).
//! - "Key Site • <site>": the key site's page for the game, from gg.deals' link, in an Edge app window.
//! - After a key site or the cheapest store, Steam's "Activate a product" with the key filled in, in Core's own
//!   store window (store_window::register_key).
//!
//! The frontend only names the way and the shop; the addresses stay here.

use tauri::AppHandle;
#[cfg(windows)]
use std::time::{Duration, Instant};
#[cfg(windows)]
use tauri::Emitter;

/// What Buy asks Edge to show.
#[derive(Debug, PartialEq)]
pub enum Shop { Store, Keys }

impl Shop {
    pub fn parse(which: &str) -> Option<Self> {
        match which { "store" => Some(Shop::Store), "keys" => Some(Shop::Keys), _ => None }
    }
}

/// The shop's address for a game, from the prices read last (Buy only offers a shop that has one).
fn shop_url(appid: u32, shop: &Shop, name: Option<&str>) -> Option<String> {
    let url = match shop {
        Shop::Store => {
            let itad = super::itad::kept(appid);
            let named = name.and_then(|name| {
                itad.as_ref().and_then(|prices| prices.stores.iter().find(|deal| deal.shop.eq_ignore_ascii_case(name)))
                    .and_then(|deal| deal.url.clone())
                    .or_else(|| super::ggdeals_page::link(appid, false, name))
            });
            named.or_else(|| itad.and_then(|prices| prices.store).and_then(|deal| deal.url))
                .or_else(|| super::ggdeals_page::kept(appid).and_then(|offers| offers.official.first().map(|offer| offer.url.clone())))
        }
        // The key site's own page for the game; with no page read, gg.deals' list of key sites.
        Shop::Keys => name.and_then(|name| super::ggdeals_page::link(appid, true, name))
            .or_else(|| super::ggdeals::kept(appid).and_then(|prices| prices.url)
                .map(|url| if url.contains('#') { url } else { format!("{url}#keyshops") })),
    }?;
    allowed(&url).then_some(url)
}

/// Only https pages from the two price services' own links.
fn allowed(url: &str) -> bool {
    let Ok(parsed) = tauri::Url::parse(url) else { return false };
    let host = parsed.host_str().unwrap_or_default();
    parsed.scheme() == "https" && ["itad.link", "isthereanydeal.com", "gg.deals"].iter().any(|own| host == *own || host.ends_with(&format!(".{own}")))
}

pub async fn open_shop(app: AppHandle, appid: u32, shop: Shop, name: Option<String>) -> Result<(), String> {
    let name: Option<String> = name.map(|name| name.chars().take(40).collect());
    let url = shop_url(appid, &shop, name.as_deref()).ok_or("Core has no page for that shop yet")?;
    let id = format!("core-buy:{}:{appid}", if shop == Shop::Keys { "keys" } else { "store" });
    crate::log::info(&format!("[core] buy: {} page for app {appid}{} in Edge", if shop == Shop::Keys { "key site" } else { "store" },
        name.as_deref().map(|name| format!(" ({name})")).unwrap_or_default()));
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || crate::launcher::open_site_window(&app, &url, id))
            .await.map_err(|error| error.to_string())?
    }
    #[cfg(not(windows))]
    { let _ = (app, url, id); Err("Only on Windows".into()) }
}

/// Steam Big Picture's window, by its title.
#[cfg(windows)]
fn big_picture_open() -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{FindWindowW, IsWindowVisible};
    ["Steam Big Picture Mode", "Steam Big Picture"].iter().any(|title| {
        let title: Vec<u16> = title.encode_utf16().chain(std::iter::once(0)).collect();
        let hwnd = unsafe { FindWindowW(std::ptr::null(), title.as_ptr()) };
        !hwnd.is_null() && unsafe { IsWindowVisible(hwnd) } != 0
    })
}

/// Steam's store and checkout pages open in Steam right now, as Steam's UI connection lists them. None when
/// Core can't see Steam's pages (the connection is off, or the port isn't Steam's own).
#[cfg(windows)]
async fn store_pages() -> Option<usize> {
    if !crate::steam_update_client::available() { return None; }
    let client = reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(2)).build().ok()?;
    let targets: Vec<serde_json::Value> = client.get("http://127.0.0.1:8080/json/list").send().await.ok()?
        .error_for_status().ok()?.json().await.ok()?;
    Some(targets.iter().filter(|target| target["type"].as_str() == Some("page"))
        .filter_map(|target| tauri::Url::parse(target["url"].as_str()?).ok())
        .filter(|url| matches!(url.host_str(), Some("store.steampowered.com" | "checkout.steampowered.com")))
        .count())
}

/// Waits for Steam's store to close (Vonn backed out or finished buying), then brings Core back: Big Picture
/// closes if Core opened it, Core comes to the front, and "core-buy-back" tells the frontend to look for the game.
#[cfg(windows)]
fn watch_store(app: AppHandle, appid: u32, close_big_picture: bool) {
    tauri::async_runtime::spawn(async move {
        let log = |text: &str| crate::log::info(&format!("[core] buy: {text}"));
        let start = Instant::now();
        let mut seen = false;
        while start.elapsed() < Duration::from_secs(30) {
            if store_pages().await.unwrap_or(0) > 0 { seen = true; break; }
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
        if !seen { log("Steam's store page wasn't seen; Big Picture stays as you leave it"); return; }
        log("watching Steam's store");
        let mut gone = 0;
        while start.elapsed() < Duration::from_secs(60 * 60) {
            tokio::time::sleep(Duration::from_secs(1)).await;
            match store_pages().await {
                Some(0) | None => gone += 1,
                Some(_) => gone = 0,
            }
            // Three quiet seconds: the store has closed rather than moved between its pages.
            if gone >= 3 { break; }
        }
        log(&format!("Steam's store closed; back to Core{}", if close_big_picture { " (closing Big Picture)" } else { "" }));
        if close_big_picture { let _ = crate::launcher::open_external("steam://close/bigpicture"); }
        tokio::time::sleep(Duration::from_millis(600)).await;
        crate::launcher::to_front(&app);
        let _ = app.emit("core-buy-back", appid);
    });
}

/// Buy › Steam. Answers where it went: "bigpicture" (watched, Core comes back by itself) or "window" (Core's own
/// store window; closing it brings Core back).
pub async fn steam_store(app: AppHandle, appid: u32) -> Result<&'static str, String> {
    #[cfg(windows)]
    {
        // Core can only bring itself back from Big Picture if it can see Steam's pages.
        if !crate::steam_update_client::available() {
            crate::log::info("[core] buy: Steam's UI connection is off; Steam's page opens in Core's store window");
            super::store_window::open(&app, appid, false)?;
            return Ok("window");
        }
        let was_open = big_picture_open();
        if !was_open {
            crate::log::info("[core] buy: opening Big Picture");
            crate::launcher::open_external_window(app.clone(), "steam://open/bigpicture".into()).await?;
            let mut up = false;
            for _ in 0..40 {
                if big_picture_open() { up = true; break; }
                tokio::time::sleep(Duration::from_millis(250)).await;
            }
            if !up {
                crate::log::info("[core] buy: Big Picture didn't come up; Steam's page opens in Core's store window");
                super::store_window::open(&app, appid, false)?;
                return Ok("window");
            }
            // Big Picture takes its first link once its own home has drawn.
            tokio::time::sleep(Duration::from_millis(1500)).await;
        }
        crate::log::info(&format!("[core] buy: Steam's store page for app {appid}"));
        crate::launcher::open_external_window(app.clone(), format!("steam://store/{appid}")).await?;
        watch_store(app, appid, !was_open);
        Ok("bigpicture")
    }
    #[cfg(not(windows))]
    {
        let _ = (app, appid);
        Err("Only on Windows".into())
    }
}

/// Steam's "Activate a product" in Core's own store window, with the key filled in when the frontend found one
/// on the clipboard. The key is never kept or logged.
pub fn activate(app: &AppHandle, key: Option<String>) -> Result<(), String> {
    let key = key.map(|key| key.trim().to_ascii_uppercase()).filter(|key| !key.is_empty());
    super::store_window::register_key(app, key.as_deref())
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_the_price_services_links_open() {
        assert!(super::allowed("https://itad.link/abc/"));
        assert!(super::allowed("https://gg.deals/game/portal-2/#keyshops"));
        assert!(super::allowed("https://gg.deals/redirect/123/"));
        assert!(!super::allowed("http://gg.deals/game/x/"));
        assert!(!super::allowed("https://gg.deals.example.com/"));
        assert!(!super::allowed("https://example.com/?gg.deals"));
        assert_eq!(super::Shop::parse("keys"), Some(super::Shop::Keys));
    }
}
