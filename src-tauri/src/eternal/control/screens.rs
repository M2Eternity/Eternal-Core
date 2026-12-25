//! Core 3.3.0 (tour32/causes/F-screencontrols.md, his rule 25 Dec: "The controls should be locked to each screen ... a double
//! press of the home button to move the controller over to the other screen"; "Lock in both"). Each controller is on one
//! screen: the TV (every controller starts there) or the monitor under it. A controller on the monitor no longer plays the
//! game on the TV: in Core Control's own mode its virtual pad rests (it stays plugged in, so the game sees no disconnect).
//! The DS, 3DS and Wii U two-screen games count as one screen, the TV. The guitar and Wii Remotes stay on the TV.
//!
//! Log prefix `[core:screens]`.

use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter};

use super::engine::Extra;

static ON_MONITOR: Mutex<BTreeSet<usize>> = Mutex::new(BTreeSet::new());
/// Each player's kind of controller, as the loop last saw it.
static KINDS: Mutex<BTreeMap<usize, &'static str>> = Mutex::new(BTreeMap::new());
/// The player who pressed Home last (index + 1; 0: nobody yet).
static LAST_HOME: AtomicUsize = AtomicUsize::new(0);
/// SDL's Home (guide) button.
const GUIDE: u64 = 1 << 5;

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> { mutex.lock().unwrap_or_else(|error| error.into_inner()) }

/// Pure: whether a kind of controller can leave the TV (the guitar skips HidHide by design; Dolphin talks to the bar itself).
pub fn can_move(kind: &str) -> bool { !matches!(kind, "guitar" | "wiimote") }

/// The session loop, for every player each pass: what it is and whether Home is down.
pub fn seen(index: usize, kind: &'static str, buttons: u64) {
    lock(&KINDS).insert(index, kind);
    if buttons & GUIDE != 0 { LAST_HOME.store(index + 1, Ordering::Relaxed); }
}

pub fn on_monitor(index: usize) -> bool { lock(&ON_MONITOR).contains(&index) }

/// A controller on the monitor sends the game nothing: no keys, no pointer (Core's own actions still run).
pub fn rest(extra: &mut Extra) {
    extra.keys.clear();
    extra.mouse_buttons = 0;
    extra.mouse = (0.0, 0.0);
    extra.wheel = 0;
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Moved { pub player: usize, pub screen: &'static str, pub stays: bool }

/// Moves the controller that pressed Home last to the other screen. None: no monitor (today's double Home applies).
pub fn move_last(app: &AppHandle) -> Option<Moved> {
    super::super::two_screens::layout(app).lower.as_ref()?;
    let index = LAST_HOME.load(Ordering::Relaxed).saturating_sub(1);
    let kind = lock(&KINDS).get(&index).copied().unwrap_or("generic");
    if !can_move(kind) {
        crate::log::info(&format!("[core:screens] P{} ({kind}) stays on the TV", index + 1));
        return Some(Moved { player: index + 1, screen: "tv", stays: true });
    }
    let mut set = lock(&ON_MONITOR);
    let screen = if set.remove(&index) { "tv" } else { set.insert(index); "monitor" };
    drop(set);
    crate::log::info(&format!("[core:screens] P{} moved to the {screen}", index + 1));
    let moved = Moved { player: index + 1, screen, stays: false };
    let _ = app.emit_to("main", "core-controller-screen", &moved);
    Some(moved)
}

/// The monitor went away: every controller is back on the TV.
pub fn monitor_changed(app: &AppHandle, here: bool) {
    if here { return; }
    let had = std::mem::take(&mut *lock(&ON_MONITOR));
    if !had.is_empty() {
        crate::log::info(&format!("[core:screens] the monitor went away: {} controller(s) back on the TV", had.len()));
        let _ = app.emit_to("main", "core-controller-screen", serde_json::json!({ "player": 0, "screen": "tv", "all": true }));
    }
}

pub fn report() -> serde_json::Value {
    serde_json::json!({ "controllersOnMonitor": lock(&ON_MONITOR).iter().map(|index| index + 1).collect::<Vec<_>>() })
}

/// Home twice, with the monitor on: the controller that pressed it goes to the other screen.
#[tauri::command]
pub async fn core_controller_move(app: AppHandle) -> Option<Moved> {
    tauri::async_runtime::spawn_blocking(move || move_last(&app)).await.ok().flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_guitar_and_wii_remotes_stay_on_the_tv() {
        assert!(!can_move("guitar"));
        assert!(!can_move("wiimote"));
        assert!(can_move("dualsense"));
        assert!(can_move("steam2026"));
    }

    #[test]
    fn a_controller_on_the_monitor_sends_the_game_nothing() {
        let mut extra = Extra::default();
        extra.keys.insert(0x41);
        extra.mouse = (3.0, 1.0);
        extra.core.insert("capture".into());
        rest(&mut extra);
        assert!(extra.keys.is_empty());
        assert_eq!(extra.mouse, (0.0, 0.0));
        assert!(extra.core.contains("capture"));
    }
}
