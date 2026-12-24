//! Core 3.2.0 (his 3.1.0 tour, E3 and E5, board Tour31Cores): Core sets up every emulator itself.
//!
//! Forge's extras, the picture settings, updates and "Ready" only work with copies Core installed (Core's own checked
//! packages, emulator_portable.rs, each pinned with a SHA-256 from the emulator's official release). EmuDeck's copies stay
//! exactly as they are. This module does the file work of moving one emulator to Core's copy:
//!
//! - `copies()`: for each emulator Core can install, where Core's own copy is (or will be) and whether it's there, with
//!   RetroArch's cores. Only emulators with a pinned package are listed; anything else stays on the readiness button.
//! - `copy_into_core()`: a restore point first (kept for good), then EmuDeck's saves, save states and the settings that
//!   name no EmuDeck folder (controller setups, per-game settings) are copied into Core's copy, never over a newer file
//!   there, and each copied file is checked (size and SHA-256) in its new place. Nothing is moved or deleted. The page then
//!   points the console's emulator at Core's copy (its program path set explicitly) and fetches system files from RomM.
//!
//! The emulators must be closed: an open one holds its memory cards and writes its settings when it quits.
//! Log lines: `[core:move] …` (paths and counts, nothing secret).

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Path, PathBuf};

use super::backup::{appdata_folders, emulator_folders, keeps, xemu_hdd, EmulatorPlace};
use super::emu_save_folders::{also, holds_saves, is_states, place, under, used, Place, SWITCH_PLAYERS};

/// The emulators Core installs from its own pinned packages (emulator_portable.rs `PORTABLE`).
const PRESETS: &[&str] = &["flycast", "xbased", "xemu", "ppsspp", "xenia", "pcsx2", "rpcs3", "retroarch", "dolphin", "cemu", "azahar", "eden",
    "vita3k", "duckstation", "mednafen", "shadps4", "mame",
    // Core 3.3.0: the three Aster 1.2 added packages for.
    "mgba", "mesen", "melonds"];

/// Core's own copy of one emulator.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CoreCopy {
    pub preset: String,
    /// The program, where Core's installer puts it (there or not yet).
    pub executable: String,
    pub installed: bool,
    /// RetroArch only: the cores Core's copy has, by console.
    pub cores: BTreeMap<String, String>,
}

/// Each emulator Core can install with a checked package, and its own copy.
pub fn copies() -> Vec<CoreCopy> {
    let root = crate::emulator_portable::directory();
    PRESETS.iter().filter_map(|preset| {
        let package = crate::emulator_portable::package(preset)?;
        let folder = root.join(preset);
        let program = folder.join(package_executable(&package));
        let installed = program.is_file();
        let cores = if *preset == "retroarch" && installed {
            crate::emulator_portable::retroarch_cores(&folder).into_iter().map(|(console, path)| (console.to_string(), path)).collect()
        } else { BTreeMap::new() };
        Some(CoreCopy { preset: preset.to_string(), executable: program.to_string_lossy().into_owned(), installed, cores })
    }).collect()
}

fn package_executable(package: &crate::emulator_portable::Package) -> &'static str { package.executable() }

/// What one move copied.
#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Moved {
    /// The restore point made first.
    pub point: Option<String>,
    pub saves: u32,
    pub states: u32,
    pub settings: u32,
    /// Files copied and found the same in their new place.
    pub checked: u32,
    /// Files Core's copy already had in a newer form (left as they are).
    pub kept: u32,
    /// Files that didn't copy or didn't check out (their names, inside the emulator's folder).
    pub failed: Vec<String>,
}

// ——— Where an emulator keeps things ———

/// Where an emulator's own data sits beside its program: Cemu, Vita3K and RPCS3 use a `portable` folder when it's there.
pub(crate) fn data_root(program: &Path, preset: &str) -> Option<PathBuf> {
    let base = program.parent()?.to_path_buf();
    if matches!(preset, "cemu" | "vita3k" | "rpcs3") && base.join("portable").is_dir() { return Some(base.join("portable")); }
    Some(base)
}

/// Pure: one of RetroArch's folder settings (`savefile_directory = ":\saves"`), resolved against its program folder.
/// "default", an empty value or a missing key is `default` beside the program; `:\` means the program's folder.
pub(crate) fn retroarch_dir(config: &str, key: &str, base: &Path, default: &str) -> PathBuf {
    let value = config.lines().find_map(|line| {
        let (name, value) = line.split_once('=')?;
        (name.trim() == key).then(|| value.trim().trim_matches('"').to_owned())
    }).unwrap_or_default();
    let value = value.trim();
    if value.is_empty() || value.eq_ignore_ascii_case("default") { return base.join(default); }
    if let Some(rest) = value.strip_prefix(":\\").or_else(|| value.strip_prefix(":/")) { return base.join(rest); }
    let path = PathBuf::from(value);
    if path.is_absolute() { path } else { base.join(value) }
}

