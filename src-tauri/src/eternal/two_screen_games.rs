//! Core 3.3.0 (S1, board Tour32TwoScreens): two-screen games. DS, 3DS and Wii U games put the top screen (or the TV picture)
//! on the TV and the lower screen (or the GamePad) on the monitor under it. Checked in each emulator's own code at the version
//! Core installs (tour32/causes/E-twoscreens.md):
//!
//! - DS: standalone melonDS 1.1 (a RetroArch core can only draw one window). `[Instance0.Window0] ScreenSizing = 4` (top
//!   only) and `[Instance0.Window1] Enabled = true, ScreenSizing = 5` (bottom only), launched without `--fullscreen`; Core
//!   moves each window to its screen and presses the full-screen key once (one press toggles every window). Two-screen DS
//!   launches switch the game to melonDS for that launch only; Core copies the game's save from RetroArch across first and
//!   back after (his yes, 25 Dec). Save states don't carry.
//! - 3DS: Azahar 2127.1's separate windows layout (`[Layout] layout_option = 4`); Core moves the second window to the
//!   monitor, makes it full screen there (F11 with it active) and gives focus back to the first.
//! - Wii U: Cemu 2.6's separate GamePad view (`open_pad`, `pad_position`, `pad_size` in settings.xml, written for the
//!   monitor before the launch); F11 in it, focus back to the TV window.
//!
//! Every key is written for this launch only: its value before goes into a journal (Core's own folder) and is put back when
//! the emulator closes, or at the next start of Core after a crash. A black cover sits on the monitor while the game opens.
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

struct DsSaves { retro: PathBuf, melon: PathBuf, since: SystemTime }
static DS_SAVES: Mutex<Option<DsSaves>> = Mutex::new(None);

/// Pure: which way a save goes. `from` is newer (or `to` is missing): copy. Same age or older: leave it.
pub fn should_copy(from: Option<SystemTime>, to: Option<SystemTime>) -> bool {
    match (from, to) { (Some(_), None) => true, (Some(from), Some(to)) => from > to, _ => false }
}

fn modified(path: &Path) -> Option<SystemTime> { std::fs::metadata(path).and_then(|meta| meta.modified()).ok() }

/// Copies `from` over `to`, keeping `to` first as `<name>.before-two-screens` (a second keep gets a number). Never deletes.
fn copy_keeping(from: &Path, to: &Path) -> Result<(), String> {
    if crate::eternal::core_folders::is_onedrive(to) { return Err("that folder is in OneDrive".into()); }
    if to.is_file() {
        let name = to.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let mut keep = to.with_file_name(format!("{name}.before-two-screens"));
        let mut n = 2;
        while keep.exists() && n < 100 { keep = to.with_file_name(format!("{name}.before-two-screens-{n}")); n += 1; }
        std::fs::copy(to, &keep).map_err(|error| error.to_string())?;
    }
    if let Some(parent) = to.parent() { std::fs::create_dir_all(parent).map_err(|error| error.to_string())?; }
    let temp = to.with_extension("core-two-screens.tmp");
    std::fs::copy(from, &temp).map_err(|error| error.to_string())?;
    std::fs::rename(&temp, to).map_err(|error| { let _ = std::fs::remove_file(&temp); error.to_string() })
}

/// Before a two-screen DS launch: RetroArch's save for this game goes to melonDS when it is newer (his yes, 25 Dec).
pub fn ds_save_across(game_id: &str, rom: &Path, retro_program: &Path, melon_program: &Path) {
    use super::saves::places::{save_file, Kind};
    let (Some(retro), Some(melon)) = (save_file(Kind::RetroArch, retro_program, rom, None, None), save_file(Kind::BesideRom, melon_program, rom, None, None)) else {
        crate::log::info(&format!("[core:twoscreens] DS {game_id}: no save place found; melonDS starts with its own"));
        return;
    };
    if should_copy(modified(&retro), modified(&melon)) {
        match copy_keeping(&retro, &melon) {
            Ok(()) => crate::log::info(&format!("[core:twoscreens] DS {game_id}: RetroArch's save copied to melonDS for two screens")),
            Err(error) => crate::log::warn(&format!("[core:twoscreens] DS {game_id}: the save wasn't copied to melonDS ({error})")),
        }
    } else {
        crate::log::info(&format!("[core:twoscreens] DS {game_id}: melonDS's save is the newer one (or there's none to copy)"));
    }
    *DS_SAVES.lock().unwrap_or_else(|e| e.into_inner()) = Some(DsSaves { retro, melon, since: SystemTime::now() });
}

