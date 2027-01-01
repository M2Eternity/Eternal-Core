//! Core 4.1.0 (board M41Double, item 25 of his tour: "No more presses that count twice"): just before a game starts, the page
//! asks whether anything else reads his controller too (`control_double_check`): DS4Windows, DSX or reWASD running, or Steam's
//! own layout on for a Steam game Core Control plays. Nothing wrong: no card. A program is closed only on his press
//! (`control_double_close`), never by itself, and Core changes none of its settings. Never mid-game: one that starts while a
//! game runs is one line in Activities (`look_in_game`).

use super::{GameRef, LivePad};
use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// A program that makes a second controller from his.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Program {
    pub id: &'static str,
    pub name: &'static str,
    #[serde(skip)]
    exe: &'static [&'static str],
    /// Only PlayStation controllers are read by it.
    #[serde(skip)]
    sony: bool,
}

/// reWASD's engine is what remaps; its service runs on every PC that has it, remapping or not.
const PROGRAMS: [Program; 3] = [
    Program { id: "ds4windows", name: "DS4Windows", exe: &["DS4Windows.exe"], sony: true },
    Program { id: "dsx", name: "DSX", exe: &["DSX.exe"], sony: true },
    Program { id: "rewasd", name: "reWASD", exe: &["reWASDEngine.exe"], sony: false },
];

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Double {
    /// What else reads the controller (None: nothing).
    pub program: Option<Program>,
    /// Steam's own layout is on for this Steam game beside Core Control, and he never chose between the two.
    pub steam: bool,
    /// The controller's plain name ("DualSense").
    pub pad: String,
    /// The controller pinned to this game isn't on: its name, and the one the game would start with instead (None: none is on).
    pub pinned_off: Option<String>,
    pub instead: Option<String>,
}

/// Pure: the first program that runs and reads a controller he has on.
fn reading(running: impl Fn(&str) -> bool, sony: bool, any: bool) -> Option<Program> {
    PROGRAMS.into_iter().find(|program| (if program.sony { sony } else { any }) && program.exe.iter().any(|exe| running(exe)))
}

fn sony(pads: &[LivePad]) -> bool { pads.iter().any(|pad| pad.vendor == 0x054c) }
fn reading_now(pads: &[LivePad]) -> Option<Program> { reading(crate::eternal::procs::running, sony(pads), !pads.is_empty()) }

/// Pure: whether Steam reads the same controller for a Steam game Core Control plays. `chosen`: he said which of the two
/// already. `support`: Steam's own switch for this kind of controller, as its settings file has it.
fn steam_reads(steam_game: bool, core: bool, chosen: bool, running: bool, support: Option<&str>) -> bool {
    steam_game && core && !chosen && running && support.is_some_and(|value| value != "0")
}

/// What to say before this game starts; everything empty: start it.
#[tauri::command]
pub async fn control_double_check(game: GameRef) -> Double {
    tauri::async_runtime::spawn_blocking(move || {
        let mode = super::effective_mode(&game);
        let pads = super::listed_now();
        let hands = super::in_his_hands(&pads, &game.id);
        let label = |pad: &LivePad| crate::eternal::pads::identify(pad.vendor, pad.product, &pad.name).label.to_owned();
        let pin = super::pinned(&game.id).filter(|pin| pin.pad(&pads).is_none());
        // Steam keeps one switch per family. A Steam Controller has none: Core leaves it to Steam in a Steam game.
        let key = hands.and_then(|pad| match pad.kind {
            "dualsense" => Some("SteamController_PSSupport"),
            "steam" | "steam2026" | "guitar" | "wiimote" => None,
            _ if pad.vendor == 0x057e => Some("SteamController_SwitchSupport"),
            _ => Some("SteamController_XBoxSupport"),
        });
        let support = key.and_then(super::steam::support);
        let steam = steam_reads(game.source == "steam", mode.mode == "core", mode.chosen.is_some(), crate::eternal::steam_tools::steam_running(), support.as_deref());
        // Core 4.1.0 (review): only where Core plays the game too. In one that gets the controller as it is (anti-cheat, his own choice)
        // such a program is how he plays it.
        let program = reading_now(&pads).filter(|_| mode.mode == "core");
        if program.is_some() || steam || pin.is_some() {
            crate::log::info(&format!("[core] control: before {}: {}{}{}", game.id, program.map_or("no program reads the controller".to_owned(), |program| format!("{} reads the controller too", program.name)),
                if steam { ", Steam's own layout is on too" } else { "" }, if pin.is_some() { ", its pinned controller is off" } else { "" }));
        }
        Double { program, steam, pad: hands.map(label).unwrap_or_default(), instead: pin.as_ref().and_then(|_| hands.map(label)),
            pinned_off: pin.map(|pin| if pin.name.is_empty() { "Its controller".into() } else { pin.name }) }
    }).await.unwrap_or_default()
}

