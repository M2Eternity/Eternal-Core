//! Core 3.3.0: his switch per store for Aster 1.2's direct downloads, both OFF until he turns them on.
//!
//! - Steam (`eternal.directSteam`): Aster's own Steam session (aurelia_steam.rs, aurelia_library.rs, a QR sign-in) downloads,
//!   updates, checks and moves games without the Steam app. Off, Core's silent route through the Steam app stays in charge
//!   (eternal/steam_install.rs, steam_remote.rs), and it's the backup when the direct route declines a game.
//! - Ubisoft (`eternal.directUbisoft`): Aster's own Ubisoft installs (ubisoft_direct/). Off, or not signed in, Ubisoft
//!   Connect installs as before.
//!
//! Both live with Core's other settings (`settings.aster.eternal`), written by the page (src/eternal/settings.ts,
//! src/eternal/devices/directStores.ts), so there is one copy of each. The two flags here follow it: store.rs calls `note`
//! when the settings are read at start and each time they are saved. They're flags and not a look into the settings because
//! the gates are asked from places that already hold the settings' lock.
//!
//! The switch only says whether the direct route may be used; signing in is separate, so turning it off never signs him
//! out. It is asked in the few functions everything else goes through: `aurelia_steam::linked`, `linked_now` and `linked_for`
//! (which its cloud reads use), and `ubisoft_direct::signed_in`, so a new caller of those is covered by itself.

use std::sync::atomic::{AtomicBool, Ordering};

use crate::store::Settings;

static STEAM: AtomicBool = AtomicBool::new(false);
static UBISOFT: AtomicBool = AtomicBool::new(false);

/// Whether Steam games may download through Aster's own Steam session.
pub fn steam_on() -> bool { STEAM.load(Ordering::Acquire) }

/// Whether Ubisoft games may install through Aster's own Ubisoft session.
pub fn ubisoft_on() -> bool { UBISOFT.load(Ordering::Acquire) }

/// What the settings say, (Steam, Ubisoft): only a plain `true` turns one on.
fn switches(settings: &Settings) -> (bool, bool) {
    let eternal = settings.aster.as_ref().and_then(|aster| aster.get("eternal"));
    let on = |key: &str| eternal.and_then(|eternal| eternal.get(key)).and_then(serde_json::Value::as_bool).unwrap_or(false);
    (on("directSteam"), on("directUbisoft"))
}

/// store.rs, after the settings were read or saved.
pub fn note(settings: &Settings) {
    let (steam, ubisoft) = switches(settings);
    let changed = STEAM.swap(steam, Ordering::AcqRel) != steam;
    let changed = UBISOFT.swap(ubisoft, Ordering::AcqRel) != ubisoft || changed;
    if changed {
        let word = |on: bool| if on { "on" } else { "off" };
        crate::log::info(&format!("[core:direct] direct downloads: Steam {}, Ubisoft {}", word(steam), word(ubisoft)));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn settings(eternal: serde_json::Value) -> Settings {
        Settings { aster: Some(serde_json::json!({ "eternal": eternal })), ..Default::default() }
    }

    #[test]
    fn both_are_off_until_he_turns_them_on() {
        assert_eq!(switches(&Settings::default()), (false, false));
        assert_eq!(switches(&settings(serde_json::json!({}))), (false, false));
        assert_eq!(switches(&settings(serde_json::json!({ "directSteam": "true", "directUbisoft": 1 }))), (false, false));
    }

    #[test]
    fn each_store_has_its_own_switch() {
        assert_eq!(switches(&settings(serde_json::json!({ "directSteam": true }))), (true, false));
        assert_eq!(switches(&settings(serde_json::json!({ "directSteam": false, "directUbisoft": true }))), (false, true));
    }
}