/// After the game: melonDS's save goes back to RetroArch when it was written during the game.
fn ds_save_back() {
    let Some(saves) = DS_SAVES.lock().unwrap_or_else(|e| e.into_inner()).take() else { return };
    let written = modified(&saves.melon).is_some_and(|at| at > saves.since);
    if !written { crate::log::info("[core:twoscreens] DS: the game didn't write its save; RetroArch's stays as it was"); return; }
    match copy_keeping(&saves.melon, &saves.retro) {
        Ok(()) => crate::log::info("[core:twoscreens] DS: melonDS's save copied back to RetroArch"),
        Err(error) => crate::log::warn(&format!("[core:twoscreens] DS: the save wasn't copied back to RetroArch ({error})")),
    }
}

// ——— Settings written for one launch, and put back ———

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
enum Format { Toml, QtIni, CemuXml }

#[derive(Clone, Debug, Serialize, Deserialize)]
struct Change { key: String, before: Option<String> }

#[derive(Clone, Debug, Serialize, Deserialize)]
struct Journal { file: PathBuf, format: Format, changes: Vec<Change> }

fn journal_path() -> Option<PathBuf> { crate::eternal::core_folders::root().map(|root| root.join("two-screens-session.json")) }

fn save_journal(journal: &Journal) {
    let Some(path) = journal_path() else { return };
    if let Some(parent) = path.parent() { let _ = std::fs::create_dir_all(parent); }
    let temp = path.with_extension("json.tmp");
    if std::fs::write(&temp, serde_json::to_vec_pretty(journal).unwrap_or_default()).is_ok() { let _ = std::fs::rename(&temp, &path); }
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

const WRITE_ERROR: &str = "Couldn't set the emulator up for two screens";

/// Writes these keys for this launch and keeps what they were in the journal.
fn write_for_launch(file: &Path, format: Format, keys: &[(&str, String)]) -> Result<Journal, &'static str> {
    let original = crate::emulator_bios::read_firmware_config(file, WRITE_ERROR)?.unwrap_or_default();
    let mut next = original.clone();
    let mut changes = Vec::new();
    for (key, value) in keys {
        let before = match format {
            Format::Toml => { let (text, before) = toml_set(&next, key, value).ok_or(WRITE_ERROR)?; next = text; before }
            Format::CemuXml => { let (text, before) = xml_set(&next, key, value).ok_or(WRITE_ERROR)?; next = text; before }
            Format::QtIni => ini_set(&mut next, key, value).ok_or(WRITE_ERROR)?,
        };
        changes.push(Change { key: (*key).to_owned(), before });
    }
    let journal = Journal { file: file.to_path_buf(), format, changes };
    save_journal(&journal);
    crate::emulator_bios::write_emulator_config(file, Some(&original), &next, WRITE_ERROR)?;
    Ok(journal)
}