fn read_text(path: &Path) -> String {
    std::fs::metadata(path).ok().filter(|meta| meta.len() <= 4 * 1024 * 1024).and_then(|_| std::fs::read_to_string(path).ok()).unwrap_or_default()
}

/// What to copy: each folder or card, where it goes in Core's copy, and whether it holds states.
type Pairs = Vec<(PathBuf, PathBuf, bool)>;

/// The save folders to copy, or why this copy has to stay as it is: a copy that was used but whose saves Core can't find is
/// never switched with none of them (Core 3.3.0). Its own settings say where they are (emu_save_folders.rs).
fn save_pairs(preset: &str, from: &Path, to: &Path) -> Result<Pairs, String> {
    const UNREAD: &str = "Core couldn't read where this copy keeps its saves, so it stays as it is";
    const NOWHERE: &str = "This copy has been used, but Core couldn't find where it keeps its saves, so it stays as it is";
    let to_root = data_root(to, preset).ok_or(UNREAD)?;
    let mut pairs = Vec::new();
    let mut found = false;
    let (beside, documents) = emulator_folders(preset);
    let appdata = appdata_folders(preset);
    let docs = if documents.is_empty() { None } else { super::core_folders::emulator_documents(preset, documents) };
    let roaming = std::env::var_os("APPDATA").map(PathBuf::from);
    for (index, relative) in beside.iter().enumerate() {
        let source = match place(preset, from, relative) {
            Place::Unread => return Err(UNREAD.into()),
            // Not made yet is fine; a folder whose own place is gone (a drive that isn't there) isn't.
            Place::Named(there) if !there.is_dir() => {
                if there.parent().is_some_and(Path::is_dir) { None }
                else { return Err(format!("This copy keeps its saves in {}, which isn't there now, so it stays as it is", there.display())); }
            }
            Place::Named(there) => Some(there),
            Place::Usual(here) if here.is_dir() => Some(here),
            // An emulator with two names in Documents (Mesen) lists its folders once for each.
            Place::Usual(_) => documents.iter().skip(index).step_by(beside.len()).filter_map(|doc| docs.as_ref().map(|base| base.join(doc))).find(|path| path.is_dir())
                .or_else(|| appdata.get(index).and_then(|app| roaming.as_ref().map(|base| base.join(app))).filter(|path| path.is_dir())),
        };
        let Some(source) = source else { continue };
        found |= holds_saves(relative);
        let target = place(preset, to, relative).path().ok_or("Core couldn't read where its own copy keeps saves, so nothing was switched")?;
        pairs.push((source, target, is_states(relative)));
    }
    for entry in also(preset, from) {
        if !entry.path.exists() { continue; }
        found |= !entry.states;
        pairs.push((entry.path, under(&to_root, &entry.into), entry.states));
    }
    if preset == "retroarch" {
        let config = read_text(&from.with_file_name("retroarch.cfg"));
        // The saves are beside the games, and Core's copy is told so too (RETROARCH_SORT_KEYS).
        found |= config_value(&config, "savefiles_in_content_dir").as_deref() == Some("true");
    }
    if preset == "xemu" { found |= xemu_hdd(from).is_some() || !super::xemu_files::names_a_disk(from); }
    if !found && !super::emu_own_saves::beside_games(preset) && used(preset, from) { return Err(NOWHERE.into()); }
    Ok(pairs)
}

/// The Switch players of both copies (Eden): theirs has to go in, or Core's copy shows no saves. Core's own is replaced only
/// while it has no saves; otherwise the copy stays as it is.
fn switch_players(from: &Path, to: &Path) -> Result<Option<PathBuf>, String> {
    let file = |program: &Path| place("eden", program, SWITCH_PLAYERS).path().map(|folder| under(&folder, r"su\avators\profiles.dat"));
    let (Some(theirs), Some(mine)) = (file(from).filter(|path| path.is_file()), file(to).filter(|path| path.is_file())) else { return Ok(None) };
    if same_file(&theirs, &mine) { return Ok(None); }
    let saves = place("eden", to, r"user\nand\user\save").path();
    if saves.is_some_and(|folder| holds_files(&folder, 6)) {
        return Err("Core's Eden already has saves of its own with another player, so this copy stays as it is".into());
    }
    Ok(Some(mine))
}

/// Whether a folder holds any file, a few folders down.
fn holds_files(folder: &Path, depth: u32) -> bool {
    std::fs::read_dir(folder).into_iter().flatten().flatten().any(|entry| match entry.file_type() {
        Ok(kind) if kind.is_dir() => depth > 0 && holds_files(&entry.path(), depth - 1),
        Ok(kind) => kind.is_file(),
        Err(_) => false,
    })
}

