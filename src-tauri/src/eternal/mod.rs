//! Eternal's own Rust layer. Wired into Aster with two lines in lib.rs (`mod eternal;` and
//! `.plugin(eternal::init())`), so upstream merges stay clean. See docs/eternal/LAYOUT.md.
//!
//! New features go in their own modules under this folder, and their commands go on the plugin
//! below, not in lib.rs's `generate_handler!` list. A new command is also listed in build.rs
//! (the "eternal" InlinedPlugin) and called from the frontend as `invoke("plugin:eternal|<name>")`.

use tauri::{plugin::TauriPlugin, Runtime};

pub mod hltb;
pub(crate) mod store;

/// GitHub repository the in-app updater (aster_update.rs) reads releases from.
pub const UPDATE_REPOSITORY: &str = "M2Eternity/Eternal-Core";


#[tauri::command]
async fn hltb_lookup(name: String, app_id: Option<u32>) -> Result<Option<hltb::HltbTimes>, String> {
    if name.trim().is_empty() || name.len() > 200 { return Ok(None); }
    Ok(hltb::lookup(&name, app_id).await)
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    tauri::plugin::Builder::<R, ()>::new("eternal")
        .invoke_handler(tauri::generate_handler![hltb_lookup])
        .build()
}