/// Puts every key of the journal back, whatever the emulator wrote meanwhile.
fn put_back(journal: &Journal) -> Result<(), &'static str> {
    let Some(original) = crate::emulator_bios::read_firmware_config(&journal.file, WRITE_ERROR)? else { return Ok(()) };
    let mut next = original.clone();
    for change in journal.changes.iter().rev() {
        match journal.format {
            Format::Toml => next = toml_restore(&next, &change.key, change.before.as_deref()).ok_or(WRITE_ERROR)?,
            Format::CemuXml => next = xml_restore(&next, &change.key, change.before.as_deref()).ok_or(WRITE_ERROR)?,
            Format::QtIni => ini_restore(&mut next, &change.key, change.before.as_deref()).ok_or(WRITE_ERROR)?,
        }
    }
    crate::emulator_bios::write_emulator_config(&journal.file, Some(&original), &next, WRITE_ERROR)?;
    if let Some(path) = journal_path() { let _ = std::fs::remove_file(path); }
    Ok(())
}

/// At Core's start (and before each launch): a journal left by a crash or a power cut is put back, unless that emulator is
/// still running.
pub fn restore_leftover() {
    let Some(path) = journal_path() else { return };
    let Ok(text) = std::fs::read_to_string(&path) else { return };
    let Ok(journal) = serde_json::from_str::<Journal>(&text) else { return };
    let system = match journal.format { Format::Toml => System::Ds, Format::QtIni => System::ThreeDs, Format::CemuXml => System::WiiU };
    if !system.pids().is_empty() { return; }
    match put_back(&journal) {
        Ok(()) => crate::log::info("[core:twoscreens] settings from a two-screen game that didn't close cleanly were put back"),
        Err(error) => crate::log::warn(&format!("[core:twoscreens] couldn't put back a two-screen game's settings: {error}")),
    }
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
    stop: Arc<AtomicBool>,
}
static LIVE: Mutex<Option<Live>> = Mutex::new(None);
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
pub fn is_second_window(hwnd: isize) -> bool { hwnd != 0 && SECOND.load(Ordering::Relaxed) == hwnd }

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
    if !wanted_for(app, game_id, system) { return None; }
    let (tv, lower) = screens_for(app, system)?;
    restore_leftover();
    super::screen_controls::wake_if_asleep(app);
    let swap = eternal_bool(app, "twoScreensSwap", false) && system != System::WiiU;
    let file = match system { System::Ds => melonds_config(program), System::ThreeDs => azahar_config(program), System::WiiU => cemu_config(program) };
    let Some(file) = file else {
        crate::log::warn(&format!("[core:twoscreens] {}: the emulator's settings file wasn't found; the game opens on the TV alone", system.name()));
        return None;
    };
    let format = match system { System::Ds => Format::Toml, System::ThreeDs => Format::QtIni, System::WiiU => Format::CemuXml };
    let journal = match write_for_launch(&file, format, &keys_for(system, swap, (lower.x, lower.y, lower.width, lower.height))) {
        Ok(journal) => journal,
        Err(error) => { crate::log::warn(&format!("[core:twoscreens] {}: {error}; the game opens on the TV alone", system.name())); return None; }
    };
    // melonDS: launched windowed, so one press of its full-screen key takes both windows full screen on their own screens.
    if system == System::Ds { args.retain(|arg| arg != "--fullscreen" && arg != "-f"); }
    crate::log::info(&format!("[core:twoscreens] {} game {game_id}: top screen on {}, lower screen on {}{}", system.name(), tv.name, lower.name,
        if swap { " (swapped)" } else { "" }));
    let stop = Arc::new(AtomicBool::new(false));
    live(|slot| *slot = Some(Live { system, game_id: game_id.to_owned(), tv: tv.clone(), lower: lower.clone(), swap, stop: stop.clone() }));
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
        if let Err(error) = put_back(&journal) { crate::log::warn(&format!("[core:twoscreens] settings not put back: {error} (tried again at the next start)")); }
        if system == System::Ds { ds_save_back(); }
        live(|slot| *slot = None);
        FIRST.store(0, Ordering::Relaxed);
        SECOND.store(0, Ordering::Relaxed);
        #[cfg(windows)]
        native::release_cursor();
        crate::log::info("[core:twoscreens] ended: the emulator's settings are back as they were");
        use tauri::Emitter;
        let _ = ended_app.emit_to("main", "core-two-screens", serde_json::json!({ "kind": "ended" }));
    }))
}

