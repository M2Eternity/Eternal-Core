//! Core 3.3.0 (S1, board Tour32TwoScreens): two-screen games. DS, 3DS and Wii U games put the top screen (or the TV picture)
//! on the TV and the lower screen (or the GamePad) on the monitor under it. Checked in each emulator's own code at the version
//! Core installs (tour32/causes/E-twoscreens.md):
//!
//! - DS: standalone melonDS 1.1 (a RetroArch core can only draw one window). `[Instance0.Window0] ScreenSizing = 4` (top
//!   only) and `[Instance0.Window1] Enabled = true, ScreenSizing = 5` (bottom only), launched without `--fullscreen`; Core
//!   moves each window to its screen and presses the full-screen key once (one press toggles every window; held, since
//!   melonDS looks at its keys once per picture). Two-screen DS
//!   launches switch the game to melonDS for that launch only; Core copies the game's save from RetroArch across first and
//!   back after (his yes, 25 Dec; two_screen_saves.rs has the rules). Save states don't carry.
//! - 3DS: Azahar 2127.1's separate windows layout (`[Layout] layout_option = 4`); Core moves the second window to the
//!   monitor, makes it full screen there (F11 with it active) and gives focus back to the first.
//! - Wii U: Cemu 2.6's separate GamePad view (`open_pad`, `pad_position`, `pad_size` in settings.xml, written for the
//!   monitor before the launch); F11 in it, focus back to the TV window.
//!
//! Core 4.1.0 (tour items 5 and 43): both windows belong to emu_windows.rs's rule from the moment they open. The second one is
//! known by its title at once, so nothing fills the TV with it; each gets its own full-screen key once it has settled on its
//! screen, and both are looked at for a bar or a menu until the game ends.
//!
//! Every key is written for this launch only: its value before goes into a journal (Core's own folder) and is put back when
//! the last copy of that emulator closes, also when Core was closed or crashed meanwhile. A key he changed himself in the
//! emulator during the game stays as he left it. A black cover sits on the monitor while the game opens.
//! Without the monitor nothing is written and the game opens as today; if the monitor had been there and is off, one quiet
//! notice a day. Log prefix `[core:twoscreens]`.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};
use tauri::AppHandle;

use super::screen_choice::Screen;
use super::two_screens::{eternal_bool, eternal_value};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub enum System { Ds, ThreeDs, WiiU }

impl System {
    /// Pure: the system of a game's platform id.
    pub fn of(platform: Option<&str>) -> Option<System> {
        match platform? { "nds" => Some(System::Ds), "3ds" | "n3ds" => Some(System::ThreeDs), "wiiu" => Some(System::WiiU), _ => None }
    }
    pub fn setting(self) -> &'static str { match self { System::Ds => "twoScreensDs", System::ThreeDs => "twoScreens3ds", System::WiiU => "twoScreensWiiU" } }
    pub fn name(self) -> &'static str { match self { System::Ds => "DS", System::ThreeDs => "3DS", System::WiiU => "Wii U" } }
    fn program(self) -> &'static str { match self { System::Ds => "melonDS.exe", System::ThreeDs => "azahar.exe", System::WiiU => "Cemu.exe" } }
    /// The emulator's processes (Core's verified Cemu runs as its frame-ready copy).
    fn pids(self) -> Vec<u32> {
        let mut pids = crate::eternal::procs::pids_named(self.program());
        if self == System::WiiU { pids.extend(crate::eternal::procs::pids_named("Cemu-Aster-FrameReady-2.6.exe")); }
        pids
    }
    fn preset(self) -> &'static str { match self { System::Ds => "melonds", System::ThreeDs => "azahar", System::WiiU => "cemu" } }
}

/// Pure: whether a game plays on two screens. The game's own choice wins; otherwise the master switch and the system's.
pub fn wanted(master: bool, system: bool, game: Option<bool>) -> bool { game.unwrap_or(master && system) }

fn wanted_for(app: &AppHandle, game_id: &str, system: System) -> bool {
    let game = eternal_value(app, "twoScreensGames").and_then(|games| games.get(game_id).and_then(serde_json::Value::as_bool));
    wanted(eternal_bool(app, "twoScreens", true), eternal_bool(app, system.setting(), true), game)
}

/// A lower screen was seen at some point this run (or he picked one): only then is "the monitor is off" worth a notice.
static SEEN: AtomicBool = AtomicBool::new(false);
static LAST_OFF_NOTICE: Mutex<Option<(u64, String)>> = Mutex::new(None);

fn today() -> u64 { SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_secs() / 86_400).unwrap_or(0) }

/// The screens for this launch, or None (no lower screen: the game opens as today).
fn screens_for(app: &AppHandle, system: System) -> Option<(Screen, Screen)> {
    let layout = super::two_screens::layout(app);
    if layout.lower.is_some() { SEEN.store(true, Ordering::Relaxed); }
    match (layout.tv, layout.lower) {
        (Some(tv), Some(lower)) => Some((tv, lower)),
        _ => {
            let picked = eternal_value(app, "lowerScreen").and_then(|v| v.as_str().map(str::to_owned)).filter(|v| !v.is_empty());
            if SEEN.load(Ordering::Relaxed) || picked.is_some() {
                let name = picked.as_deref().and_then(|id| id.rsplit('|').next()).unwrap_or("the monitor").to_owned();
                crate::log::info(&format!("[core:twoscreens] lower screen {name} is off: {} opens on the TV alone", system.name()));
                let mut last = LAST_OFF_NOTICE.lock().unwrap_or_else(|e| e.into_inner());
                if last.as_ref().is_none_or(|(day, kind)| *day != today() || kind != system.name()) {
                    *last = Some((today(), system.name().to_owned()));
                    use tauri::Emitter;
                    let _ = app.emit_to("main", "core-two-screens", serde_json::json!({ "kind": "off", "system": system.name() }));
                }
            }
            None
        }
    }
}

// ——— The DS: standalone melonDS for a two-screen launch, and its save across ———

/// Where Core's own melonDS is, when it's installed (for a DS game whose profile is RetroArch's).
pub fn core_melonds() -> Option<PathBuf> {
    let dir = crate::emulator_portable::directory().join("melonds");
    let direct = dir.join("melonDS.exe");
    if direct.is_file() { return Some(direct); }
    std::fs::read_dir(&dir).ok()?.flatten().map(|entry| entry.path().join("melonDS.exe")).find(|path| path.is_file())
}

/// Whether this DS launch moves to melonDS: a DS game played with another emulator, wanted on two screens, with the monitor on.
pub fn ds_moves(app: &AppHandle, game_id: &str, platform: Option<&str>, preset: &str) -> bool {
    System::of(platform) == Some(System::Ds) && preset != "melonds" && wanted_for(app, game_id, System::Ds)
        && super::two_screens::layout(app).lower.is_some()
}

/// A quiet line for him, once a run for each game: "save" (this DS game plays on one screen because its save can't go across
/// safely) or "save-waits" (the last two-screen save isn't back in RetroArch yet).
pub fn ds_notice(app: &AppHandle, kind: &str, game_id: &str) {
    static SAID: Mutex<Vec<String>> = Mutex::new(Vec::new());
    let one = format!("{kind} {game_id}");
    let mut said = SAID.lock().unwrap_or_else(|e| e.into_inner());
    if said.contains(&one) { return; }
    said.push(one);
    use tauri::Emitter;
    let _ = app.emit_to("main", "core-two-screens", serde_json::json!({ "kind": kind }));
}

// ——— Settings written for one launch, and put back ———

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
enum Format { Toml, QtIni, CemuXml }

