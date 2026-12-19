//! Eternal's own Rust layer. Wired into Aster with two lines in lib.rs (`mod eternal;` and
//! `.plugin(eternal::init())`), so upstream merges stay clean. See docs/eternal/LAYOUT.md.
//!
//! New features go in their own modules under this folder, and their commands go on the plugin
//! below, not in lib.rs's `generate_handler!` list. A new command is also listed in build.rs
//! (the "eternal" InlinedPlugin) and called from the frontend as `invoke("plugin:eternal|<name>")`.

use tauri::{plugin::TauriPlugin, AppHandle, Wry};

pub mod hltb;
pub(crate) mod store;
pub mod steam_controller;
pub mod itad;
pub mod romm;
pub mod livetv;
pub mod direct_download;
pub mod store_window;
pub mod vault;
pub mod wishlist;

/// GitHub repository the in-app updater (aster_update.rs) reads releases from.
pub const UPDATE_REPOSITORY: &str = "M2Eternity/Eternal-Core";


#[tauri::command]
async fn hltb_lookup(name: String, app_id: Option<u32>) -> Result<Option<hltb::HltbTimes>, String> {
    if name.trim().is_empty() || name.len() > 200 { return Ok(None); }
    Ok(hltb::lookup(&name, app_id).await)
}

#[tauri::command]
async fn steam_controller_state() -> steam_controller::ControllerState {
    tauri::async_runtime::spawn_blocking(steam_controller::state).await
        .unwrap_or(steam_controller::ControllerState { present: false, steam_running: false })
}

#[tauri::command]
async fn steam_controller_start_steam() -> Result<(), String> {
    steam_controller::start_steam()
}

/// The player's Steam wishlist as store entries, in their order.
#[tauri::command]
async fn steam_wishlist(language: String) -> Result<Vec<crate::model::Game>, String> {
    let language: String = language.chars().filter(|ch| ch.is_ascii_alphanumeric() || *ch == '_').take(24).collect();
    wishlist::games(&language).await
}

/// Steam's store page for a game inside Core (signed in), optionally at its wishlist button.
#[tauri::command]
async fn steam_store_open(app: AppHandle, appid: u32, wishlist: Option<bool>) -> Result<(), String> {
    if appid == 0 { return Err("Not a Steam game".into()); }
    // An async command, so building the window doesn't block the main thread (WebView2 on Windows).
    store_window::open(&app, appid, wishlist.unwrap_or(false))
}

#[tauri::command]
async fn itad_prices(appid: u32, country: Option<String>) -> Result<Option<itad::Prices>, String> {
    itad::prices(appid, country.as_deref().unwrap_or("US")).await
}

/// Saves (or, with an empty value, removes) one of Core's secrets. Values never come back out.
#[tauri::command]
async fn secret_set(name: String, value: String) -> Result<(), String> {
    let value = value.trim();
    if !vault::valid(value) { return Err("That doesn't look right".into()); }
    vault::set(&name, value)?;
    if name.starts_with("livetv-") { livetv::forget(); } // Core 1.2.0: a new channel list or guide is read afresh
    Ok(())
}

/// Which of Core's secrets are set.
#[tauri::command]
async fn secret_status() -> Vec<String> {
    vault::NAMES.iter().filter(|name| vault::get(name).is_some()).map(|name| name.to_string()).collect()
}

#[tauri::command]
async fn romm_platforms(address: String) -> Result<Vec<romm::Platform>, String> {
    romm::platforms(&address).await
}

#[tauri::command]
async fn romm_download(address: String, platform: u64, console: String) -> Result<(), String> {
    romm::download_platform(address, platform, console).await
}

#[tauri::command]
fn romm_progress() -> romm::Progress { romm::progress() }

/// Core's RomM folder, for the emulation folder list.
#[tauri::command]
fn romm_folder() -> Option<String> {
    let folder = romm::folder()?;
    std::fs::create_dir_all(&folder).ok()?;
    Some(folder.to_string_lossy().into_owned())
}

/// Core 1.2.0: every game on the RomM server, for the Emulation tab.
#[tauri::command]
async fn romm_games(address: String, refresh: Option<bool>) -> Result<Vec<romm::ServerGame>, String> {
    romm::games(&address, refresh.unwrap_or(false)).await
}

#[tauri::command]
async fn romm_install(address: String, rom: u64) -> Result<(), String> {
    romm::install(address, rom).await
}

#[tauri::command]
fn romm_installs() -> Vec<romm::Install> { romm::installs() }

#[tauri::command]
fn romm_cancel(rom: u64) { romm::cancel(rom) }

#[tauri::command]
fn romm_clear_finished() { romm::clear_finished() }

/// Core 1.2.0 Live TV: the channels and the guide's state (src/eternal/livetv.rs).
#[tauri::command]
async fn livetv_load(refresh: Option<bool>) -> livetv::Status {
    livetv::load(refresh.unwrap_or(false)).await
}

#[tauri::command]
fn livetv_programmes(keys: Vec<String>, from: i64, to: i64) -> std::collections::HashMap<String, Vec<livetv::Programme>> {
    livetv::programmes(&keys, from, to)
}

#[tauri::command]
fn direct_download_add(request: direct_download::Request) -> Result<direct_download::Job, String> {
    direct_download::enqueue(request)
}

#[tauri::command]
fn direct_download_jobs() -> Vec<direct_download::Job> { direct_download::jobs() }

#[tauri::command]
fn direct_download_action(id: String, action: String) -> Result<(), String> {
    direct_download::act(&id, &action)
}

pub fn init() -> TauriPlugin<Wry> {
    tauri::plugin::Builder::<Wry, ()>::new("eternal")
        .invoke_handler(tauri::generate_handler![hltb_lookup, steam_controller_state, steam_controller_start_steam,
            steam_wishlist, steam_store_open, itad_prices, secret_set, secret_status,
            romm_platforms, romm_download, romm_progress, romm_folder,
            direct_download_add, direct_download_jobs, direct_download_action,
            romm_games, romm_install, romm_installs, romm_cancel, romm_clear_finished,
            livetv_load, livetv_programmes])
        .build()
}