/// The monitor went away mid-game: what was on it comes back to the TV (two_screens.rs's watch).
pub fn monitor_gone(app: &AppHandle) {
    let Some(system) = live(|live| live.as_ref().map(|live| live.system)) else { return };
    if FOLDED.swap(true, Ordering::Relaxed) { return; }
    #[cfg(windows)]
    native::fold_to_tv(system);
    use tauri::Emitter;
    let _ = app.emit_to("main", "core-two-screens", serde_json::json!({ "kind": "gone", "system": system.name() }));
}

/// Swap screens, live: Azahar swaps its own pictures (F9); melonDS and Cemu change places on the two screens.
pub fn swap_now() -> Result<SessionState, String> {
    if FOLDED.load(Ordering::Relaxed) { return Err("The monitor is off, so there's nothing to swap".into()); }
    let (system, tv, lower, swapped) = live(|live| live.as_mut().map(|live| { live.swap = !live.swap; (live.system, live.tv.clone(), live.lower.clone(), live.swap) }))
        .ok_or("No two-screen game is running")?;
    crate::log::info(&format!("[core:twoscreens] swap screens ({}): {}", system.name(), if swapped { "lower screen on the TV" } else { "back as it was" }));
    #[cfg(windows)]
    native::swap(system, &tv, &lower, swapped);
    #[cfg(not(windows))]
    let _ = (tv, lower);
    Ok(state())
}

