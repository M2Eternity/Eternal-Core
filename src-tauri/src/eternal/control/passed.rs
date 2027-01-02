//! The game in front as Core Control needs it, and how many presses really reached it (after Core 4.1.0; Vonn, 1 Jan 2027:
//! "Steam controller still does not work in emulators").
//!
//! The cause: a stand-in gets its presses only while its game is in front, and "in front" came from guide.rs's own answer
//! (`launcher::confirmed_foreground_game`), which needs the game's folder or program. An emulated game has neither, so it
//! refuses all of those. Since 3.4.0 the stand-in was plugged in for an emulator and then held at rest for the whole game.
//! Aster goes round it for its own pad (`dualsense_xbox::emulator_in_front`); this is the same for Core Control, and for
//! nothing else: everywhere else an emulator stays what it was.
//!
//! The count is the proof: what the stand-in was really given while a game ran, in the log when the game ends and on
//! "What emulators hear", so a silent stand-in says so by itself the next time.

use super::{Runtime, RUNTIME};
use crate::audio_devices::GameProcess;
use serde::Serialize;
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

/// The window in front belongs to another program than Core (written by `in_front`, every time round the controller loop).
static OTHER: AtomicBool = AtomicBool::new(false);
pub(super) fn other_program_in_front() -> bool { OTHER.load(Ordering::Acquire) }

/// The game in front for Core Control: `known` (the controller loop's own answer) or else the emulator whose game this is.
/// `away`: Core's panel, or a question of the emulator's own, has the controller.
#[cfg(windows)]
pub fn in_front(known: Option<GameProcess>, pid: u32, away: impl FnOnce() -> bool) -> Option<GameProcess> {
    OTHER.store(pid != 0 && pid != std::process::id(), Ordering::Release);
    if known.is_some() || pid == 0 || pid == std::process::id() || !super::session_active() { return known; }
    if !RUNTIME.lock().unwrap_or_else(|error| error.into_inner()).sessions.values().any(|session| session.emulated) { return None; }
    let front = GameProcess { pid, created: crate::launch_curtain::live_process_creation(pid)? };
    if away() { return None; }
    // Before its launch is over only the emulator's own confirmed window counts: the launch screen has the controller.
    let launching = crate::launch_curtain::covering_main();
    RUNTIME.lock().unwrap_or_else(|error| error.into_inner())
        .emulator(front, |id| !launching && crate::launcher::current_game_audio_process(id, front)).then_some(front)
}

/// Whether an emulated game Core started shows in this window, whatever plays it (Core's stand-in, the real controller or
/// Steam). For Home's and Select's shortcuts: until now they took every emulator for Core's own pages, so Home and a stick
/// (the dial, and the emulator's own shortcuts) did nothing there. Asked every time round, looked up twice a second.
#[cfg(windows)]
pub fn emulated_game(app: &tauri::AppHandle, window: windows_sys::Win32::Foundation::HWND, pid: u32, now: std::time::Instant) -> bool {
    use tauri::Manager;
    static KNOWN: Mutex<Option<(isize, std::time::Instant, bool)>> = Mutex::new(None);
    if pid == 0 || pid == std::process::id() || crate::launch_curtain::covering_main() { return false; }
    let mut known = KNOWN.lock().unwrap_or_else(|error| error.into_inner());
    if let Some((at, when, answer)) = *known {
        if at == window as isize && now.saturating_duration_since(when) < std::time::Duration::from_millis(500) { return answer; }
    }
    let answer = crate::game_dialog::interactive(window).is_none() && crate::launcher::game_of_window(window)
        .and_then(|id| crate::find_game(&app.state::<crate::store::AppState>(), &id)).is_some_and(|game| game.emulation_platform.is_some() || game.source_id.starts_with("emu-")); // the remembered library leaves the console out
    *known = Some((window as isize, now, answer));
    answer
}

impl Runtime {
    /// Pure: whether this process shows one of the emulated games playing through Core Control. `owns` answers for one whose
    /// window wasn't confirmed (yet); its process is kept from then on.
    pub(super) fn emulator(&mut self, front: GameProcess, owns: impl Fn(&str) -> bool) -> bool {
        self.sessions.iter_mut().filter(|(_, session)| session.emulated).any(|(id, session)| {
            if session.shows(front) { return true; }
            let owned = session.renderer.is_none() && owns(id);
            if owned { session.seen = Some(front); }
            owned
        })
    }
}

