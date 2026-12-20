//! Core 1.4.0: "Skip launchers when possible" (Vonn's 1.3.0 tour, In game).
//!
//! Some games open a launcher that is only a menu (a Play button, news, a settings screen) before the game
//! itself. Where the launcher has its own switch to skip it, Core adds that switch to the game's launch, as a
//! launch option the player could type: on for every game by default (Settings › Library), with a switch per game
//! (Options › Game settings). Only games in this table are touched, and launchers that act as copy protection
//! (EA app, Ubisoft Connect, Rockstar, anti-cheat starters) are never in it: Core keeps hiding those behind the
//! launch animation instead. The switch is only added when the player's own launch options don't have it already.

use std::ffi::OsString;
use crate::model::Game;

/// Steam app id → the launcher's own skip switch.
const MENU_LAUNCHERS: [(u32, &str, &str); 3] = [
    // CD PROJEKT RED's REDprelauncher.
    (1_091_500, "--launcher-skip", "Cyberpunk 2077"),
    (292_030, "--launcher-skip", "The Witcher 3: Wild Hunt"),
    // Larian's launcher.
    (1_086_940, "--skip-launcher", "Baldur's Gate 3"),
];

/// Launchers Core never skips, whatever a table says: they're how the game proves it's yours.
const PROTECTED_SOURCES: [&str; 4] = ["ea", "ubisoft", "rockstar", "battlenet"];

fn steam_appid(game: &Game) -> Option<u32> {
    if game.source != "steam" || PROTECTED_SOURCES.contains(&game.source.as_str()) { return None; }
    game.source_id.parse().ok()
}

/// The skip switch Core knows for this game, if any.
pub fn known(game: &Game) -> Option<&'static str> {
    let appid = steam_appid(game)?;
    MENU_LAUNCHERS.iter().find(|(id, ..)| *id == appid).map(|(_, flag, _)| *flag)
}

fn on(settings: &crate::store::Settings, id: &str) -> bool {
    let eternal = settings.aster.as_ref().and_then(|aster| aster.get("eternal"));
    let all = eternal.and_then(|core| core.get("skipLaunchers")).and_then(serde_json::Value::as_bool).unwrap_or(true);
    let this = eternal.and_then(|core| core.get("gameSettings")?.get(id)?.get("skipLauncher")).and_then(serde_json::Value::as_bool).unwrap_or(true);
    all && this
}

/// What to add to the game's launch (launch_arguments.rs): the skip switch when it's on and not typed already.
pub fn extra(settings: &crate::store::Settings, game: &Game, typed: &[OsString]) -> Vec<OsString> {
    let Some(flag) = known(game) else { return Vec::new() };
    if !on(settings, &game.id) || typed.iter().any(|arg| arg.to_string_lossy().eq_ignore_ascii_case(flag)) { return Vec::new(); }
    crate::log::info(&format!("[core] launch {}: skipping its launcher ({flag})", game.id));
    vec![OsString::from(flag)]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_table_holds_menus_only() {
        for (id, flag, _) in MENU_LAUNCHERS {
            assert!(id > 0 && flag.starts_with("--"));
        }
        // No copy-protection launcher's game: Red Dead Redemption 2 (Rockstar), Elden Ring (anti-cheat starter).
        assert!(!MENU_LAUNCHERS.iter().any(|(id, ..)| [1_174_180, 1_245_620].contains(id)));
    }
}
