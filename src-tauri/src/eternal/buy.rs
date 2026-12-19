//! Buy (Core 1.3.0): the three ways to pay for a Steam store game, each on the seller's own page. Core never
//! fills in payment details and never signs in anywhere.
//!
//! - Steam: Steam's own store page for the game in Big Picture (steam://store/<appid> once Big Picture is up),
//!   where Steam's controller checkout and the saved payment are.
//! - The cheapest store and the key site: the shop's page in its own Edge app window, opened and adopted like a
//!   website on the Apps tab (launcher::open_site_window). The address is the one IsThereAnyDeal or gg.deals
//!   gave for the game; the frontend only says which (it never handles a shop's address).
//! - After a key-site purchase, Steam's "Activate a product" (steam://open/activateproduct).

use tauri::AppHandle;

/// What Buy asks Edge to show.
#[derive(Debug, PartialEq)]
pub enum Shop { Store, Keys }

impl Shop {
    pub fn parse(which: &str) -> Option<Self> {
        match which { "store" => Some(Shop::Store), "keys" => Some(Shop::Keys), _ => None }
    }
}

/// The shop's address for a game, from the prices read last (Buy only offers a shop that has one).
fn shop_url(appid: u32, shop: &Shop) -> Option<String> {
    let gg = super::ggdeals::kept(appid).and_then(|prices| prices.url);
    let url = match shop {
        Shop::Store => super::itad::kept(appid).and_then(|prices| prices.store).and_then(|deal| deal.url).or(gg),
        // gg.deals' page lists the key shops with their prices; Vonn picks the cheapest there.
        Shop::Keys => gg.map(|url| if url.contains('#') { url } else { format!("{url}#keyshops") }),
    }?;
    allowed(&url).then_some(url)
}

/// Only https pages from the two price services' own links.
fn allowed(url: &str) -> bool {
    let Ok(parsed) = tauri::Url::parse(url) else { return false };
    let host = parsed.host_str().unwrap_or_default();
    parsed.scheme() == "https" && ["itad.link", "isthereanydeal.com", "gg.deals"].iter().any(|own| host == *own || host.ends_with(&format!(".{own}")))
}

pub async fn open_shop(app: AppHandle, appid: u32, shop: Shop) -> Result<(), String> {
    let url = shop_url(appid, &shop).ok_or("Core has no page for that shop yet")?;
    let id = format!("core-buy:{}:{appid}", if shop == Shop::Keys { "keys" } else { "store" });
    crate::log::info(&format!("[core] buy: {} page for app {appid} in Edge", if shop == Shop::Keys { "key site" } else { "store" }));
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

/// The game's page in Steam's own store, in Big Picture: Big Picture first when it isn't up (Steam too, if it
/// isn't running), then the store link, which Big Picture opens in its own store.
pub async fn steam_store(app: AppHandle, appid: u32) -> Result<(), String> {
    #[cfg(windows)]
    if !big_picture_open() {
        let steam_was_running = tauri::async_runtime::spawn_blocking(|| crate::steam_install::steam_running(&mut sysinfo::System::new()))
            .await.unwrap_or(false);
        crate::log::info(&format!("[core] buy: opening Big Picture (Steam running: {steam_was_running})"));
        crate::launcher::open_external_window(app.clone(), "steam://open/bigpicture".into()).await?;
        // Steam starting from cold takes a while; a running Steam opens Big Picture in a few seconds.
        let wait = if steam_was_running { 32 } else { 120 };
        let mut up = false;
        for _ in 0..wait {
            if big_picture_open() { up = true; break; }
            tokio::time::sleep(std::time::Duration::from_millis(250)).await;
        }
        crate::log::info(&format!("[core] buy: Big Picture {}", if up { "is up" } else { "not seen (title may differ), sending the store page anyway" }));
        // Big Picture takes its first link once its own home has drawn.
        tokio::time::sleep(std::time::Duration::from_millis(if up { 1500 } else { 500 })).await;
    }
    crate::log::info(&format!("[core] buy: Steam's store page for app {appid}"));
    crate::launcher::open_external_window(app, format!("steam://store/{appid}")).await
}

/// Steam's "Activate a product" (a key bought on a key site goes in there).
pub async fn activate(app: AppHandle) -> Result<(), String> {
    crate::log::info("[core] buy: Steam's Activate a product");
    crate::launcher::open_external_window(app, "steam://open/activateproduct".into()).await
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_the_price_services_links_open() {
        assert!(super::allowed("https://itad.link/abc/"));
        assert!(super::allowed("https://gg.deals/game/portal-2/#keyshops"));
        assert!(!super::allowed("http://gg.deals/game/x/"));
        assert!(!super::allowed("https://gg.deals.example.com/"));
        assert!(!super::allowed("https://example.com/?gg.deals"));
        assert_eq!(super::Shop::parse("keys"), Some(super::Shop::Keys));
    }
}