/// One key: its value before the game, and the one Core wrote for it.
#[derive(Clone, Debug, Serialize, Deserialize)]
struct Change { key: String, before: Option<String>, #[serde(default)] written: String }

/// One settings file. `touched`: Core itself pressed the emulator's layout keys during the game (Swap screens, the monitor
/// going away), so what the emulator saved for them isn't his choice.
#[derive(Clone, Debug, Serialize, Deserialize)]
struct Journal { file: PathBuf, format: Format, changes: Vec<Change>, #[serde(default)] touched: bool }

impl Journal {
    fn system(&self) -> System { match self.format { Format::Toml => System::Ds, Format::QtIni => System::ThreeDs, Format::CemuXml => System::WiiU } }
}

/// The journal's file and the settings files it names are worked on by one at a time.
static JOURNAL: Mutex<()> = Mutex::new(());
/// The two-screen games of this run that haven't closed: their settings file and a number of their own. A second game in the
/// same emulator (the first one suspended) shares the file, and only the last one to close puts it back.
static OPEN: Mutex<Vec<(PathBuf, u64)>> = Mutex::new(Vec::new());
fn open_games() -> std::sync::MutexGuard<'static, Vec<(PathBuf, u64)>> { OPEN.lock().unwrap_or_else(|e| e.into_inner()) }

fn journal_path() -> Option<PathBuf> { crate::eternal::core_folders::root().map(|root| root.join("two-screens-session.json")) }

fn read_journals() -> Vec<Journal> {
    journal_path().and_then(|path| std::fs::read(path).ok()).and_then(|text| serde_json::from_slice(&text).ok()).unwrap_or_default()
}

fn save_journals(journals: &[Journal]) -> Result<(), &'static str> {
    let path = journal_path().ok_or(WRITE_ERROR)?;
    if journals.is_empty() {
        return match std::fs::remove_file(path) { Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(WRITE_ERROR), _ => Ok(()) };
    }
    super::two_screen_saves::put(&serde_json::to_vec_pretty(journals).map_err(|_| WRITE_ERROR)?, &path).map_err(|_| WRITE_ERROR)
}

/// Pure (TOML): sets `a.b.c = value` (value written as TOML), answering the value before (as TOML) and the new text.
pub fn toml_set(text: &str, path: &str, value: &str) -> Option<(String, Option<String>)> {
    let mut document = text.parse::<toml_edit::DocumentMut>().ok()?;
    let parts: Vec<&str> = path.split('.').collect();
    let (last, tables) = parts.split_last()?;
    let mut table: &mut dyn toml_edit::TableLike = document.as_table_mut();
    for name in tables { table = crate::emulator_bios::table_at(table, name)?; }
    let before = table.get(last).and_then(|item| item.as_value()).map(|value| value.to_string().trim().to_owned());
    let parsed = value.parse::<toml_edit::Value>().ok()?;
    table.insert(last, toml_edit::Item::Value(parsed));
    Some((document.to_string(), before))
}

/// Pure (TOML): puts one key back: its value before, or no key when there was none.
pub fn toml_restore(text: &str, path: &str, before: Option<&str>) -> Option<String> {
    match before {
        Some(value) => toml_set(text, path, value).map(|(text, _)| text),
        None => {
            let mut document = text.parse::<toml_edit::DocumentMut>().ok()?;
            let parts: Vec<&str> = path.split('.').collect();
            let (last, tables) = parts.split_last()?;
            let mut table: Option<&mut dyn toml_edit::TableLike> = Some(document.as_table_mut());
            for name in tables { table = table.and_then(|t| t.get_mut(name)).and_then(|item| item.as_table_like_mut()); }
            if let Some(table) = table { table.remove(last); }
            Some(document.to_string())
        }
    }
}

/// Pure (Cemu's settings.xml): one element directly inside `<content>`, set to `inner` (text or child elements); answers
/// the inner text before. A missing element goes in before `</content>`.
pub fn xml_set(text: &str, tag: &str, inner: &str) -> Option<(String, Option<String>)> {
    let open = format!("<{tag}>");
    let close = format!("</{tag}>");
    if let Some(start) = text.find(&open) {
        let from = start + open.len();
        let end = from + text[from..].find(&close)?;
        let before = text[from..end].to_owned();
        return Some((format!("{}{}{}", &text[..from], inner, &text[end..]), Some(before)));
    }
    let at = text.rfind("</content>")?;
    Some((format!("{}\t{open}{inner}{close}\n{}", &text[..at], &text[at..]), None))
}

/// Pure (settings.xml): an element back as it was, or out when it wasn't there.
pub fn xml_restore(text: &str, tag: &str, before: Option<&str>) -> Option<String> {
    match before {
        Some(inner) => xml_set(text, tag, inner).map(|(text, _)| text),
        None => {
            let open = format!("<{tag}>");
            let close = format!("</{tag}>");
            let Some(start) = text.find(&open) else { return Some(text.to_owned()) };
            let end = start + text[start..].find(&close)? + close.len();
            let line_start = text[..start].rfind('\n').map(|i| i + 1).unwrap_or(start);
            let cut_from = if text[line_start..start].trim().is_empty() { line_start } else { start };
            let cut_to = if text[end..].starts_with('\n') { end + 1 } else { end };
            Some(format!("{}{}", &text[..cut_from], &text[cut_to..]))
        }
    }
}

fn ini_set(text: &mut String, key: &str, value: &str) -> Option<Option<String>> {
    use crate::emulators::emulator_ini::{optional_windows_value, set_or_add_windows};
    let (group, name) = key.split_once('|')?;
    let before = optional_windows_value(text, group, name)?.map(str::to_owned);
    set_or_add_windows(text, group, name, value)?;
    Some(before)
}

fn ini_restore(text: &mut String, key: &str, before: Option<&str>) -> Option<()> {
    use crate::emulators::emulator_ini::{clear_windows, set_or_add_windows};
    let (group, name) = key.split_once('|')?;
    match before { Some(value) => set_or_add_windows(text, group, name, value), None => clear_windows(text, group, name) }
}

/// What a key says now.
fn value_now(format: Format, text: &str, key: &str) -> Option<String> {
    match format {
        Format::Toml => {
            let document = text.parse::<toml_edit::DocumentMut>().ok()?;
            let parts: Vec<&str> = key.split('.').collect();
            let (last, tables) = parts.split_last()?;
            let mut table: &dyn toml_edit::TableLike = document.as_table();
            for name in tables { table = table.get(name)?.as_table_like()?; }
            table.get(last).and_then(|item| item.as_value()).map(|value| value.to_string().trim().to_owned())
        }
        Format::CemuXml => {
            let from = text.find(&format!("<{key}>"))? + key.len() + 2;
            Some(text[from..from + text[from..].find(&format!("</{key}>"))?].to_owned())
        }
        Format::QtIni => {
            let (group, name) = key.split_once('|')?;
            crate::emulators::emulator_ini::optional_windows_value(text, group, name)?.map(str::to_owned)
        }
    }
}

/// Where Cemu's GamePad window ended up says nothing about his choices: always put back.
const PLACES: [&str; 3] = ["pad_position", "pad_size", "pad_maximized"];

/// Pure: whether he changed this key himself in the emulator during the game (it says neither what Core wrote nor what it said
/// before). Azahar's `\default` marks belong to their key.
fn his_now(journal: &Journal, text: &str, key: &str) -> bool {
    let main = key.strip_suffix("\\default").unwrap_or(key);
    if journal.touched || PLACES.contains(&main) { return false; }
    let Some(change) = journal.changes.iter().find(|change| change.key == main) else { return false };
    value_now(journal.format, text, main).is_some_and(|now| now.trim() != change.written.trim() && Some(now.trim()) != change.before.as_deref().map(str::trim))
}

/// The settings with this journal's keys back as they were, his own changes kept.
fn restored(journal: &Journal, original: &str) -> Option<String> {
    let mut next = original.to_owned();
    for change in journal.changes.iter().rev().filter(|change| !his_now(journal, original, &change.key)) {
        match journal.format {
            Format::Toml => next = toml_restore(&next, &change.key, change.before.as_deref())?,
            Format::CemuXml => next = xml_restore(&next, &change.key, change.before.as_deref())?,
            Format::QtIni => ini_restore(&mut next, &change.key, change.before.as_deref())?,
        }
    }
    Some(next)
}

const WRITE_ERROR: &str = "Couldn't set the emulator up for two screens";

/// Writes these keys for this launch and keeps what they were in the journal, which is on the disk first. A file already in the
/// journal (another game of this emulator is still open) keeps the values from before that one. Answers this game's number.
fn write_for_launch(file: &Path, format: Format, keys: &[(&str, String)]) -> Result<u64, &'static str> {
    static NUMBER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    let number = NUMBER.fetch_add(1, Ordering::Relaxed);
    let _one = JOURNAL.lock().unwrap_or_else(|e| e.into_inner());
    // Counted as open before its journal is there, so `finish_later` never takes it for a leftover.
    open_games().push((file.to_path_buf(), number));
    let written = write_keys(file, format, keys);
    if written.is_err() { open_games().retain(|(_, one)| *one != number); }
    written.map(|()| number)
}

