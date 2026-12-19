//! Core 1.3.0: where a RomM download goes so that Aster's own library refresh finds it.
//!
//! `refresh_emulation_library` (emulators.rs) only reads the game folders of the emulators that are set up
//! (each profile's `folder`), and only lists a file one of those emulators opens. Core 1.2.0 saved RomM games
//! in its own folder (%LOCALAPPDATA%\Core\RomM), which the refresh never reads, so a download ended in
//! "No new emulated games found". This module is declared inside emulators.rs (one `#[path]` line, a Core
//! hotspot) so it can ask the refresh's own private matching where a console's file belongs. The rest of
//! RomM lives in src/eternal/romm.rs.

use super::*;
use crate::emulation_catalog::{console_by_alias, console_by_id};

/// Where a console's game file goes, or why it can't be played yet.
pub(crate) enum Target {
    /// The folder to save the file in; Aster's refresh reads it for this console.
    Ready(PathBuf),
    /// No emulator for the console is set up. The console's usual emulator (preset id).
    NeedsEmulator(&'static str),
    /// The console's emulator is set up but doesn't open this kind of file. (preset, name)
    CantOpen(String, String),
    /// The console's emulator is set up but has no game folder Aster reads. (preset, name)
    NoFolder(String, String),
}

fn usual_folder(console: &str) -> &str { if console == "ps1" { "psx" } else { console } }

/// The folder for `file_name`, a `platform` game, among the folders Aster's library refresh reads.
pub(crate) fn target(settings: &crate::store::Settings, platform: &str, file_name: &str) -> Target {
    let Some(console) = console_by_id(platform) else { return Target::NeedsEmulator("") };
    let bindings = emulation_refresh_bindings(settings);
    let file = file_name.to_lowercase();
    for binding in &bindings {
        let mut base = PathBuf::from(&binding.folder);
        let mut key = binding.key.clone();
        // An EmuDeck-style library root is only read under its roms folder.
        if rom_discovery::emudeck_root(&base) == Some(base.as_path()) {
            base = base.join("roms");
            key.push_str("\\roms");
        }
        let named = base.file_name().and_then(|name| console_by_alias(&name.to_string_lossy())).map(|found| found.id);
        // Another console's folder is never used for this one.
        if named.is_some_and(|id| id != console.id) { continue; }
        let (dir, key) = if named.is_some() { (base, key) } else {
            // A folder of games for many consoles: the console's own subfolder (one already there, by any of
            // its names, else its usual name), which the scan reads as this console's.
            let child = fs::read_dir(&base).ok().into_iter().flatten().flatten()
                .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
                .map(|entry| entry.file_name().to_string_lossy().into_owned())
                .find(|name| console_by_alias(name).is_some_and(|found| found.id == console.id))
                .unwrap_or_else(|| usual_folder(console.id).to_owned());
            let key = format!("{key}\\{}", child.to_lowercase());
            (base.join(child), key)
        };
        let path = format!("{key}\\{file}");
        if refresh_path_allowed(settings, &path, console.id) && preferred_refresh_binding(&bindings, &path, console.id).is_some() {
            return Target::Ready(dir);
        }
    }
    // Why not: no emulator for the console, one that doesn't open the file, or one without a folder.
    let extension = Path::new(file_name).extension().and_then(|ext| ext.to_str()).unwrap_or_default();
    let set_up: Vec<Profile> = settings.aster.as_ref().and_then(|aster| aster.get("emulatorProfiles"))
        .and_then(serde_json::Value::as_array).into_iter().flatten().filter_map(|value| {
            let profile: Profile = serde_json::from_value(value.clone()).ok()?;
            if profile.executable.is_empty() || !Path::new(&profile.executable).is_file() { return None; }
            let preset = profile.preset.as_str();
            let fits = match value.get("platform").and_then(serde_json::Value::as_str) {
                Some(configured) => configured == console.id,
                None => console.default_emulator == preset || console.legacy_preset == Some(preset) || console.alternatives.contains(&preset)
                    || (preset == "retroarch" && has_retroarch_core(&profile, console.id)),
            };
            fits.then_some(profile)
        }).collect();
    let named = |profile: &Profile| (profile.preset.clone(), if profile.name.trim().is_empty() { profile.preset.clone() } else { profile.name.clone() });
    let Some(first) = set_up.first() else { return Target::NeedsEmulator(console.default_emulator) };
    match set_up.iter().find(|profile| profile.kind == "rpcs3" || profile.reads_format(extension)) {
        Some(profile) => { let (preset, name) = named(profile); Target::NoFolder(preset, name) }
        None => { let (preset, name) = named(first); Target::CantOpen(preset, name) }
    }
}
