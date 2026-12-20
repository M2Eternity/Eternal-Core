//! Core 1.4.0, box art option 2 (Vonn's pick, board T13BoxArt2): Core draws its own console banner over clean
//! portrait art. Clean art comes from SteamGridDB with the player's own free key (the one Aster's artwork
//! settings already keep), through Aster's own emulation search (art::emulation_art_choices): the first portrait
//! cover without animation. With no key, or nothing found, the tile keeps its North American box scan, cropped
//! (the frontend does the crop and draws the banner: src/eternal/game/boxArt.tsx).
//!
//! The one region every box scan comes from (Settings › Emulation › Box art region) is read here by the
//! emulation scan (emulation_metadata.rs, one `Core:` line): it replaces each file's own region tag.

use std::sync::RwLock;
use tauri::{AppHandle, Manager};

static REGION: RwLock<Option<String>> = RwLock::new(None);

const REGION_FILE: &str = "core-boxart-region.txt";

fn region_file() -> std::path::PathBuf { crate::paths::get().data().join(REGION_FILE) }

/// The ROM region tag that stands for the player's one box art region ("usa", "europe", "japan", "world").
pub fn region() -> String {
    if let Some(value) = REGION.read().ok().and_then(|value| value.clone()) { return value; }
    let value = std::fs::read_to_string(region_file()).ok().map(|text| text.trim().to_owned())
        .filter(|text| ["usa", "europe", "japan", "world"].contains(&text.as_str()))
        .unwrap_or_else(|| "usa".to_owned());
    if let Ok(mut slot) = REGION.write() { *slot = Some(value.clone()); }
    value
}

/// The region the scan prefers for every file (Core: one region for all box art, North America unless changed).
pub fn preferred_region(_own: Option<&str>) -> String { region() }

/// Settings › Emulation › Box art region: "na", "eu", "jp" or "world". Takes effect at the next library scan.
pub fn set_region(choice: &str) -> Result<(), String> {
    let tag = match choice { "na" => "usa", "eu" => "europe", "jp" => "japan", "world" => "world", _ => return Err("Unknown region".into()) };
    std::fs::write(region_file(), tag).map_err(|error| format!("Couldn't save the region: {error}"))?;
    if let Ok(mut slot) = REGION.write() { *slot = Some(tag.to_owned()); }
    Ok(())
}

/// Clean portrait art for one game on one console: SteamGridDB's first still portrait cover. None without a
/// key or a match.
pub async fn clean(app: &AppHandle, title: &str, console: &str) -> Result<Option<String>, String> {
    let key = app.state::<crate::store::AppState>().user.lock().map_err(|_| "busy")?.settings.steamgriddb_key.trim().to_owned();
    if key.is_empty() { return Ok(None); }
    let choices = crate::art::emulation_art_choices(&key, "cover", title, console).await?;
    Ok(choices.into_iter()
        .filter(|choice| !choice.animated && choice.url.starts_with("https://"))
        .find(|choice| match (choice.width, choice.height) { (Some(w), Some(h)) => h > w, _ => true })
        .map(|choice| choice.url))
}