/// Core Control's hook (control/mod.rs): during a two-screen game, a pointer on the lower screen. The DualSense touchpad and
/// the Steam Controller's right pad map spot for spot (a press touches); on a DS or 3DS game the right stick moves the pointer
/// and R3 touches (Wii U games use the right stick, so there only the pads point). Answers the report the game gets. `game`: the
/// one in front; another game played while this one is suspended keeps its own right stick.
pub fn pointer(game: Option<&str>, kind: &str, input: &super::control::engine::Input, mut report: super::control::engine::Report,
    extra: &mut super::control::engine::Extra) -> super::control::engine::Report {
    if FOLDED.load(Ordering::Relaxed) { return report; }
    let Some((system, lower)) = live(|live| live.as_ref().filter(|live| points(&live.game_id, game)).map(|live| (live.system, live.lower.clone())))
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

#[cfg(windows)]
mod native {
    use super::*;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_CONTROL, VK_F10, VK_F11, VK_F9, VK_TAB};
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    fn pid_of(hwnd: HWND) -> u32 { let mut pid = 0u32; unsafe { GetWindowThreadProcessId(hwnd, &mut pid) }; pid }

    /// The emulator's visible top-level windows, in z-order: (window, owned, title).
    fn windows_of(pids: &[u32]) -> Vec<(HWND, bool, String)> {
        unsafe extern "system" fn each(hwnd: HWND, data: LPARAM) -> i32 {
            let list = unsafe { &mut *(data as *mut Vec<HWND>) };
            list.push(hwnd);
            1
        }
        let mut all: Vec<HWND> = Vec::new();
        unsafe { EnumWindows(Some(each), &mut all as *mut _ as LPARAM) };
        all.into_iter().filter(|hwnd| unsafe { IsWindowVisible(*hwnd) } != 0 && pids.contains(&pid_of(*hwnd))).map(|hwnd| {
            let owned = unsafe { !GetWindow(hwnd, GW_OWNER).is_null() };
            let mut title = [0u16; 256];
            let len = unsafe { GetWindowTextW(hwnd, title.as_mut_ptr(), title.len() as i32) }.max(0) as usize;
            (hwnd, owned, String::from_utf16_lossy(&title[..len]))
        }).filter(|(_, _, title)| !title.is_empty()).collect()
    }

    fn place(hwnd: HWND, screen: &Screen) -> bool {
        unsafe { SetWindowPos(hwnd, std::ptr::null_mut(), screen.x, screen.y, screen.width as i32, screen.height as i32, SWP_NOZORDER | SWP_NOACTIVATE) != 0 }
    }

    fn front(hwnd: HWND) -> bool {
        unsafe {
            if IsIconic(hwnd) != 0 { ShowWindow(hwnd, SW_RESTORE); }
            SetForegroundWindow(hwnd);
        }
        std::thread::sleep(Duration::from_millis(120));
        unsafe { GetForegroundWindow() == hwnd }
    }

    fn key(code: u16, up: bool) -> INPUT {
        INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: code, wScan: 0, dwFlags: if up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 } } }
    }

    fn press(codes: &[u16]) {
        let mut inputs: Vec<INPUT> = codes.iter().map(|code| key(*code, false)).collect();
        inputs.extend(codes.iter().rev().map(|code| key(*code, true)));
        unsafe { SendInput(inputs.len() as u32, inputs.as_ptr(), std::mem::size_of::<INPUT>() as i32) };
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

    /// Waits for the emulator's windows, places them, makes the second one full screen, then keeps the pointer on the lower
    /// screen while the game is in front, until the game ends.
    pub(super) fn run(app: AppHandle, system: System, tv: Screen, lower: Screen, stop: Arc<AtomicBool>) {
        let _ = app;
        let cover = Cover::show(&lower);
        let started = Instant::now();
        let (first, second) = loop {
            if stop.load(Ordering::Relaxed) { return; }
            if started.elapsed() > Duration::from_secs(60) {
                crate::log::warn(&format!("[core:twoscreens] {}: the second window didn't show in 60 s; the game stays as it opened", system.name()));
                return;
            }
            let pids = system.pids();
            let windows = windows_of(&pids);
            let found = match system {
                System::Ds => windows.iter().find(|w| !w.1).zip(windows.iter().find(|w| w.1)).map(|(a, b)| (a.0, b.0)),
                System::ThreeDs => {
                    let unowned: Vec<&(HWND, bool, String)> = windows.iter().filter(|w| !w.1).collect();
                    let second = unowned.iter().find(|w| w.2.contains("Secondary")).or_else(|| unowned.get(1)).map(|w| w.0);
                    let first = unowned.iter().find(|w| Some(w.0) != second).map(|w| w.0);
                    first.zip(second)
                }
                System::WiiU => {
                    let pad = windows.iter().find(|w| w.2.contains("GamePad View")).map(|w| w.0);
                    let first = windows.iter().find(|w| !w.1 && Some(w.0) != pad && !w.2.contains("GamePad View")).map(|w| w.0);
                    first.zip(pad)
                }
            };
            if let Some(pair) = found { break pair; }
            std::thread::sleep(Duration::from_millis(250));
        };
        FIRST.store(first as isize, Ordering::Relaxed);
        SECOND.store(second as isize, Ordering::Relaxed);
        // A moment for the emulator to finish drawing its windows.
        std::thread::sleep(Duration::from_millis(500));
        if FOLDED.load(Ordering::Relaxed) { drop(cover); fold_to_tv(system); return; } // the monitor went while the game opened
        let full = match system {
            System::Ds => {
                place(first, &tv);
                place(second, &lower);
                let focused = front(first);
                press(&[VK_F11]);
                focused
            }
            System::ThreeDs => {
                place(second, &lower);
                let focused = front(second);
                press(&[VK_F11]);
                std::thread::sleep(Duration::from_millis(250));
                front(first);
                focused
            }
            System::WiiU => {
                let focused = front(second);
                press(&[VK_F11]);
                std::thread::sleep(Duration::from_millis(250));
                front(first);
                focused
            }
        };
        std::thread::sleep(Duration::from_millis(400));
        drop(cover);
        crate::log::info(&format!("[core:twoscreens] {}: windows placed in {} ms; full screen {}", system.name(), started.elapsed().as_millis(),
            if full { "pressed with the window in front" } else { "pressed, but Windows kept another window in front (the window stays sized to the monitor)" }));
        // The pointer stays on the lower screen while the game is in front (let go whenever Core is).
        while !stop.load(Ordering::Relaxed) && !FOLDED.load(Ordering::Relaxed) {
            let front = unsafe { GetForegroundWindow() };
            let in_game = !front.is_null() && system.pids().contains(&pid_of(front));
            if in_game && !CLIPPED.load(Ordering::Relaxed) {
                let rect = RECT { left: lower.x, top: lower.y, right: lower.x + lower.width as i32, bottom: lower.y + lower.height as i32 };
                if unsafe { ClipCursor(&rect) } != 0 { CLIPPED.store(true, Ordering::Relaxed); }
            } else if !in_game {
                release_cursor();
            }
            std::thread::sleep(Duration::from_millis(400));
        }
        release_cursor();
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
                if system == System::ThreeDs { press(&[VK_F10]); crate::log::info("[core:twoscreens] monitor gone: Azahar's next layout puts both screens on the TV"); }
                else { press(&[VK_CONTROL, VK_TAB]); crate::log::info("[core:twoscreens] monitor gone: Cemu shows the GamePad on the TV (Ctrl+Tab)"); }
            }
            System::Ds if !second.is_null() => { unsafe { ShowWindow(second, SW_MINIMIZE) }; crate::log::info("[core:twoscreens] monitor gone: melonDS's lower window is hidden; the next launch uses one screen"); }
            _ => {}
        }
    }

    pub(super) fn swap(system: System, tv: &Screen, lower: &Screen, swapped: bool) {
        let (first, second) = (FIRST.load(Ordering::Relaxed) as HWND, SECOND.load(Ordering::Relaxed) as HWND);
        if first.is_null() || second.is_null() { return; }
        match system {
            System::ThreeDs => { front(first); press(&[VK_F9]); }
            System::Ds | System::WiiU => {
                // Out of full screen, change places, back in (Qt and wx don't follow a move while full screen).
                let toggle = if system == System::Ds { first } else { second };
                front(toggle);
                press(&[VK_F11]);
                if system == System::WiiU { front(first); press(&[VK_F11]); }
                std::thread::sleep(Duration::from_millis(250));
                let (on_tv, on_monitor) = if swapped { (second, first) } else { (first, second) };
                place(on_tv, tv);
                place(on_monitor, lower);
                std::thread::sleep(Duration::from_millis(150));
                front(toggle);
                press(&[VK_F11]);
                if system == System::WiiU { front(first); press(&[VK_F11]); }
                front(first);
            }
        }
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

    #[test]
    fn saves_go_the_newer_way_only() {
        let old = SystemTime::UNIX_EPOCH + Duration::from_secs(100);
        let new = SystemTime::UNIX_EPOCH + Duration::from_secs(200);
        assert!(should_copy(Some(new), Some(old)));
        assert!(should_copy(Some(old), None));
        assert!(!should_copy(Some(old), Some(new)));
        assert!(!should_copy(Some(old), Some(old)));
        assert!(!should_copy(None, Some(old)));
    }

    #[test]
    fn copying_a_save_keeps_the_one_it_replaces() {
        let dir = std::env::temp_dir().join(format!("core-two-screens-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        let (from, to) = (dir.join("game.srm"), dir.join("game.sav"));
        std::fs::write(&from, b"new").unwrap();
        std::fs::write(&to, b"old").unwrap();
        copy_keeping(&from, &to).unwrap();
        assert_eq!(std::fs::read(&to).unwrap(), b"new");
        assert_eq!(std::fs::read(dir.join("game.sav.before-two-screens")).unwrap(), b"old");
        copy_keeping(&from, &to).unwrap();
        assert!(dir.join("game.sav.before-two-screens-2").is_file(), "a second keep never replaces the first");
        let _ = std::fs::remove_dir_all(&dir);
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