/// The settings to copy: controller setups and per-game settings, never a file that names EmuDeck's own folders (RetroArch's
/// retroarch.cfg, Dolphin.ini, PCSX2.ini stay Core's, which is what keeps EmuDeck's copy untouched).
fn settings_relatives(preset: &str) -> &'static [&'static str] {
    match preset {
        "retroarch" => &["config"],
        "dolphin" => &[r"User\Config\GFX.ini", r"User\Config\GCPadNew.ini", r"User\Config\WiimoteNew.ini", r"User\Config\Hotkeys.ini", r"User\GameSettings"],
        "pcsx2" => &["gamesettings", "inputprofiles"],
        "duckstation" => &["gamesettings", "inputprofiles"],
        "ppsspp" => &[r"memstick\PSP\SYSTEM\controls.ini"],
        "cemu" => &["controllerProfiles", "gameProfiles"],
        "azahar" => &[r"user\config\qt-config.ini"],
        "eden" => &[r"user\config\custom", r"user\input"],
        _ => &[],
    }
}

/// RetroArch's choices that decide where it looks for a save inside its folders (sorted by core or by game folder, or beside
/// the game, 3.3.0); they're carried over so Core's copy finds the saves it was given.
const RETROARCH_SORT_KEYS: &[&str] = &["sort_savefiles_enable", "sort_savestates_enable", "sort_savefiles_by_content_enable", "sort_savestates_by_content_enable",
    "savefiles_in_content_dir", "savestates_in_content_dir"];

/// Pure: `config` with each of `values` set (replaced where the key is there, added at the end where it isn't).
pub(crate) fn with_settings(config: &str, values: &[(String, String)]) -> String {
    let mut lines: Vec<String> = config.lines().map(str::to_owned).collect();
    for (key, value) in values {
        let line = format!("{key} = \"{value}\"");
        match lines.iter().position(|existing| existing.split_once('=').is_some_and(|(name, _)| name.trim() == key)) {
            Some(at) => lines[at] = line,
            None => lines.push(line),
        }
    }
    let mut out = lines.join("\n");
    out.push('\n');
    out
}

fn config_value(config: &str, key: &str) -> Option<String> {
    config.lines().find_map(|line| {
        let (name, value) = line.split_once('=')?;
        (name.trim() == key).then(|| value.trim().trim_matches('"').to_owned())
    })
}

// ——— Copying ———

struct Tally<'a> { moved: &'a mut Moved, copied: Vec<(PathBuf, PathBuf)>, seen: usize }

/// Copies the files of `from` into `to` (folders too, `keep` decides which folders), never over a newer file and never
/// deleting anything. Each copied file is remembered for the check.
fn copy_newer(from: &Path, to: &Path, preset: &str, inside: &Path, tally: &mut Tally, kind: Kind) {
    // Core 3.3.0: a folder that can't be read is a failure, never an empty one.
    let Ok(entries) = std::fs::read_dir(from) else { tally.moved.failed.push(inside.join(from.file_name().unwrap_or_default()).display().to_string()); return };
    // Core 3.3.0: his rule, nothing is ever saved to OneDrive.
    if super::core_folders::is_onedrive(to) { tally.moved.failed.push(to.display().to_string()); return; }
    if std::fs::create_dir_all(to).is_err() { tally.moved.failed.push(to.display().to_string()); return; }
    for entry in entries.flatten() {
        tally.seen += 1;
        if tally.seen > 200_000 { // Core 3.3.0: more than Core copies is said, never left out quietly
            let line = "more files than Core copies at once";
            if !tally.moved.failed.iter().any(|name| name == line) { tally.moved.failed.push(line.into()); }
            return;
        }
        let Ok(file_type) = entry.file_type() else { continue };
        if file_type.is_symlink() { continue; }
        let target = to.join(entry.file_name());
        let relative = inside.join(entry.file_name());
        if file_type.is_dir() {
            if keeps(preset, &relative) { copy_newer(&entry.path(), &target, preset, &relative, tally, kind); }
            continue;
        }
        copy_file(&entry.path(), &target, &relative, tally, kind);
    }
}

/// One file of it, by the same rules.
fn copy_file(from: &Path, target: &Path, relative: &Path, tally: &mut Tally, kind: Kind) {
    let source_time = std::fs::metadata(from).and_then(|meta| meta.modified()).ok();
    if let Ok(existing) = std::fs::metadata(target) {
        let newer_there = existing.modified().ok().zip(source_time).is_some_and(|(there, here)| there >= here);
        if newer_there { tally.moved.kept += 1; return; }
    }
    let part = target.with_file_name(format!("{}.core-copy", target.file_name().unwrap_or_default().to_string_lossy()));
    match std::fs::copy(from, &part).and_then(|_| std::fs::rename(&part, target)) {
        Ok(()) => {
            match kind { Kind::Saves => tally.moved.saves += 1, Kind::States => tally.moved.states += 1, Kind::Settings => tally.moved.settings += 1 }
            tally.copied.push((from.to_path_buf(), target.to_path_buf()));
        }
        Err(_) => {
            let _ = std::fs::remove_file(&part);
            tally.moved.failed.push(relative.display().to_string());
        }
    }
}

#[derive(Clone, Copy)]
enum Kind { Saves, States, Settings }

