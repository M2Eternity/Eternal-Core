// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! Epic's overlay stays out of the games Aster starts. Andrea, 30 Dec: its achievements, «you are online» and «press
//! Shift+F3» came over the game, and Epic has no way to turn them off. A game finds the overlay through a value of
//! Windows' registry (OverlayPath) and, with Vulkan, through a layer of the same account: they are put aside when the game
//! starts, and are back when it ends, for Epic's launcher and the games started elsewhere. Friends, invites and purchases
//! that are part of the overlay go with it. No file of Epic's is touched.
use std::collections::BTreeSet;
use std::path::Path;
use std::sync::Mutex;
use winreg::{enums::{HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE}, types::ToRegValue, RegKey};

const EOS: &str = r"Software\Epic Games\EOS";
const PATH: &str = "OverlayPath";
const LAYERS: &str = r"Software\Khronos\Vulkan\ImplicitLayers";
/// What was put aside, until it is back.
const SAVED: &str = "epic-overlay.json";
/// The games it is put aside for, from before they start: it is back when the last one is over. Held while the registry
/// changes, so one game's start and another's end never cross.
static AWAY: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

#[derive(Default, Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
struct Saved { path: Option<String>, #[serde(default)] layers: Vec<(String, u32)> }

impl Saved {
    /// Put aside twice without coming back in between: what is there now is newer.
    fn with(mut self, now: Saved) -> Saved {
        if now.path.is_some() { self.path = now.path; }
        for (name, value) in now.layers {
            self.layers.retain(|(kept, _)| !kept.eq_ignore_ascii_case(&name));
            self.layers.push((name, value));
        }
        self
    }
}

fn is_layer(name: &str) -> bool {
    name.rsplit(['\\', '/']).next().is_some_and(|file| file.to_ascii_lowercase().starts_with("eosoverlayvklayer"))
}

fn key(path: &str) -> Option<RegKey> { RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(path, KEY_READ | KEY_SET_VALUE).ok() }

fn read() -> Saved {
    Saved {
        path: key(EOS).and_then(|key| key.get_value::<String, _>(PATH).ok()).filter(|path| !path.is_empty()),
        layers: key(LAYERS).map(|key| key.enum_values().flatten().map(|(name, _)| name).filter(|name| is_layer(name))
            .filter_map(|name| key.get_value::<u32, _>(&name).ok().map(|value| (name, value))).collect()).unwrap_or_default(),
    }
}

/// What was put aside before. A copy that is there and cannot be read is an error: it is never written over.
fn kept(data: &Path) -> std::io::Result<Option<Saved>> {
    match std::fs::read(data.join(SAVED)) {
        Ok(bytes) => Ok(Some(serde_json::from_slice(&bytes)?)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

/// Writes a value back and waits for it to be on the disk: only then may its copy go.
fn put(path: &str, name: &str, value: &impl ToRegValue) -> bool {
    RegKey::predef(HKEY_CURRENT_USER).create_subkey(path).is_ok_and(|(key, _)| key.set_value(name, value).is_ok()
        && unsafe { windows_sys::Win32::System::Registry::RegFlushKey(key.raw_handle()) } == 0)
}

/// Before a game of Epic's starts.
pub(crate) fn hide(data: &Path, id: &str) {
    if !crate::eternal::aster_guards::puts_epic_overlay_aside(id) { return; } // Core 4.1.0: his switch for this game
    let mut away = AWAY.lock().unwrap_or_else(|error| error.into_inner());
    away.insert(id.to_owned());
    aside(data);
}

/// When its process is there: Epic's launcher, which may have opened for it, can have written the overlay again.
pub(crate) fn hide_again(data: &Path, id: &str) {
    let away = AWAY.lock().unwrap_or_else(|error| error.into_inner());
    if away.contains(id) { aside(data); }
}

/// When a game has ended or never came.
pub(crate) fn show(data: &Path, id: &str) {
    let mut away = AWAY.lock().unwrap_or_else(|error| error.into_inner());
    away.remove(id);
    if away.is_empty() { put_back(data); }
}

/// At Aster's start and when Aster is uninstalled: whatever is still aside.
pub(crate) fn restore(data: &Path) {
    let mut away = AWAY.lock().unwrap_or_else(|error| error.into_inner());
    away.clear();
    put_back(data);
}

/// What cannot be written down first is left as it is.
fn aside(data: &Path) {
    let now = read();
    if now == Saved::default() { return; }
    let saved = match kept(data) {
        Ok(saved) => saved.unwrap_or_default().with(now.clone()),
        Err(error) => return crate::log::warn(&format!("epic overlay: its copy could not be read, left on ({error})")),
    };
    let written = serde_json::to_vec(&saved).is_ok_and(|bytes| crate::store::write_whole(&data.join(SAVED), &bytes).is_ok());
    if !written { return crate::log::warn("epic overlay: could not be written down, left on"); }
    let gone = now.path.is_none() || key(EOS).is_some_and(|key| key.delete_value(PATH).is_ok());
    if let Some(key) = key(LAYERS) { for (name, _) in &now.layers { let _ = key.delete_value(name); } }
    crate::log::info(&format!("epic overlay: off for this game={gone} vulkan={}", now.layers.len()));
}

/// What Epic has written in the meantime stays.
fn put_back(data: &Path) {
    let saved = match kept(data) {
        Ok(Some(saved)) => saved,
        Ok(None) => return,
        Err(error) => return crate::log::warn(&format!("epic overlay: its copy could not be read, not back yet ({error})")),
    };
    let now = read();
    let mut back = true;
    if let Some(path) = saved.path.as_ref().filter(|_| now.path.is_none()) {
        back = put(EOS, PATH, path);
    }
    for (name, value) in saved.layers.iter().filter(|(name, _)| !now.layers.iter().any(|(there, _)| there.eq_ignore_ascii_case(name))) {
        back &= put(LAYERS, name, value);
    }
    if back { let _ = std::fs::remove_file(data.join(SAVED)); }
    crate::log::info(&format!("epic overlay: back={back}"));
}

#[test]
fn only_epics_overlay_is_put_aside_and_the_newest_comes_back() {
    assert!(is_layer(r"C:\Epic\Overlay\EOSOverlayVkLayer-Win64.json"));
    assert!(is_layer("C:/Epic/Overlay/eosoverlayvklayer-win32.json"));
    assert!(!is_layer(r"C:\EOSOverlayVkLayer\SteamOverlayVulkanLayer64.json"));
    let old = Saved { path: Some("a".into()), layers: vec![("X".into(), 0)] };
    let new = Saved { path: Some("b".into()), layers: vec![("x".into(), 1), ("y".into(), 0)] };
    assert_eq!(old.clone().with(new), Saved { path: Some("b".into()), layers: vec![("x".into(), 1), ("y".into(), 0)] });
    assert_eq!(old.clone().with(Saved::default()), old);
}