/// Presses of one player in a game: `sent` left the stand-in, `lost` came while another program was in front that Core
/// didn't take for the game. A press is a controller going from rest to anything.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(super) struct Count { down: bool, pub sent: u32, pub lost: u32 }

impl Count {
    /// Once a loop. `used`: something on the real controller is pressed or pushed. `sent`: the stand-in took a report that isn't
    /// at rest. `lost`: another program is in front, without Core's panel, and the press went nowhere.
    pub(super) fn note(&mut self, used: bool, sent: bool, lost: bool) {
        if !used { self.down = false; return; }
        if self.down { return; }
        if sent { self.sent = self.sent.saturating_add(1); self.down = true; }
        else if lost { self.lost = self.lost.saturating_add(1); self.down = true; }
    }
}

/// The last game on a console, for the page.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LastGame { pub name: String, pub sent: u32, pub lost: u32 }
static LAST: Mutex<BTreeMap<String, LastGame>> = Mutex::new(BTreeMap::new());

/// Presses a game must have lost, with none sent, before Core says that it heard nothing (not a stray press or two).
const SILENT: u32 = 3;

/// Pure: the log's line for a game that ends, and whether it is a fault.
fn said(name: &str, counts: &[Count]) -> Option<(String, bool)> {
    if counts.iter().all(|count| count.sent == 0 && count.lost == 0) { return None; }
    let each = counts.iter().enumerate().map(|(at, count)| format!("P{} {} sent, {} not", at + 1, count.sent, count.lost)).collect::<Vec<_>>().join("; ");
    let silent = counts.iter().all(|count| count.sent == 0) && counts.iter().any(|count| count.lost >= SILENT);
    Some((format!("[core] control: presses for {name}: {each}{}", if silent { ". The game got none of them" } else { "" }), silent))
}

/// A game's session ends: what its players' stand-ins were given is written down, and counted afresh.
pub(super) fn ended(runtime: &mut Runtime, id: &str) {
    let Some(session) = runtime.sessions.get(id) else { return };
    let (name, console) = (session.name.clone(), session.console.clone());
    let counts: Vec<Count> = runtime.players.iter_mut().map(|player| std::mem::take(&mut player.count)).collect();
    let Some((line, silent)) = said(id, &counts) else { return };
    if silent { crate::log::warn(&line); } else { crate::log::info(&line); }
    if let Some(console) = console {
        let last = LastGame { name, sent: counts.iter().map(|count| count.sent).sum(), lost: counts.iter().map(|count| count.lost).sum() };
        LAST.lock().unwrap_or_else(|error| error.into_inner()).insert(console, last);
    }
}

/// "What emulators hear": what the last game on each console got, since Core started.
#[tauri::command]
pub async fn control_last_games() -> BTreeMap<String, LastGame> { LAST.lock().unwrap_or_else(|error| error.into_inner()).clone() }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_press_counts_once_and_where_it_went() {
        let mut count = Count::default();
        for _ in 0..3 { count.note(true, true, false); }
        count.note(false, false, false);
        for _ in 0..3 { count.note(true, false, true); }
        count.note(false, false, true);
        // Under Core's own panel a press is Core's: neither.
        count.note(true, false, false);
        count.note(false, false, false);
        assert_eq!((count.sent, count.lost), (1, 1));
    }

    #[test]
    fn the_log_says_when_a_game_heard_nothing() {
        let count = |sent, lost| Count { sent, lost, ..Default::default() };
        assert_eq!(said("rom", &[count(0, 0)]), None, "nobody played");
        assert_eq!(said("rom", &[count(0, 12)]), Some(("[core] control: presses for rom: P1 0 sent, 12 not. The game got none of them".into(), true)));
        assert_eq!(said("rom", &[count(214, 4), count(9, 0)]), Some(("[core] control: presses for rom: P1 214 sent, 4 not; P2 9 sent, 0 not".into(), false)));
        assert!(!said("rom", &[count(0, 2)]).unwrap().1, "a stray press isn't a fault");
    }
}