fn write_keys(file: &Path, format: Format, keys: &[(&str, String)]) -> Result<(), &'static str> {
    let original = crate::emulator_bios::read_firmware_config(file, WRITE_ERROR)?;
    let mut journals = read_journals();
    let earlier = journals.iter().position(|journal| journal.file == file).map(|at| journals.remove(at));
    let mut next = original.clone().unwrap_or_default();
    let mut changes = Vec::new();
    for (key, value) in keys {
        let before = match format {
            Format::Toml => { let (text, before) = toml_set(&next, key, value).ok_or(WRITE_ERROR)?; next = text; before }
            Format::CemuXml => { let (text, before) = xml_set(&next, key, value).ok_or(WRITE_ERROR)?; next = text; before }
            Format::QtIni => ini_set(&mut next, key, value).ok_or(WRITE_ERROR)?,
        };
        let before = match earlier.as_ref().and_then(|journal| journal.changes.iter().find(|change| change.key == *key)) { Some(change) => change.before.clone(), None => before };
        changes.push(Change { key: (*key).to_owned(), before, written: value.clone() });
    }
    journals.push(Journal { file: file.to_path_buf(), format, changes, touched: earlier.is_some_and(|journal| journal.touched) });
    save_journals(&journals)?;
    if let Some(parent) = file.parent() { let _ = std::fs::create_dir_all(parent); }
    crate::emulator_bios::write_emulator_config(file, original.as_deref(), &next, WRITE_ERROR).map(|_| ())
}

/// Puts one settings file back. `keep`: a copy of the emulator is still open and writes its own values again when it closes, so
/// the journal stays for then.
fn put_back(file: &Path, keep: bool) -> Result<(), &'static str> {
    let _one = JOURNAL.lock().unwrap_or_else(|e| e.into_inner());
    let mut journals = read_journals();
    let Some(at) = journals.iter().position(|journal| journal.file == file) else { return Ok(()) };
    // A drive that isn't there now: next time.
    if !file.parent().is_some_and(Path::is_dir) { return Err(WRITE_ERROR); }
    if let Some(original) = crate::emulator_bios::read_firmware_config(file, WRITE_ERROR)? {
        let next = restored(&journals[at], &original).ok_or(WRITE_ERROR)?;
        crate::emulator_bios::write_emulator_config(file, Some(&original), &next, WRITE_ERROR)?;
    }
    if keep { return Ok(()); }
    journals.remove(at);
    save_journals(&journals)
}

/// Core pressed this emulator's layout keys (journal `touched`).
fn touched(system: System) {
    let _one = JOURNAL.lock().unwrap_or_else(|e| e.into_inner());
    let mut journals = read_journals();
    let mut any = false;
    for journal in journals.iter_mut().filter(|journal| journal.system() == system && !journal.touched) { journal.touched = true; any = true; }
    if any { let _ = save_journals(&journals); }
}

/// Before any launch in one of these emulators, one screen or two: settings an earlier two-screen game left go back. With that
/// emulator still open (a suspended game), they go back for this launch and the journal stays.
fn restore_leftover(system: System) {
    let journals: Vec<Journal> = read_journals().into_iter().filter(|journal| journal.system() == system).collect();
    if journals.is_empty() { return; }
    let running = !system.pids().is_empty();
    for journal in journals {
        if !running { open_games().retain(|(file, _)| *file != journal.file); }
        if let Err(error) = put_back(&journal.file, running) { crate::log::warn(&format!("[core:twoscreens] couldn't put back a two-screen game's settings: {error}")); }
    }
}

/// A two-screen game closed: its settings go back when no other game has that file, now or once the emulator is closed.
fn closed(system: System, file: &Path, number: u64) {
    open_games().retain(|(_, one)| *one != number);
    if open_games().iter().any(|(open, _)| open == file) {
        crate::log::info("[core:twoscreens] ended: another game of this emulator is still open; its settings go back with the last one");
        return;
    }
    if system.pids().is_empty() {
        match put_back(file, false) {
            Ok(()) => { crate::log::info("[core:twoscreens] ended: the emulator's settings are back as they were"); return; }
            Err(error) => crate::log::warn(&format!("[core:twoscreens] settings not put back yet: {error}")),
        }
    }
    finish_later();
}

/// What a crash, a power cut, Core closing first or a busy file left behind: each settings file goes back once its emulator is
/// closed, and each DS save that's still in melonDS too. At Core's start, and whenever something stays behind; it ends when
/// nothing is left.
pub fn finish_later() {
    static BUSY: AtomicBool = AtomicBool::new(false);
    if BUSY.swap(true, Ordering::SeqCst) { return; }
    let spawned = std::thread::Builder::new().name("Core two screens leftover".into()).spawn(|| {
        for round in 0u32.. {
            let mut left = false;
            for journal in read_journals() {
                if open_games().iter().any(|(file, _)| *file == journal.file) { continue; } // a game of this run: `closed` comes
                if journal.system().pids().is_empty() && put_back(&journal.file, false).is_ok() {
                    crate::log::info("[core:twoscreens] settings from a two-screen game that didn't close cleanly were put back");
                } else { left = true; }
            }
            if super::two_screen_saves::left_over() { super::two_screen_saves::settle_all(); left |= super::two_screen_saves::left_over(); }
            if !left { break; }
            std::thread::sleep(Duration::from_secs(if round < 20 { 3 } else { 30 }));
        }
        BUSY.store(false, Ordering::SeqCst);
    });
    if spawned.is_err() { BUSY.store(false, Ordering::SeqCst); }
}

fn melonds_config(program: &Path) -> Option<PathBuf> {
    let parent = program.parent()?;
    let portable = parent.join("portable");
    if portable.is_dir() { return Some(portable.join("melonDS.toml")); }
    if parent.join("melonDS.toml").is_file() { return Some(parent.join("melonDS.toml")); }
    std::env::var_os("LOCALAPPDATA").map(|local| PathBuf::from(local).join("melonDS").join("melonDS").join("melonDS.toml")).filter(|path| path.is_file())
}

