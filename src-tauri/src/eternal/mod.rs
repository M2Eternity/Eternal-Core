//! Eternal's own Rust layer. Wired into Aster with two lines in lib.rs (`mod eternal;` and
//! `.plugin(eternal::init())`), so upstream merges stay clean. See docs/eternal/LAYOUT.md.
//!
//! New features (Forge, RomM, …) go in their own modules under this folder, and their commands go
//! on the plugin below, not in lib.rs's `generate_handler!` list.

use tauri::{plugin::TauriPlugin, Runtime};

/// GitHub repository the in-app updater (aster_update.rs) reads releases from.
/// Change to "M2Eternity/Eternal-Aster" when the repos move to the M2Eternity org.
pub const UPDATE_REPOSITORY: &str = "M2ljay/Eternal-Aster";

/// Eternal's plugin. It has no commands yet. When adding the first one:
/// 1. list it in `invoke_handler` here,
/// 2. declare it in build.rs with `tauri_build::InlinedPlugin` for the "eternal" plugin,
/// 3. allow it in src-tauri/capabilities/eternal.json,
/// and call it from the frontend as `invoke("plugin:eternal|<command>")`.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    tauri::plugin::Builder::<R, ()>::new("eternal").build()
}