/// A file's SHA-256, for files up to 512 MB (bigger ones are checked by size alone).
fn digest(path: &Path) -> Option<[u8; 32]> {
    let size = std::fs::metadata(path).ok()?.len();
    if size > 512 * 1024 * 1024 { return None; }
    let mut file = std::fs::File::open(path).ok()?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 256 * 1024];
    loop {
        let read = file.read(&mut buffer).ok()?;
        if read == 0 { break; }
        hasher.update(&buffer[..read]);
    }
    let mut out = [0u8; 32];
    out.copy_from_slice(&hasher.finalize());
    Some(out)
}

/// Pure enough: the same size, and the same SHA-256 where both could be read.
fn same_file(a: &Path, b: &Path) -> bool {
    let (Ok(left), Ok(right)) = (std::fs::metadata(a), std::fs::metadata(b)) else { return false };
    if left.len() != right.len() { return false; }
    match (digest(a), digest(b)) { (Some(x), Some(y)) => x == y, _ => true }
}

fn running(names: &[String]) -> Option<String> {
    let mut system = sysinfo::System::new();
    system.refresh_processes_specifics(sysinfo::ProcessesToUpdate::All, true, sysinfo::ProcessRefreshKind::nothing());
    names.iter().find(|name| system.processes().values().any(|process| process.name().eq_ignore_ascii_case(name.as_str()))).cloned()
}

/// Copies one emulator's saves, save states and settings from `from` (EmuDeck's copy, or any Core doesn't own) into Core's
/// own copy `into`, after a restore point. Blocking: call it off the main thread.
pub fn copy_into_core(version: &str, backup_folder: &str, preset: &str, from: &str, into: &str) -> Result<Moved, String> {
    if !PRESETS.contains(&preset) { return Err("Core has no checked copy of that emulator".into()); }
    let (from_path, into_path) = (PathBuf::from(from), PathBuf::from(into));
    if !from_path.is_absolute() || !from_path.is_file() { return Err("The emulator to copy from isn't on this PC".into()); }
    if !crate::emulators::core_romm::cores_own_copy(preset, into) { return Err("That isn't Core's own copy of the emulator".into()); }
    if crate::emulators::core_romm::cores_own_copy(preset, from) { return Err("That one is already Core's own copy".into()); }
    // Core 3.3.0: mGBA's and melonDS's saves stay beside the games, which don't move, so Core's copy finds them. One that
    // keeps them in a folder of its own stays as it is: Core's copy wouldn't look there.
    if let Some(folder) = super::emu_own_saves::save_folder(preset, &from_path) {
        crate::log::info(&format!("[core:move] {preset}: not moved, its settings name a save folder of their own"));
        return Err(format!("This copy keeps its saves in {}, where Core's copy wouldn't look, so it stays as it is", folder.display()));
    }
    // Core 3.3.0: where every save is, before anything is made or copied; one Core can't find stops it here.
    let looked = save_pairs(preset, &from_path, &into_path)
        .and_then(|pairs| if preset == "eden" { switch_players(&from_path, &into_path).map(|mine| (pairs, mine)) } else { Ok((pairs, None)) });
    let (pairs, players) = match looked {
        Ok(found) => found,
        Err(why) => { crate::log::warn(&format!("[core:move] {preset}: not moved: {why}")); return Err(why); }
    };
    let names: Vec<String> = [&from_path, &into_path].iter().filter_map(|path| path.file_name()).map(|name| name.to_string_lossy().into_owned()).collect();
    if let Some(open) = running(&names) {
        crate::log::info(&format!("[core:move] {preset}: not started, {open} is open"));
        return Err(format!("Close {open} first, so its saves aren't in use"));
    }
    let point = super::backup::keep_before_move(version, backup_folder,
        &EmulatorPlace { preset: preset.into(), executable: from.into(), folders: Vec::new() },
        &EmulatorPlace { preset: preset.into(), executable: into.into(), folders: Vec::new() })?;
    let mut moved = Moved { point: Some(point.id.clone()), ..Moved::default() };
    let mut tally = Tally { moved: &mut moved, copied: Vec::new(), seen: 0 };
    // Core's Eden made its own player without a save: set aside (the restore point has it too), so theirs goes in.
    if let Some(mine) = players {
        std::fs::rename(&mine, mine.with_file_name("profiles.dat.core-before")).map_err(|_| "Couldn't bring the Switch player over, so nothing was switched")?;
    }
    for (source, target, states) in pairs {
        let kind = if states { Kind::States } else { Kind::Saves };
        if source.is_dir() { copy_newer(&source, &target, preset, Path::new(""), &mut tally, kind); continue; }
        // A single card (Dolphin, DuckStation).
        if target.parent().is_some_and(|parent| std::fs::create_dir_all(parent).is_ok()) {
            copy_file(&source, &target, Path::new(source.file_name().unwrap_or_default()), &mut tally, kind);
        } else { tally.moved.failed.push(target.display().to_string()); }
    }
    if let (Some(from_root), Some(to_root)) = (data_root(&from_path, preset), data_root(&into_path, preset)) {
        for relative in settings_relatives(preset) {
            // Core 3.3.0: Azahar's settings that keep the storage elsewhere name EmuDeck's folder; its saves are copied, not they.
            if preset == "azahar" && super::emu_save_folders::custom_storage(&read_text(&from_root.join(relative))) { continue; }
            let (source, target) = (from_root.join(relative), to_root.join(relative));
            if source.is_dir() { copy_newer(&source, &target, preset, Path::new(""), &mut tally, Kind::Settings); }
            else if source.is_file() && !target.exists() {
                if let Some(parent) = target.parent() { let _ = std::fs::create_dir_all(parent); }
                match std::fs::copy(&source, &target) {
                    Ok(_) => { tally.moved.settings += 1; tally.copied.push((source, target)); }
                    Err(_) => tally.moved.failed.push(relative.to_string()),
                }
            }
        }
        extras(preset, &from_path, &from_root, &to_root, &mut tally);
    }
    // The check: every file copied is the same in its new place.
    let copied = std::mem::take(&mut tally.copied);
    for (source, target) in &copied {
        if same_file(source, target) { tally.moved.checked += 1; }
        else { tally.moved.failed.push(target.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default()); }
    }
    crate::log::info(&format!("[core:move] {preset}: point {}, {} saves, {} states, {} settings copied, {} checked, {} newer in Core's copy kept, {} failed; from {} (left as it is) into {}",
        point.id, moved.saves, moved.states, moved.settings, moved.checked, moved.kept, moved.failed.len(),
        from_path.parent().map(|dir| dir.display().to_string()).unwrap_or_default(),
        into_path.parent().map(|dir| dir.display().to_string()).unwrap_or_default()));
    Ok(moved)
}