fn azahar_config(program: &Path) -> Option<PathBuf> {
    let parent = program.parent()?;
    let user = parent.join("user");
    if user.is_dir() { return Some(user.join("config").join("qt-config.ini")); }
    std::env::var_os("APPDATA").map(|roaming| PathBuf::from(roaming).join("Azahar").join("config").join("qt-config.ini")).filter(|path| path.is_file())
}

fn cemu_config(program: &Path) -> Option<PathBuf> {
    let parent = program.parent()?;
    if parent.join("portable").is_dir() { return Some(parent.join("portable").join("settings.xml")); }
    if parent.join("settings.xml").is_file() { return Some(parent.join("settings.xml")); }
    std::env::var_os("APPDATA").map(|roaming| PathBuf::from(roaming).join("Cemu").join("settings.xml")).filter(|path| path.is_file())
}

/// Qt's key code for F11 (melonDS's hotkey bindings are Qt key codes).
const QT_F11: u32 = 16_777_274;

/// Pure: the keys each emulator gets for a two-screen launch. `swap`: the lower screen goes on the TV.
pub fn keys_for(system: System, swap: bool, lower: (i32, i32, u32, u32)) -> Vec<(&'static str, String)> {
    match system {
        System::Ds => {
            let (tv_sizing, monitor_sizing) = if swap { (5, 4) } else { (4, 5) };
            vec![
                ("Instance0.Window0.ScreenSizing", tv_sizing.to_string()),
                ("Instance0.Window1.Enabled", "true".into()),
                ("Instance0.Window1.ScreenSizing", monitor_sizing.to_string()),
                ("Instance0.Keyboard.HK_FullscreenToggle", QT_F11.to_string()),
                ("PauseLostFocus", "false".into()),
            ]
        }
        System::ThreeDs => vec![
            ("Layout|layout_option", "4".into()), ("Layout|layout_option\\default", "false".into()),
            ("Layout|swap_screen", if swap { "true" } else { "false" }.into()), ("Layout|swap_screen\\default", "false".into()),
        ],
        System::WiiU => {
            let (x, y, w, h) = lower;
            vec![
                ("open_pad", "true".into()),
                ("pad_position", format!("<x>{x}</x><y>{y}</y>")),
                ("pad_size", format!("<x>{w}</x><y>{h}</y>")),
                ("pad_maximized", "false".into()),
            ]
        }
    }
}

// ——— The session: placing the windows, the cover, the cursor, the end ———

struct Live {
    system: System,
    game_id: String,
    tv: Screen,
    lower: Screen,
    swap: bool,
    /// Core 3.4.0 (N0262): how the launch placed the screens (melonDS's windows trade pictures at launch, not places).
    launch_swap: bool,
    stop: Arc<AtomicBool>,
    /// Core 3.4.0 (N0264): this session's windows, kept while another two-screen game is in front (FIRST/SECOND are the
    /// current session's).
    windows: (isize, isize),
    /// Core 4.1.0: its second window never came, so the game plays in one window.
    alone: bool,
}
static LIVE: Mutex<Option<Live>> = Mutex::new(None);
/// Core 3.4.0 (N0264): two-screen games suspended under the one in front, newest last; one comes back when that one ends.
static UNDER: Mutex<Vec<Live>> = Mutex::new(Vec::new());
/// The emulator's window on the TV and the one on the monitor, once placed (0: none).
static FIRST: AtomicIsize = AtomicIsize::new(0);
static SECOND: AtomicIsize = AtomicIsize::new(0);
/// Core 3.3.0 (review): the monitor went away during this game, so it plays on the TV alone until it ends: no pointer kept on a
/// screen that isn't there, the right stick is the game's again, and Swap screens isn't offered.
static FOLDED: AtomicBool = AtomicBool::new(false);

fn live<T>(work: impl FnOnce(&mut Option<Live>) -> T) -> T { work(&mut LIVE.lock().unwrap_or_else(|e| e.into_inner())) }

/// A two-screen game is running.
pub fn active() -> bool { live(|live| live.is_some()) }

/// The window on the monitor: never "the game" for Warp's cover or for "the game left the front" (launch_curtain.rs).
pub fn is_second_window(hwnd: isize) -> bool {
    if hwnd == 0 { return false; }
    let second = SECOND.load(Ordering::Relaxed);
    if second != 0 { return second == hwnd; }
    // Core 4.1.0 (item 43): known by its name from the moment it opens, before Core has placed it.
    #[cfg(windows)]
    if let Some(system) = live(|live| live.as_ref().filter(|live| !live.alone).map(|live| live.system)) { return native::opens_as_second(system, hwnd); }
    false
}

/// Core 4.1.0: this game's own watch (below) looks at both of its windows now, so the one for a single window stays away.
pub fn watches(game_id: &str) -> bool {
    !FOLDED.load(Ordering::Relaxed) && live(|live| live.as_ref().is_some_and(|live| live.game_id == game_id && !live.alone))
}

/// Pure-ish: the window that stands for the game on the TV (the monitor's window answers with the TV's).
pub fn tv_window_for(hwnd: isize) -> isize {
    let first = FIRST.load(Ordering::Relaxed);
    if is_second_window(hwnd) && first != 0 { first } else { hwnd }
}

/// What the in-game menu and the Video rows read.
#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct SessionState { pub active: bool, pub system: Option<String>, pub game_id: Option<String>, pub swapped: bool }

pub fn state() -> SessionState {
    if FOLDED.load(Ordering::Relaxed) { return SessionState::default(); }
    live(|live| live.as_ref().map(|live| SessionState { active: true, system: Some(live.system.name().into()), game_id: Some(live.game_id.clone()), swapped: live.swap })
        .unwrap_or_default())
}