/// His press: the program is asked to close, ended if it stays, and looked for again. False: it runs still, or came back by
/// itself (its own settings start it again; the card says where to look).
#[tauri::command]
pub async fn control_double_close(program: String) -> bool {
    let Some(found) = PROGRAMS.into_iter().find(|entry| entry.id == program) else { return false };
    tauri::async_runtime::spawn_blocking(move || {
        let pids = || found.exe.iter().flat_map(|exe| crate::eternal::procs::pids_named(exe)).collect::<Vec<_>>();
        let gone_within = |limit: Duration| { let at = Instant::now(); while at.elapsed() < limit { if pids().is_empty() { return true; } std::thread::sleep(Duration::from_millis(100)); } pids().is_empty() };
        ask_to_close(&pids());
        if !gone_within(Duration::from_millis(1500)) { for pid in pids() { end(pid); } }
        let gone = gone_within(Duration::from_millis(1500));
        // One set to come back does so within a moment.
        if gone { std::thread::sleep(Duration::from_millis(1500)); }
        let closed = gone && pids().is_empty();
        crate::log::info(&format!("[core] control: {} {} (his press)", found.name, if closed { "closed" } else if gone { "closed, but came back by itself" } else { "couldn't be closed" }));
        closed
    }).await.unwrap_or(false)
}

#[cfg(windows)]
fn ask_to_close(pids: &[u32]) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowThreadProcessId, PostMessageW, WM_CLOSE};
    unsafe extern "system" fn each(window: windows_sys::Win32::Foundation::HWND, data: isize) -> i32 {
        let pids = &*(data as *const Vec<u32>);
        let mut pid = 0u32;
        GetWindowThreadProcessId(window, &mut pid);
        if pids.contains(&pid) { PostMessageW(window, WM_CLOSE, 0, 0); }
        1
    }
    let pids = pids.to_vec();
    unsafe { EnumWindows(Some(each), (&pids as *const Vec<u32>) as isize); }
}
#[cfg(not(windows))]
fn ask_to_close(_pids: &[u32]) {}

#[cfg(windows)]
fn end(pid: u32) {
    use windows_sys::Win32::{Foundation::CloseHandle, System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE}};
    unsafe {
        let process = OpenProcess(PROCESS_TERMINATE, 0, pid);
        if process.is_null() { return; }
        TerminateProcess(process, 0);
        CloseHandle(process);
    }
}
#[cfg(not(windows))]
fn end(_pid: u32) {}

// ——— Mid-game: Activities only ———

/// What he knows about already in this game: running as it started (the card asked), or told since.
static KNOWN: Mutex<Vec<&'static str>> = Mutex::new(Vec::new());

/// A game starts: what runs now was the card's to say.
pub fn starting() {
    if let Ok(mut known) = KNOWN.lock() {
        *known = PROGRAMS.iter().filter(|program| program.exe.iter().any(|exe| crate::eternal::procs::running(exe))).map(|program| program.id).collect();
    }
}

/// Every 20 seconds of a Core Control game: one that started since is told once, never over the game.
pub fn look_in_game() {
    let pads = super::LIVE.lock().map(|live| live.pads.clone()).unwrap_or_default();
    let Some(program) = reading_now(&pads) else { return };
    let Ok(mut known) = KNOWN.lock() else { return };
    if known.contains(&program.id) { return; }
    known.push(program.id);
    drop(known);
    crate::log::info(&format!("[core] control: {} started in the game and reads the controller too", program.name));
    super::notice("double", program.name);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_program_that_reads_his_controller_is_said() {
        let found = |runs: &'static str, sony: bool, any: bool| reading(|exe| exe == runs, sony, any).map(|program| program.name);
        assert_eq!(found("DS4Windows.exe", true, true), Some("DS4Windows"));
        assert_eq!(found("DS4Windows.exe", false, true), None, "no PlayStation controller is on");
        assert_eq!(found("DSX.exe", true, true), Some("DSX"));
        assert_eq!(found("reWASDEngine.exe", false, true), Some("reWASD"));
        assert_eq!(found("reWASDService.exe", false, true), None, "its service runs on every PC that has it");
        assert_eq!(found("reWASDEngine.exe", false, false), None);
        assert_eq!(found("notepad.exe", true, true), None);
    }

    #[test]
    fn steam_is_asked_about_once_and_only_where_it_reads_too() {
        assert!(steam_reads(true, true, false, true, Some("2")));
        assert!(!steam_reads(true, true, true, true, Some("2")), "he chose already");
        assert!(!steam_reads(true, true, false, true, Some("0")));
        assert!(!steam_reads(true, true, false, true, None), "unknown: nothing to say");
        assert!(!steam_reads(true, true, false, false, Some("2")), "Steam isn't running");
        assert!(!steam_reads(false, true, false, true, Some("2")));
        assert!(!steam_reads(true, false, false, true, Some("2")));
    }
}
