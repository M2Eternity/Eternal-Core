//! Buying on Steam inside Core: the game's Steam store page in a full-screen Core window, signed in
//! with the session of Core's own Steam sign-in (the same WebView profile), instead of sending the
//! player to the Steam client's desktop store. Escape (or the pad's B, routed like the sign-in
//! windows) closes it. Steam's own page does the buying, wishlist and checkout.

use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "core-steam-store";

fn page(appid: u32, wishlist: bool) -> Result<Url, String> {
    let anchor = if wishlist { "#add_to_wishlist_area" } else { "#game_area_purchase" };
    Url::parse(&format!("https://store.steampowered.com/app/{appid}/{anchor}")).map_err(|error| error.to_string())
}

/// Where the store window may go: Steam's own sites and https pages (payment providers at checkout).
/// steam:// links would open the Steam client, which this window exists to avoid.
fn allowed(url: &Url) -> bool {
    url.scheme() == "https" || url.scheme() == "about"
}

pub fn open(app: &AppHandle, appid: u32, wishlist: bool) -> Result<(), String> {
    let url = page(appid, wishlist)?;
    if let Some(window) = app.get_webview_window(LABEL) {
        window.navigate(url).map_err(|error| error.to_string())?;
        let _ = window.set_focus();
        return Ok(());
    }
    let builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(url))
        .data_directory(crate::paths::get().main_webview().to_path_buf());
    let window = crate::login_window::configure(app, builder)
        .title("Steam Store · Core")
        .on_navigation(allowed)
        .build()
        .map_err(|error| error.to_string())?;
    crate::login_window::track(&window);
    let _ = window.set_focus();
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn store_window_stays_on_the_web() {
        assert!(super::allowed(&tauri::Url::parse("https://checkout.steampowered.com/checkout/").unwrap()));
        assert!(!super::allowed(&tauri::Url::parse("steam://store/10").unwrap()));
    }
}