/// The launch hook (emulators.rs, after each emulator's own setup): for a DS, 3DS or Wii U game wanted on two screens with
/// the monitor on, writes that emulator's keys for this launch, starts the placing, and answers the cleanup that puts it all
/// back when the emulator closes. Anything else: None, and the game launches as today.
pub fn prepare(app: &AppHandle, game_id: &str, preset: &str, platform: Option<&str>, program: &Path, args: &mut Vec<String>)
    -> Option<crate::emulators::VideoCleanup> {
    let system = System::of(platform)?;
    if preset != system.preset() || !program.file_name().is_some_and(|name| name.to_string_lossy().eq_ignore_ascii_case(system.program())) { return None; }
    restore_leftover(system);
    if !wanted_for(app, game_id, system) { return None; }
    let (tv, lower) = screens_for(app, system)?;
    super::screen_controls::wake_if_asleep(app);
    let swap = eternal_bool(app, "twoScreensSwap", false) && system != System::WiiU;
    let file = match system { System::Ds => melonds_config(program), System::ThreeDs => azahar_config(program), System::WiiU => cemu_config(program) };
    let Some(file) = file else {
        crate::log::warn(&format!("[core:twoscreens] {}: the emulator's settings file wasn't found; the game opens on the TV alone", system.name()));
        return None;
    };
    let format = match system { System::Ds => Format::Toml, System::ThreeDs => Format::QtIni, System::WiiU => Format::CemuXml };
    let number = match write_for_launch(&file, format, &keys_for(system, swap, (lower.x, lower.y, lower.width, lower.height))) {
        Ok(number) => number,
        Err(error) => { crate::log::warn(&format!("[core:twoscreens] {}: {error}; the game opens on the TV alone", system.name())); restore_leftover(system); return None; }
    };
    // melonDS: launched windowed, so one press of its full-screen key takes both windows full screen on their own screens.
    if system == System::Ds { args.retain(|arg| arg != "--fullscreen" && arg != "-f"); }
    crate::log::info(&format!("[core:twoscreens] {} game {game_id}: top screen on {}, lower screen on {}{}", system.name(), tv.name, lower.name,
        if swap { " (swapped)" } else { "" }));
    let stop = Arc::new(AtomicBool::new(false));
    let fresh = Live { system, game_id: game_id.to_owned(), tv: tv.clone(), lower: lower.clone(), swap, launch_swap: swap, stop: stop.clone(), windows: (0, 0), alone: false };
    if let Some(mut under) = live(|slot| slot.replace(fresh)).filter(|old| !old.stop.load(Ordering::Relaxed)) {
        under.windows = (FIRST.load(Ordering::Relaxed), SECOND.load(Ordering::Relaxed));
        crate::log::info(&format!("[core:twoscreens] {} game {} kept for when it's resumed", under.system.name(), under.game_id));
        UNDER.lock().unwrap_or_else(|e| e.into_inner()).push(under);
    }
    FIRST.store(0, Ordering::Relaxed);
    SECOND.store(0, Ordering::Relaxed);
    FOLDED.store(false, Ordering::Relaxed);
    {
        use tauri::Emitter;
        let _ = app.emit_to("main", "core-two-screens", serde_json::json!({ "kind": "started", "system": system.name() }));
    }
    let ended_app = app.clone();
    #[cfg(windows)]
    {
        let app = app.clone();
        let stop = stop.clone();
        let _ = std::thread::Builder::new().name("Core two screens".into()).spawn(move || native::run(app, system, tv, lower, stop));
    }
    let stop_after = stop;
    Some(Box::new(move || {
        stop_after.store(true, Ordering::Relaxed);
        closed(system, &file, number);
        // Another two-screen game started meanwhile (this one was suspended): the windows, the pointer and the menu are its own.
        let mine = live(|slot| if slot.as_ref().is_some_and(|live| Arc::ptr_eq(&live.stop, &stop_after)) { *slot = None; true } else { false });
        let mut under = UNDER.lock().unwrap_or_else(|e| e.into_inner());
        if !mine { under.retain(|live| !Arc::ptr_eq(&live.stop, &stop_after)); return; }
        // Core 3.4.0 (N0264): a two-screen game suspended under this one gets its pointer, Swap screens and fold back.
        under.retain(|live| !live.stop.load(Ordering::Relaxed));
        let back = under.pop();
        drop(under);
        #[cfg(windows)]
        native::release_cursor();
        use tauri::Emitter;
        match back {
            Some(back) => {
                FIRST.store(back.windows.0, Ordering::Relaxed);
                SECOND.store(back.windows.1, Ordering::Relaxed);
                crate::log::info(&format!("[core:twoscreens] {} game {} is the two-screen game again", back.system.name(), back.game_id));
                let system = back.system.name();
                live(|slot| *slot = Some(back));
                let _ = ended_app.emit_to("main", "core-two-screens", serde_json::json!({ "kind": "started", "system": system }));
            }
            None => {
                FIRST.store(0, Ordering::Relaxed);
                SECOND.store(0, Ordering::Relaxed);
                let _ = ended_app.emit_to("main", "core-two-screens", serde_json::json!({ "kind": "ended" }));
            }
        }
    }))
}

/// The monitor went away mid-game: what was on it comes back to the TV (two_screens.rs's watch).
pub fn monitor_gone(app: &AppHandle) {
    let Some(system) = live(|live| live.as_ref().map(|live| live.system)) else { return };
    if FOLDED.swap(true, Ordering::Relaxed) { return; }
    touched(system);
    #[cfg(windows)]
    native::fold_to_tv(system);
    use tauri::Emitter;
    let _ = app.emit_to("main", "core-two-screens", serde_json::json!({ "kind": "gone", "system": system.name() }));
}

/// Swap screens, live: Azahar swaps its own pictures (F9); melonDS and Cemu change places on the two screens.
pub fn swap_now() -> Result<SessionState, String> {
    if FOLDED.load(Ordering::Relaxed) { return Err("The monitor is off, so there's nothing to swap".into()); }
    let (system, tv, lower, swapped, launch) = live(|live| live.as_mut().map(|live| { live.swap = !live.swap; (live.system, live.tv.clone(), live.lower.clone(), live.swap, live.launch_swap) }))
        .ok_or("No two-screen game is running")?;
    crate::log::info(&format!("[core:twoscreens] swap screens ({}): {}", system.name(), if swapped { "lower screen on the TV" } else { "back as it was" }));
    touched(system);
    // Core 3.4.0 (N0262): melonDS's windows change places only when the wanted layout differs from the launch's.
    #[cfg(windows)]
    native::swap(system, &tv, &lower, windows_traded(swapped, launch));
    #[cfg(not(windows))]
    let _ = (tv, lower, launch);
    Ok(state())
}

/// Core Control's hook (control/mod.rs): during a two-screen game, a pointer on the lower screen. The DualSense touchpad and
/// the Steam Controller's right pad map spot for spot (a press touches); on a DS or 3DS game the right stick moves the pointer
/// and R3 touches (Wii U games use the right stick, so there only the pads point). Answers the report the game gets. `game`: the
/// one in front; another game played while this one is suspended keeps its own right stick.
pub fn pointer(game: Option<&str>, kind: &str, input: &super::control::engine::Input, mut report: super::control::engine::Report,
    extra: &mut super::control::engine::Extra) -> super::control::engine::Report {
    if FOLDED.load(Ordering::Relaxed) { return report; }
    // Core 3.4.0 (N0263): the pointer goes where the lower picture is, the TV once it's swapped there.
    let Some((system, lower)) = live(|live| live.as_ref().filter(|live| points(&live.game_id, game)).map(|live| (live.system, touch_screen(live.swap, &live.tv, &live.lower))))
        else { return report };
    // The touchpad: absolute.
    let finger = match kind { "dualsense" => Some(input.motion.touch[0]), "steam" | "steam2026" => Some(input.motion.touch[1]), _ => None };
    if let Some(finger) = finger.filter(|finger| finger.down) {
        let (x, y) = spot(finger.x, finger.y, (lower.x, lower.y, lower.width, lower.height));
        #[cfg(windows)]
        native::cursor_to(x, y);
        #[cfg(not(windows))]
        let _ = (x, y);
        // SDL's touchpad click (DualSense) or a firm press on the Steam pad.
        if input.pressed(20) || finger.pressure > 0.6 { extra.mouse_buttons |= 1; }
    }
    if system != System::WiiU {
        let (dx, dy) = stick_move(input.axes[2], input.axes[3]);
        extra.mouse.0 += dx;
        extra.mouse.1 += dy;
        if input.pressed(8) { extra.mouse_buttons |= 1; } // SDL's right stick click
        report.rx = 0;
        report.ry = 0;
        report.buttons &= !0x0080; // XInput's right thumb
    }
    report
}

/// Pure: the emulator's windows are on each other's screens (the launch already put the lower picture on the TV when it was
/// swapped then).
fn windows_traded(swapped: bool, launch_swap: bool) -> bool { swapped != launch_swap }

/// Pure: the screen that shows the lower (touch) picture: the TV once it's swapped there.
fn touch_screen(swap: bool, tv: &Screen, lower: &Screen) -> Screen { if swap { tv.clone() } else { lower.clone() } }