/// What a few emulators need beyond folders: which cards are in use, RetroArch's sort choices, the original Xbox's files, and
/// Xenia kept portable (its data beside the program, never in Documents or OneDrive).
fn extras(preset: &str, from: &Path, from_root: &Path, to_root: &Path, tally: &mut Tally) {
    match preset {
        // Core 3.3.0: which card is in which slot, so Core's copy reads the cards it was given and not empty ones.
        "pcsx2" | "duckstation" | "dolphin" | "flycast" => {
            let into = to_root.join(from.file_name().unwrap_or_default());
            let read = super::emu_save_folders::deciding_file;
            let (theirs, mine) = (read(preset, from), read(preset, &into));
            let (Some(Ok((_, theirs))), Some(Ok((file, mine)))) = (theirs, mine) else { return };
            let name = || file.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
            // Core's PCSX2 and DuckStation have settings from the day they're installed; ones holding only cards would be reset.
            if mine.is_empty() && matches!(preset, "pcsx2" | "duckstation") { tally.moved.failed.push(name()); return; }
            match super::emu_save_folders::carried(preset, &theirs, &mine) {
                Ok(None) => {}
                Ok(Some(next)) => {
                    let part = file.with_extension("ini.core-copy");
                    let written = file.parent().map(std::fs::create_dir_all).is_some_and(|made| made.is_ok())
                        && std::fs::write(&part, next).and_then(|()| std::fs::rename(&part, &file)).is_ok();
                    if written { tally.moved.settings += 1; } else { let _ = std::fs::remove_file(&part); tally.moved.failed.push(name()); }
                }
                Err(()) => tally.moved.failed.push(name()),
            }
        }
        "retroarch" => {
            let source = read_text(&from_root.join("retroarch.cfg"));
            let values: Vec<(String, String)> = RETROARCH_SORT_KEYS.iter()
                .filter_map(|key| config_value(&source, key).map(|value| (key.to_string(), value))).collect();
            if values.is_empty() { return; }
            let target = to_root.join("retroarch.cfg");
            let current = read_text(&target);
            // A settings file there that couldn't be read is never replaced by one holding only these lines.
            if current.is_empty() && std::fs::metadata(&target).is_ok_and(|meta| meta.len() > 0) {
                tally.moved.failed.push("retroarch.cfg".into());
                return;
            }
            let next = with_settings(&current, &values);
            let part = to_root.join("retroarch.cfg.core-copy");
            if std::fs::write(&part, next).and_then(|()| std::fs::rename(&part, &target)).is_ok() { tally.moved.settings += 1; }
            else { let _ = std::fs::remove_file(&part); tally.moved.failed.push("retroarch.cfg".into()); }
        }
        "xemu" => {
            // Every original Xbox save is inside the hard disk image. Core's xemu gets a copy of it and, 3.3.0, of the boot
            // ROM, the BIOS and the EEPROM beside it, each named in its settings: without them it can't start.
            let config = to_root.join("xemu.toml");
            let text = read_text(&config);
            // A settings file that doesn't read as TOML is never written over with one holding only these names.
            let Ok(mut document) = text.parse::<toml_edit::DocumentMut>() else { tally.moved.failed.push("xemu.toml".into()); return };
            if text.is_empty() && std::fs::metadata(&config).is_ok_and(|meta| meta.len() > 0) { tally.moved.failed.push("xemu.toml".into()); return; }
            let wanted = super::xemu_files::wanted(from, to_root, &document);
            if !wanted.iter().any(|(key, _)| *key == "hdd_path") && xemu_hdd(from).is_some() { tally.moved.kept += 1; }
            let mut changed = false;
            for (key, file) in wanted {
                let Some(name) = file.file_name().map(|name| name.to_string_lossy().into_owned()) else { continue };
                // Core's copy may have a file by that name already (its own EEPROM): that one stays, and the other gets a name beside it.
                let same = |name: &str| digest(&file).is_some_and(|sum| digest(&to_root.join(name)) == Some(sum));
                let name = if same(&name) { name } else { super::xemu_files::free_name(&name, |name| to_root.join(name).exists()) };
                let target = to_root.join(&name);
                if !target.exists() {
                    if std::fs::copy(&file, &target).is_err() {
                        let _ = std::fs::remove_file(&target);
                        tally.moved.failed.push(name);
                        continue;
                    }
                    if key == "hdd_path" { tally.moved.saves += 1; } else { tally.moved.settings += 1; }
                    tally.copied.push((file, target));
                }
                document["sys"]["files"][key] = toml_edit::value(name);
                changed = true;
            }
            if !changed { return; }
            let part = to_root.join("xemu.toml.core-copy");
            if std::fs::write(&part, document.to_string()).and_then(|()| std::fs::rename(&part, &config)).is_err() {
                let _ = std::fs::remove_file(&part);
                tally.moved.failed.push("xemu.toml".into());
            }
        }
        "xenia" => {
            if to_root.join("portable.txt").is_file() { return; }
            // Not portable yet: what Core's copy kept in Documents comes beside it first (copied), then it's made portable.
            if let Some(documents) = super::core_folders::in_emulator_documents("xenia", r"Xenia\content") {
                if documents.is_dir() { copy_newer(&documents, &to_root.join("content"), "xenia", Path::new(""), tally, Kind::Saves); }
            }
            if std::fs::write(to_root.join("portable.txt"), "").is_err() { tally.moved.failed.push("portable.txt".into()); }
        }
        _ => {}
    }
}

