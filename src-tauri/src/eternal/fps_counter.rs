//! Core 4.1.0 (tour item 6): one frame counter at a time. While Core's own overlay is on for a game, Lossless Scaling's counter
//! is off in it, whichever way Lossless Scaling was started: Aster's own library (lossless_scaling.rs) or the program with
//! Core's profile (lossless_profile.rs). Both ask here; what's saved as his choice for Lossless Scaling never changes.

use serde_json::Value;

/// Pure: Lossless Scaling's counter for this start.
pub(crate) fn lossless_counter(wanted: bool, core_shows: bool) -> bool { wanted && !core_shows }

/// Pure: whether Core's overlay is on over `game`, from Aster's saved settings. The same reading as the page's
/// (src/eternal/perf/overlayRules.ts, overlayShown): the game's own choice, else the pin; never in Aster mode.
pub(crate) fn core_shows(aster: Option<&Value>, game: &str) -> bool {
    let Some(aster) = aster else { return false };
    if aster.pointer("/eternal/asterMode").and_then(Value::as_bool) == Some(true) { return false; }
    match aster.get("corePerfOverlay").and_then(|saved| saved.get("games")).and_then(|games| games.get(game)).and_then(Value::as_str) {
        Some(own) if !own.is_empty() => own != "off",
        _ => aster.get("corePerformancePinned").and_then(Value::as_bool) == Some(true),
    }
}

pub(crate) fn shows_over(app: &tauri::AppHandle, game: &str) -> bool {
    use tauri::Manager;
    let Some(state) = app.try_state::<crate::store::AppState>() else { return false };
    let Ok(user) = state.user.lock() else { return false };
    core_shows(user.settings.aster.as_ref(), game)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn never_two_counters() {
        assert!(!lossless_counter(true, true), "Core's is on: Lossless Scaling's is off");
        assert!(lossless_counter(true, false));
        assert!(!lossless_counter(false, false) && !lossless_counter(false, true));
    }

    #[test]
    fn the_overlay_is_read_as_the_page_reads_it() {
        let pinned = json!({"corePerformancePinned": true});
        assert!(core_shows(Some(&pinned), "steam:1"));
        let own = json!({"corePerformancePinned": true, "corePerfOverlay": {"games": {"steam:1": "off", "steam:2": "fps"}}});
        assert!(!core_shows(Some(&own), "steam:1"));
        assert!(core_shows(Some(&own), "steam:2") && core_shows(Some(&own), "steam:3"));
        assert!(!core_shows(Some(&json!({"corePerfOverlay": {"level": "full"}})), "steam:1"));
        assert!(!core_shows(Some(&json!({"corePerformancePinned": true, "eternal": {"asterMode": true}})), "steam:1"));
        assert!(!core_shows(None, "steam:1"));
    }
}