/// Pure: whether the two-screen game is the one in front.
fn points(two_screen: &str, front: Option<&str>) -> bool { front == Some(two_screen) }

/// Pure: a spot on a pad (0 to 1 each way) as a spot on the screen.
pub fn spot(x: f32, y: f32, (left, top, width, height): (i32, i32, u32, u32)) -> (i32, i32) {
    let x = left + (x.clamp(0.0, 1.0) * (width.saturating_sub(1)) as f32).round() as i32;
    let y = top + (y.clamp(0.0, 1.0) * (height.saturating_sub(1)) as f32).round() as i32;
    (x, y)
}

/// Pure: the right stick as pointer movement this loop (pixels), with a dead zone and a curve for fine aiming.
pub fn stick_move(x: i16, y: i16) -> (f32, f32) {
    let shape = |value: i16| {
        let v = f32::from(value) / 32767.0;
        let magnitude = ((v.abs() - 0.15) / 0.85).max(0.0);
        v.signum() * magnitude * magnitude * 18.0
    };
    (shape(x), shape(y))
}

/// Pure (Core 4.1.0): the screens the emulator's first and second window belong on now. Azahar trades its pictures, not its
/// windows.
fn homes(system: System, swapped: bool, launch_swap: bool, tv: Screen, lower: Screen) -> (Screen, Screen) {
    if system != System::ThreeDs && windows_traded(swapped, launch_swap) { (lower, tv) } else { (tv, lower) }
}

#[cfg(windows)]
mod native {
    use super::*;
    use crate::eternal::emu_window_rules::{second_by_name, Area, Look, Own, Toggle};
    use crate::eternal::emu_windows::{front, press_held, seat, seat_all, windows_of, Keeper, Watched};
    use windows_sys::Win32::Foundation::{HWND, RECT};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{VK_CONTROL, VK_F10, VK_F11, VK_F9, VK_TAB};
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    fn pid_of(hwnd: HWND) -> u32 { let mut pid = 0u32; unsafe { GetWindowThreadProcessId(hwnd, &mut pid) }; pid }

    /// Core 4.1.0: each emulator's full-screen key, from its own code. Core binds melonDS's for these launches; Cemu reads it
    /// from the window's own messages, so the GamePad's key never lands in the TV's window.
    fn own(system: System) -> Own { Own { toggle: Some(Toggle::F11), posts: system == System::WiiU } }

    /// Swap screens is moving the windows: the watch waits.
    static MOVING: AtomicBool = AtomicBool::new(false);

    /// Core 4.1.0 (item 43): whether this window is the second one of the game that's opening, by its title.
    pub(super) fn opens_as_second(system: System, hwnd: isize) -> bool {
        let hwnd = hwnd as HWND;
        let mut title = [0u16; 256];
        let len = unsafe { InternalGetWindowText(hwnd, title.as_mut_ptr(), title.len() as i32) }.max(0) as usize;
        let owned = unsafe { !GetWindow(hwnd, GW_OWNER).is_null() };
        second_by_name(system.preset(), owned, &String::from_utf16_lossy(&title[..len])) && system.pids().contains(&pid_of(hwnd))
    }

    /// Where a screen is now: a TV that changes resolution moves the monitor under it.
    fn area(screen: &Screen) -> Area {
        let now = crate::eternal::two_screens::last().and_then(|layout| layout.screens.into_iter().find(|one| one.id == screen.id));
        let screen = now.as_ref().unwrap_or(screen);
        Area::of(screen.x, screen.y, screen.width, screen.height)
    }

    /// Both windows on their screens, full screen there. Answers how each looks at the end.
    fn arrange(system: System, first: HWND, second: HWND, homes: &(Screen, Screen), stop: &dyn Fn() -> bool) -> (Look, Look) {
        let (on_first, on_second) = (area(&homes.0), area(&homes.1));
        if system == System::Ds {
            let looks = seat_all("DS", &[(first, on_first), (second, on_second)], own(system), stop);
            return (looks.first().copied().unwrap_or(Look::Gap), looks.get(1).copied().unwrap_or(Look::Gap));
        }
        let lower = seat(&format!("{}, second window", system.name()), second, &on_second, own(system), stop).unwrap_or(Look::Gap);
        // The TV's window had its start option: only put right when something took it out.
        let top = seat(&format!("{}, TV window", system.name()), first, &on_first, own(system), stop).unwrap_or(Look::Gap);
        front(first);
        (top, lower)
    }

    /// A plain black window over the monitor while the game opens, so the desktop never shows there.
    struct Cover { stop: Arc<AtomicBool> }
    impl Cover {
        fn show(screen: &Screen) -> Cover {
            let stop = Arc::new(AtomicBool::new(false));
            let (x, y, w, h) = (screen.x, screen.y, screen.width as i32, screen.height as i32);
            let flag = stop.clone();
            let _ = std::thread::Builder::new().name("Core monitor cover".into()).spawn(move || unsafe {
                let class: Vec<u16> = "STATIC\0".encode_utf16().collect();
                const SS_BLACKRECT: u32 = 0x4;
                let hwnd = CreateWindowExW(WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, class.as_ptr(), std::ptr::null(),
                    WS_POPUP | WS_VISIBLE | SS_BLACKRECT, x, y, w, h, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null());
                if hwnd.is_null() { return; }
                let mut message: MSG = std::mem::zeroed();
                let until = Instant::now() + Duration::from_secs(20);
                while !flag.load(Ordering::Relaxed) && Instant::now() < until {
                    while PeekMessageW(&mut message, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 { TranslateMessage(&message); DispatchMessageW(&message); }
                    // Core 3.3.0 (review): the monitor went: Windows moves this window onto the TV, over the game. It goes at once.
                    let mut now = RECT { left: x, top: y, right: 0, bottom: 0 };
                    if GetWindowRect(hwnd, &mut now) != 0 && (now.left, now.top) != (x, y) { break; }
                    std::thread::sleep(Duration::from_millis(16));
                }
                DestroyWindow(hwnd);
            });
            Cover { stop }
        }
    }
    impl Drop for Cover { fn drop(&mut self) { self.stop.store(true, Ordering::Relaxed); } }

    static CLIPPED: AtomicBool = AtomicBool::new(false);

    pub(super) fn release_cursor() {
        if CLIPPED.swap(false, Ordering::Relaxed) { unsafe { ClipCursor(std::ptr::null()) }; }
    }

    pub(super) fn cursor_to(x: i32, y: i32) { unsafe { SetCursorPos(x, y) }; }