// ——— Commands ———

fn backup_folder(app: &tauri::AppHandle) -> String {
    use tauri::Manager;
    let state = app.state::<crate::store::AppState>();
    let user = state.user.lock().unwrap_or_else(|error| error.into_inner());
    user.settings.aster.as_ref().and_then(|aster| aster.get("eternal")).and_then(|eternal| eternal.get("backupFolder"))
        .and_then(serde_json::Value::as_str).unwrap_or_default().to_owned()
}

/// Core's own copy of each emulator it can install (where it is, whether it's there, RetroArch's cores).
#[tauri::command]
pub async fn emu_core_copies() -> Vec<CoreCopy> {
    tauri::async_runtime::spawn_blocking(copies).await.unwrap_or_default()
}

/// Copies one emulator's saves and settings into Core's own copy, after a restore point (board Tour31Cores).
#[tauri::command]
pub async fn emu_move_copy(app: tauri::AppHandle, preset: String, from: String, into: String) -> Result<Moved, String> {
    let version = app.package_info().version.to_string();
    let folder = backup_folder(&app);
    tauri::async_runtime::spawn_blocking(move || copy_into_core(&version, &folder, &preset, &from, &into)).await
        .map_err(|_| "The copy stopped".to_owned())?
}

/// What the original Xbox move did.
#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct XboxMoved {
    /// The restore point of xemu's hard disk image, made first.
    pub point: Option<String>,
    /// The games that play with the other emulator now.
    pub games: usize,
    /// xemu has saves, which only xbased's own Memory menu can bring over.
    pub saves_in_xemu: bool,
}

/// Core 3.3.0: whether the original Xbox here can move to xbased, or go back to xemu, and for how many games.
#[tauri::command]
pub async fn emu_xbox_state(app: tauri::AppHandle) -> crate::emulators::core_xbox::XboxState {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri::Manager;
        let state = app.state::<crate::store::AppState>();
        let user = state.user.lock().unwrap_or_else(|error| error.into_inner());
        crate::emulators::core_xbox::state(&user)
    }).await.unwrap_or_default()
}

/// The two Xbox emulators, closed: an open one holds its saves and writes its settings when it quits.
fn xbox_closed() -> Result<(), String> {
    match running(&["xemu.exe".to_owned(), "xbased.exe".to_owned()]) {
        Some(open) => Err(format!("Close {open} first, so its saves aren't in use")),
        None => Ok(()),
    }
}

