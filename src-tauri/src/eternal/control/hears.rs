//! Core 4.1.0 (board M41Test, "See what the game really gets"; src/eternal/control/menu/HearPage.tsx). It checks the setup, not a
//! running emulator, and the page says so:
//! - `control_sends`: what Core's stand-in controller would send a game for the buttons he presses now, through the very mapping
//!   a game gets (engine.rs). The stand-in itself isn't plugged in for it.
//! - `control_hears`: what the emulator's own settings file gives each button for player 1, where Core can read that file, and
//!   when the emulator's program last changed (so Core can ask for a new check after an update). Reading only.

use super::{engine, hears_read, store, LIVE};
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Mutex;
use std::time::Instant;

/// The mapping's own memory (turbo, toggles), per controller being checked.
static CHECKED: Mutex<Option<(String, engine::State)>> = Mutex::new(None);

const BUTTONS: [(&str, u16); 14] = [("up", 0x0001), ("down", 0x0002), ("left", 0x0004), ("right", 0x0008), ("menu", 0x0010), ("view", 0x0020), ("l3", 0x0040),
    ("r3", 0x0080), ("lb", 0x0100), ("rb", 0x0200), ("a", 0x1000), ("b", 0x2000), ("x", 0x4000), ("y", 0x8000)];

/// Pure: a report's pressed controls by name; a trigger counts from about a third, as emulators take it.
fn named(report: &engine::Report) -> Vec<&'static str> {
    let mut out: Vec<_> = BUTTONS.iter().filter(|(_, bit)| report.buttons & bit != 0).map(|(name, _)| *name).collect();
    if report.lt >= 76 { out.push("lt"); }
    if report.rt >= 76 { out.push("rt"); }
    out
}

/// What the stand-in would send now for this controller, with its layout for every game.
#[tauri::command]
pub async fn control_sends(key: String) -> Vec<&'static str> {
    let now = Instant::now();
    let pad = {
        let mut live = LIVE.lock().unwrap_or_else(|error| error.into_inner());
        live.lease = Some(now);
        live.pads.iter().find(|pad| pad.key == key).cloned()
    };
    let Some(pad) = pad else { return Vec::new() };
    let profile = store::resolve(None, pad.kind);
    let input = engine::Input { buttons: pad.buttons, axes: pad.axes, motion: pad.motion };
    let mut checked = CHECKED.lock().unwrap_or_else(|error| error.into_inner());
    if checked.as_ref().is_none_or(|(known, _)| *known != key) { *checked = Some((key, engine::State::default())); }
    let Some((_, state)) = checked.as_mut() else { return Vec::new() };
    let (report, _keys_and_mouse_stay_here) = engine::map(&profile, &input, state, now);
    named(&report)
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Hears {
    /// Its settings file was read.
    pub read: bool,
    /// Console button → the stand-in's control.
    pub map: BTreeMap<String, String>,
    /// What player 1 is set to instead of a controller.
    pub other: Option<String>,
    /// When the emulator's program last changed (epoch s; 0 unknown).
    pub updated: i64,
}

/// The settings file Core can read for this emulator, beside its program (Core's own copies keep everything there).
fn file_of(preset: &str, folder: &Path) -> Option<std::path::PathBuf> {
    Some(match preset {
        "pcsx2" => folder.join("inis/PCSX2.ini"),
        "duckstation" => folder.join("settings.ini"),
        "dolphin" => folder.join("User/Config/GCPadNew.ini"),
        _ => return None,
    })
}

fn look(platform: &str, preset: &str, executable: &Path) -> Hears {
    let updated = std::fs::metadata(executable).and_then(|meta| meta.modified()).ok()
        .and_then(|at| at.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |since| since.as_secs() as i64);
    let said = executable.parent().and_then(|folder| file_of(preset, folder)).and_then(|file| std::fs::read_to_string(file).ok())
        .and_then(|text| match (preset, platform) {
            ("pcsx2", _) | ("duckstation", _) => hears_read::playstation(&text),
            ("dolphin", "gc") => hears_read::gamecube(&text),
            _ => None,
        });
    let read = said.is_some();
    let said = said.unwrap_or_default();
    Hears { read, map: said.map.into_iter().map(|(console, control)| (console.to_owned(), control.to_owned())).collect(), other: said.other.map(str::to_owned), updated }
}

#[tauri::command]
pub async fn control_hears(platform: String, preset: String, executable: String) -> Hears {
    tauri::async_runtime::spawn_blocking(move || look(&platform, &preset, Path::new(&executable))).await.unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_press_goes_through_the_same_mapping_a_game_gets() {
        let mut profile = super::super::model::Profile::default_for("steam2026");
        profile.bindings.insert("l4".into(), "pad:b".into());
        let mut state = engine::State::default();
        let press = |buttons: u64, state: &mut engine::State| named(&engine::map(&profile, &engine::Input { buttons, ..Default::default() }, state, Instant::now()).0);
        assert_eq!(press(1, &mut state), ["a"]);
        assert_eq!(press(1 << 17, &mut state), ["b"], "L4 sends what his layout says");
        assert!(press(0, &mut state).is_empty());
    }

    #[test]
    fn an_emulator_core_cannot_read_says_so_and_nothing_is_guessed() {
        let found = look("nes", "retroarch", Path::new("/nowhere/retroarch.exe"));
        assert_eq!(found, Hears::default());
    }
}