    /// Waits for the emulator's windows, places them, makes each full screen on its own screen, then looks after them and keeps
    /// the pointer on the lower screen while the game is in front, until the game ends.
    pub(super) fn run(app: AppHandle, system: System, tv: Screen, lower: Screen, stop: Arc<AtomicBool>) {
        let cover = Cover::show(&lower);
        let started = Instant::now();
        let ended = || stop.load(Ordering::Relaxed) || FOLDED.load(Ordering::Relaxed);
        let (first, second) = loop {
            if stop.load(Ordering::Relaxed) { return; }
            // A suspended game of the same emulator keeps its windows; asking them anything would hang.
            let pids: Vec<u32> = system.pids().into_iter().filter(|pid| !crate::eternal::resume::parked_pid(*pid)).collect();
            let windows = windows_of(&pids);
            let second = windows.iter().find(|w| second_by_name(system.preset(), w.1, &w.2)).map(|w| w.0);
            let first = windows.iter().find(|w| !w.1 && Some(w.0) != second).map(|w| w.0);
            if let Some(pair) = first.zip(second) { break pair; }
            if started.elapsed() > Duration::from_secs(60) {
                crate::log::warn(&format!("[core:twoscreens] {}: the second window didn't show in 60 s; the game plays in one window", system.name()));
                live(|live| if let Some(live) = live.as_mut().filter(|live| Arc::ptr_eq(&live.stop, &stop)) { live.alone = true; });
                // melonDS was started in a window for two screens: its one window still goes full screen.
                if let Some(first) = first { seat(system.name(), first, &area(&tv), own(system), &ended); }
                return;
            }
            // Core 4.1.0: marked as soon as it's there, so no other part of Core takes it for the game.
            if let Some(second) = second { SECOND.store(second as isize, Ordering::Relaxed); }
            std::thread::sleep(Duration::from_millis(60));
        };
        FIRST.store(first as isize, Ordering::Relaxed);
        SECOND.store(second as isize, Ordering::Relaxed);
        // A moment for the emulator to finish drawing its windows.
        std::thread::sleep(Duration::from_millis(500));
        if FOLDED.load(Ordering::Relaxed) { drop(cover); fold_to_tv(system); return; } // the monitor went while the game opened
        let (top, bottom) = arrange(system, first, second, &(tv.clone(), lower.clone()), &ended);
        std::thread::sleep(Duration::from_millis(400));
        drop(cover);
        crate::log::info(&format!("[core:twoscreens] {}: windows placed in {} ms; TV: {}; monitor: {}", system.name(), started.elapsed().as_millis(), top.words(), bottom.words()));
        if bottom == Look::Elsewhere && !ended() {
            crate::log::warn(&format!("[core:twoscreens] {}: the second window wouldn't stay on the monitor", system.name()));
            use tauri::Emitter;
            let _ = app.emit_to("main", "core-two-screens", serde_json::json!({ "kind": "stuck", "system": system.name() }));
        }
        let mut keeper = Keeper::new(system.name(), own(system), system == System::Ds, Duration::from_secs(2));
        keeper.placed(first, top == Look::Full);
        keeper.placed(second, bottom == Look::Full);
        // The pointer stays on the screen with the lower picture while the game is in front (let go whenever Core is).
        // Core 3.4.0 (N0263, N0264): the screen is read each time (Swap screens moves it), and only while this session is the
        // current one: a game played over it (suspended) keeps its own pointer.
        let mut clipped_to: Option<(i32, i32, u32, u32)> = None;
        while !stop.load(Ordering::Relaxed) && !FOLDED.load(Ordering::Relaxed) {
            let now = live(|live| live.as_ref().filter(|live| Arc::ptr_eq(&live.stop, &stop))
                .map(|live| (touch_screen(live.swap, &live.tv, &live.lower), homes(system, live.swap, live.launch_swap, live.tv.clone(), live.lower.clone()))));
            let Some((target, homes)) = now else { clipped_to = None; std::thread::sleep(Duration::from_millis(400)); continue };
            let front = unsafe { GetForegroundWindow() };
            let in_game = !front.is_null() && system.pids().contains(&pid_of(front));
            let spot = (target.x, target.y, target.width, target.height);
            if in_game && (!CLIPPED.load(Ordering::Relaxed) || clipped_to != Some(spot)) {
                let rect = RECT { left: target.x, top: target.y, right: target.x + target.width as i32, bottom: target.y + target.height as i32 };
                if unsafe { ClipCursor(&rect) } != 0 { CLIPPED.store(true, Ordering::Relaxed); clipped_to = Some(spot); }
            } else if !in_game {
                release_cursor();
                clipped_to = None;
            }
            // Core 4.1.0 (items 5 and 43): both windows, for as long as the game runs.
            if in_game && !MOVING.load(Ordering::Relaxed) && !crate::eternal::resume::parked_pid(pid_of(first)) {
                keeper.look(&[Watched { hwnd: first, area: area(&homes.0), name: "the TV's window" },
                    Watched { hwnd: second, area: area(&homes.1), name: "the second window" }], first);
            }
            std::thread::sleep(Duration::from_millis(400));
        }
        if live(|live| live.as_ref().is_none_or(|live| Arc::ptr_eq(&live.stop, &stop))) { release_cursor(); }
    }

    pub(super) fn fold_to_tv(system: System) {
        let (first, second) = (FIRST.load(Ordering::Relaxed) as HWND, SECOND.load(Ordering::Relaxed) as HWND);
        release_cursor();
        match system {
            // Core 3.3.0 (review): the keys go only to the emulator's own window. A suspended game, or one behind another, isn't
            // brought to the front for it, and the key never lands in the game he's playing.
            System::ThreeDs | System::WiiU if !first.is_null() => {
                let mine = system.pids().contains(&pid_of(unsafe { GetForegroundWindow() }));
                if !mine || !front(first) { crate::log::info("[core:twoscreens] monitor gone: the emulator isn't in front, so its layout stays as it is"); return; }
                if system == System::ThreeDs { press_held(&[VK_F10]); crate::log::info("[core:twoscreens] monitor gone: Azahar's next layout puts both screens on the TV"); }
                else { press_held(&[VK_CONTROL, VK_TAB]); crate::log::info("[core:twoscreens] monitor gone: Cemu shows the GamePad on the TV (Ctrl+Tab)"); }
            }
            // Core 3.4.0 (code check X1): never a synchronous window call into a suspended melonDS (Quick Resume holds it,
            // so ShowWindow would wait on it for ever); the minimize is posted.
            System::Ds if !second.is_null() => {
                if crate::eternal::resume::parked_pid(pid_of(second)) { crate::log::info("[core:twoscreens] monitor gone: melonDS is suspended, so its lower window is left as it is"); return; }
                unsafe { windows_sys::Win32::UI::WindowsAndMessaging::ShowWindowAsync(second, SW_MINIMIZE) };
                crate::log::info("[core:twoscreens] monitor gone: melonDS's lower window is hidden; the next launch uses one screen");
            }
            _ => {}
        }
    }