/// Core 3.3.0: the original Xbox from xemu to xbased, only when he asks (Aster does it at start by itself; off in Core,
/// aster_guards.rs `XBOX_MOVES_BY_ITSELF`). A restore point of xemu's hard disk image (every save) first, and a note of how
/// xemu was set up, then Aster's own move: xbased installed, the console's settings file copied, the games started in
/// xbased. xemu stays as it is, and its saves come over only from xbased's own Memory menu, which Aster's note then says.
#[tauri::command]
pub async fn emu_xbox_to_xbased(app: tauri::AppHandle) -> Result<XboxMoved, String> {
    use tauri::Manager;
    let version = app.package_info().version.to_string();
    let folder = backup_folder(&app);
    let (settings, before) = {
        let state = app.state::<crate::store::AppState>();
        let user = state.user.lock().unwrap_or_else(|error| error.into_inner());
        (user.settings.clone(), crate::emulators::core_xbox::state(&user))
    };
    let mut places: Vec<EmulatorPlace> = crate::emulators::core_saves::places(&settings).into_iter().filter(|place| place.preset == "xemu").collect();
    places.dedup_by(|a, b| a.executable.eq_ignore_ascii_case(&b.executable));
    if places.is_empty() { return Err("No Xbox setup here plays with xemu".into()); }
    let into = EmulatorPlace { preset: "xbased".into(), folders: Vec::new(),
        executable: crate::emulator_portable::directory().join("xbased").join("xbased.exe").to_string_lossy().into_owned() };
    let (point, saves_in_xemu) = tauri::async_runtime::spawn_blocking(move || -> Result<(Option<String>, bool), String> {
        xbox_closed()?;
        let (mut first, mut saves) = (None, false);
        for from in &places {
            let has_saves = xemu_hdd(Path::new(&from.executable)).is_some();
            let point = super::backup::keep_before_move(&version, &folder, from, &into)?;
            // Nothing moves before every save has its copy.
            if has_saves && point.emulators.is_empty() { return Err("xemu's hard disk couldn't be copied first, so nothing moved".into()); }
            saves |= has_saves;
            first.get_or_insert(point.id);
        }
        crate::emulators::core_xbox::remember(&settings, first.clone())?;
        Ok((first, saves))
    }).await.map_err(|_| "Couldn't make the restore point".to_owned())??;
    crate::log::info("[core:move] original Xbox: moving from xemu to xbased at his press");
    if let Err(error) = crate::emulators::xbased_setup::move_when_asked(&app).await {
        crate::log::warn(&format!("[core:move] original Xbox: not moved, the games still play with xemu ({error})"));
        return Err(format!("The games still play with xemu: {error}"));
    }
    Ok(XboxMoved { point, games: before.games, saves_in_xemu })
}

/// Core 3.3.0: the way back, at his press: the games play with xemu as before the move. What was saved in xbased stays
/// there, and xemu's own saves were never touched.
#[tauri::command]
pub async fn emu_xbox_back(app: tauri::AppHandle) -> Result<XboxMoved, String> {
    use tauri::Emitter;
    let handle = app.clone();
    let games = tauri::async_runtime::spawn_blocking(move || {
        xbox_closed()?;
        crate::emulators::core_xbox::go_back(&handle)
    }).await.map_err(|_| "The change stopped".to_owned())??;
    // Aster's note about bringing the saves over is about xbased: it has nothing to say now.
    crate::emulators::xbased_setup::xbox_saves_note_read().await;
    let _ = app.emit_to("main", "aster:xbox-moved-to-xbased", serde_json::json!({ "back": true }));
    Ok(XboxMoved { point: None, games, saves_in_xemu: false })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("core-move-{name}-{}-{}", std::process::id(),
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0)));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn retroarch_folders_resolve_like_retroarch() {
        let base = Path::new(r"C:\Emu\RetroArch");
        assert_eq!(retroarch_dir("", "savefile_directory", base, "saves"), base.join("saves"));
        assert_eq!(retroarch_dir("savefile_directory = \"default\"\n", "savefile_directory", base, "saves"), base.join("saves"));
        assert_eq!(retroarch_dir("savefile_directory = \":\\saves\\sub\"\n", "savefile_directory", base, "saves"), base.join(r"saves\sub"));
        assert_eq!(retroarch_dir("savestate_directory = \"states2\"\n", "savestate_directory", base, "states"), base.join("states2"));
        assert_eq!(retroarch_dir("savefile_directory_x = \"nope\"\n", "savefile_directory", base, "saves"), base.join("saves"));
    }

    #[test]
    fn settings_are_set_or_added_and_nothing_else_changes() {
        let config = "video_crop_overscan = \"false\"\nsort_savefiles_enable = \"false\"\n";
        let next = with_settings(config, &[("sort_savefiles_enable".into(), "true".into()), ("sort_savestates_enable".into(), "true".into())]);
        assert_eq!(next, "video_crop_overscan = \"false\"\nsort_savefiles_enable = \"true\"\nsort_savestates_enable = \"true\"\n");
    }

    #[test]
    fn copying_never_overwrites_a_newer_file_and_never_deletes() {
        let root = scratch("copy");
        let (from, to) = (root.join("from"), root.join("to"));
        std::fs::create_dir_all(from.join("sub")).unwrap();
        std::fs::create_dir_all(&to).unwrap();
        std::fs::write(from.join("a.srm"), b"old").unwrap();
        std::fs::write(from.join("sub").join("b.srm"), b"bee").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(1100));
        std::fs::write(to.join("a.srm"), b"newer in Core's copy").unwrap();
        let mut moved = Moved::default();
        let mut tally = Tally { moved: &mut moved, copied: Vec::new(), seen: 0 };
        copy_newer(&from, &to, "retroarch", Path::new(""), &mut tally, Kind::Saves);
        let copied = tally.copied.clone();
        assert_eq!(copied.len(), 1);
        assert!(copied.iter().all(|(a, b)| same_file(a, b)));
        assert_eq!(moved.saves, 1);
        assert_eq!(moved.kept, 1);
        assert_eq!(std::fs::read(to.join("a.srm")).unwrap(), b"newer in Core's copy");
        assert_eq!(std::fs::read(to.join("sub").join("b.srm")).unwrap(), b"bee");
        assert!(from.join("a.srm").is_file() && from.join("sub").join("b.srm").is_file(), "the source is left as it is");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_used_copy_whose_saves_arent_found_is_never_switched() {
        let root = scratch("pairs");
        let (theirs, core) = (root.join("emudeck").join("pcsx2-qt.exe"), root.join("core").join("pcsx2-qt.exe"));
        for program in [&theirs, &core] {
            std::fs::create_dir_all(program.with_file_name("inis")).unwrap();
            std::fs::write(program.with_file_name("portable.ini"), "").unwrap();
        }
        // Never used: nothing to bring, and nothing stops it.
        assert_eq!(save_pairs("pcsx2", &theirs, &core).unwrap(), Vec::new());
        let ini = theirs.with_file_name("inis").join("PCSX2.ini");
        std::fs::write(&ini, "[UI]\nSettingsVersion = 1\n").unwrap();
        assert!(save_pairs("pcsx2", &theirs, &core).unwrap_err().contains("couldn't find where it keeps its saves"));
        // Its settings name a folder on a drive that isn't there.
        let gone = root.join("gone").join("saves").join("cards");
        std::fs::write(&ini, format!("[Folders]\nMemoryCards = {}\n", gone.display())).unwrap();
        assert!(save_pairs("pcsx2", &theirs, &core).unwrap_err().contains("isn't there now"));
        // And one that is: its cards go into Core's own folder.
        std::fs::create_dir_all(&gone).unwrap();
        assert_eq!(save_pairs("pcsx2", &theirs, &core).unwrap(), [(gone, core.with_file_name("memcards"), false)]);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn eden_goes_only_with_its_player() {
        let root = scratch("eden");
        let (theirs, core) = (root.join("emudeck").join("eden.exe"), root.join("core").join("eden.exe"));
        let write = |program: &Path, relative: &str, text: &str| {
            let path = under(program.parent().unwrap(), relative);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        };
        let player = r"user\nand\system\save\8000000000000010\su\avators\profiles.dat";
        write(&theirs, player, "his");
        write(&core, r"user\config\qt-config.ini", "");
        assert_eq!(switch_players(&theirs, &core), Ok(None), "Core's Eden has no player yet: his is copied");
        write(&core, player, "made by Core");
        assert_eq!(switch_players(&theirs, &core), Ok(Some(under(core.parent().unwrap(), player))));
        write(&core, r"user\nand\user\save\0000000000000000\ABC\0100\save.bin", "played in Core's");
        assert!(switch_players(&theirs, &core).is_err());
        write(&core, player, "his");
        assert_eq!(switch_players(&theirs, &core), Ok(None));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_portable_cemu_keeps_its_data_in_portable() {
        let root = scratch("cemu");
        std::fs::create_dir_all(root.join("portable")).unwrap();
        assert_eq!(data_root(&root.join("Cemu.exe"), "cemu"), Some(root.join("portable")));
        assert_eq!(data_root(&root.join("rpcs3.exe"), "rpcs3"), Some(root.join("portable")));
        assert_eq!(data_root(&root.join("Dolphin.exe"), "dolphin"), Some(root.clone()));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn only_checked_packages_are_offered() {
        assert!(PRESETS.contains(&"retroarch") && PRESETS.contains(&"xenia") && PRESETS.contains(&"dolphin"));
        // Core 3.3.0: Aster 1.2 has a checked package for these three too; N64's own emulator still has none.
        assert!(PRESETS.contains(&"melonds") && PRESETS.contains(&"mgba") && PRESETS.contains(&"mesen") && !PRESETS.contains(&"mupen64plus"));
        #[cfg(all(windows, target_arch = "x86_64"))]
        for preset in PRESETS { assert!(crate::emulator_portable::package(preset).is_some(), "{preset}"); }
    }
}