    pub(super) fn swap(system: System, tv: &Screen, lower: &Screen, traded: bool) {
        let (first, second) = (FIRST.load(Ordering::Relaxed) as HWND, SECOND.load(Ordering::Relaxed) as HWND);
        if first.is_null() || second.is_null() { return; }
        if system == System::ThreeDs { if front(first) { press_held(&[VK_F9]); } return; }
        // Out of full screen, change places, back in (Qt and wx don't follow a move while full screen).
        MOVING.store(true, Ordering::Relaxed);
        if system == System::Ds && front(first) {
            press_held(&[VK_F11]);
            std::thread::sleep(Duration::from_millis(250));
        }
        let homes = if traded { (lower.clone(), tv.clone()) } else { (tv.clone(), lower.clone()) };
        arrange(system, first, second, &homes, &|| false);
        front(first);
        MOVING.store(false, Ordering::Relaxed);
    }
}

/// The state of a two-screen game, for the in-game menu's Swap screens row.
#[tauri::command]
pub async fn core_two_screens() -> SessionState { state() }

/// Swap screens, live.
#[tauri::command]
pub async fn core_two_screens_swap() -> Result<SessionState, String> {
    tauri::async_runtime::spawn_blocking(swap_now).await.map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn systems_and_choices() {
        assert_eq!(System::of(Some("nds")), Some(System::Ds));
        assert_eq!(System::of(Some("3ds")), Some(System::ThreeDs));
        assert_eq!(System::of(Some("wiiu")), Some(System::WiiU));
        assert_eq!(System::of(Some("gba")), None);
        assert!(wanted(true, true, None));
        assert!(!wanted(true, false, None));
        assert!(wanted(false, false, Some(true)), "the game's own choice wins");
        assert!(!wanted(true, true, Some(false)));
    }

    #[test]
    fn the_pointer_is_only_for_the_two_screen_game_in_front() {
        assert!(points("rom-ds", Some("rom-ds")));
        assert!(!points("rom-ds", Some("steam-1")), "the DS game is suspended: the other game keeps its right stick");
        assert!(!points("rom-ds", None));
    }

    #[test]
    fn a_swapped_launch_trades_melonds_windows_only_when_swapped_back() {
        assert!(!windows_traded(true, true), "launched swapped: the windows are where they opened");
        assert!(windows_traded(false, true), "first press: back as it was, the windows change places");
        assert!(windows_traded(true, false));
        assert!(!windows_traded(false, false));
    }

    #[test]
    fn each_window_has_a_home_and_azahars_never_change() {
        let screen = |id: &str| Screen { id: id.into(), name: id.into(), device: id.into(), primary: id == "tv", x: 0, y: 0, width: 1920, height: 1080, hz: 60, hdr: None };
        let of = |system, swapped, launch| { let (first, second) = homes(system, swapped, launch, screen("tv"), screen("desk")); (first.id, second.id) };
        let (straight, traded) = (("tv".to_string(), "desk".to_string()), ("desk".to_string(), "tv".to_string()));
        assert_eq!(of(System::WiiU, false, false), straight);
        assert_eq!(of(System::WiiU, true, false), traded);
        assert_eq!(of(System::Ds, true, true), straight, "melonDS was started swapped: its windows are at home");
        assert_eq!(of(System::ThreeDs, true, false), straight);
    }

    #[test]
    fn melonds_keys_go_in_and_come_back_out() {
        let original = "[Instance0]\nJoystickID = 0\n\n[Instance0.Window0]\nScreenSizing = 0\n";
        let mut text = original.to_owned();
        let mut changes = Vec::new();
        for (key, value) in keys_for(System::Ds, false, (0, 0, 1920, 1080)) {
            let (next, before) = toml_set(&text, key, &value).expect("set");
            changes.push((key, before));
            text = next;
        }
        assert!(text.contains("ScreenSizing = 4") && text.contains("ScreenSizing = 5") && text.contains("Enabled = true"));
        assert!(text.contains("HK_FullscreenToggle = 16777274"));
        assert_eq!(changes[0].1.as_deref(), Some("0"), "the TV window's sizing before");
        assert_eq!(changes[1].1, None, "Window1 wasn't there");
        for (key, before) in changes.iter().rev() { text = toml_restore(&text, key, before.as_deref()).expect("restore"); }
        assert!(text.contains("ScreenSizing = 0"));
        assert!(!text.contains("Enabled") && !text.contains("HK_FullscreenToggle") && !text.contains("PauseLostFocus"));
    }

    #[test]
    fn swapped_ds_puts_the_bottom_screen_on_the_tv() {
        let keys = keys_for(System::Ds, true, (0, 0, 1920, 1080));
        assert_eq!(keys[0], ("Instance0.Window0.ScreenSizing", "5".to_owned()));
        assert_eq!(keys[2], ("Instance0.Window1.ScreenSizing", "4".to_owned()));
    }

    #[test]
    fn cemu_pad_window_is_written_for_the_monitor_and_put_back() {
        let original = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<content>\n\t<open_pad>false</open_pad>\n\t<language>1</language>\n</content>\n";
        let mut text = original.to_owned();
        let mut changes = Vec::new();
        for (key, value) in keys_for(System::WiiU, false, (960, 2160, 1920, 1080)) {
            let (next, before) = xml_set(&text, key, &value).expect("set");
            changes.push((key, before));
            text = next;
        }
        assert!(text.contains("<open_pad>true</open_pad>"));
        assert!(text.contains("<pad_position><x>960</x><y>2160</y></pad_position>"));
        assert!(text.contains("<pad_size><x>1920</x><y>1080</y></pad_size>"));
        for (key, before) in changes.iter().rev() { text = xml_restore(&text, key, before.as_deref()).expect("restore"); }
        assert_eq!(text, original);
    }

    #[test]
    fn azahar_keys_carry_their_default_flags() {
        let keys = keys_for(System::ThreeDs, false, (0, 0, 0, 0));
        assert!(keys.contains(&("Layout|layout_option", "4".to_owned())));
        assert!(keys.contains(&("Layout|layout_option\\default", "false".to_owned())));
        assert!(keys.contains(&("Layout|swap_screen", "false".to_owned())));
    }

    fn journal(format: Format, text: &str, keys: &[(&'static str, String)]) -> (Journal, String) {
        let mut next = text.to_owned();
        let mut changes = Vec::new();
        for (key, value) in keys {
            let before = match format {
                Format::Toml => { let (text, before) = toml_set(&next, key, value).unwrap(); next = text; before }
                Format::CemuXml => { let (text, before) = xml_set(&next, key, value).unwrap(); next = text; before }
                Format::QtIni => ini_set(&mut next, key, value).unwrap(),
            };
            changes.push(Change { key: (*key).to_owned(), before, written: value.clone() });
        }
        (Journal { file: PathBuf::new(), format, changes, touched: false }, next)
    }

    #[test]
    fn what_he_changed_in_the_emulator_during_the_game_stays() {
        let before = "[Layout]\nlayout_option=0\nlayout_option\\default=true\nswap_screen=true\nswap_screen\\default=false\n";
        let (mut journal, during) = journal(Format::QtIni, before, &keys_for(System::ThreeDs, false, (0, 0, 0, 0)));
        assert_eq!(restored(&journal, &during).as_deref(), Some(before));
        // Azahar saves the same values with its own marks: still Core's, all back.
        let saved = during.replace("swap_screen\\default=false", "swap_screen\\default=true");
        assert_eq!(restored(&journal, &saved).as_deref(), Some(before));
        // He picked another layout: it and its mark stay, the rest goes back.
        let his = during.replace("layout_option=4", "layout_option=2");
        let after = restored(&journal, &his).unwrap();
        assert!(after.contains("layout_option=2") && after.contains("layout_option\\default=false") && after.contains("swap_screen=true"), "{after}");
        // Core pressed Swap screens itself: nothing the emulator saved counts as his.
        journal.touched = true;
        assert_eq!(restored(&journal, &his).as_deref(), Some(before));
    }

    #[test]
    fn cemus_window_place_always_goes_back() {
        let before = "<content>\n\t<open_pad>false</open_pad>\n\t<pad_position><x>5</x><y>6</y></pad_position>\n</content>\n";
        let (journal, during) = journal(Format::CemuXml, before, &keys_for(System::WiiU, false, (960, 2160, 1920, 1080)));
        let moved = during.replace("<x>960</x><y>2160</y>", "<x>0</x><y>0</y>").replace("<open_pad>true", "<open_pad>false");
        assert_eq!(restored(&journal, &moved).as_deref(), Some(before));
    }

    #[test]
    fn the_pad_and_the_stick_point_on_the_lower_screen() {
        let lower = (960, 2160, 1920, 1080);
        assert_eq!(spot(0.0, 0.0, lower), (960, 2160));
        assert_eq!(spot(1.0, 1.0, lower), (960 + 1919, 2160 + 1079));
        assert_eq!(spot(2.0, -1.0, lower), (960 + 1919, 2160));
        assert_eq!(stick_move(2000, -2000), (0.0, 0.0), "a resting stick doesn't drift");
        let (dx, dy) = stick_move(32767, 0);
        assert!(dx > 17.0 && dy == 0.0);
    }
}
