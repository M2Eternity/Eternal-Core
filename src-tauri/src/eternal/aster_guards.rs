//! Aster features Core keeps in the tree but switched off, one named switch each, with why (docs/eternal/UPSTREAM.md).

/// Aster 1.2 stops the game itself while the Control Center is over it (panel_hold.rs, and setup_pad.rs for a game running
/// as administrator). Off in Core: it clashes with Quick Resume, which also suspends games and reads which one is at rest.
/// Only Flycast rests under the panel, as in 1.0: it reads the pad from behind and can't be told not to.
/// No setting for it yet (Aster has none): one line in Settings and this switch read from it.
pub const PAUSE_GAME_UNDER_PANEL: bool = false;

/// Whether the game with this program may be stopped while the panel is over it.
pub fn pauses_under_panel(executable: Option<&str>) -> bool {
    PAUSE_GAME_UNDER_PANEL || executable.and_then(|path| path.rsplit(['\\', '/']).next())
        .is_some_and(|name| name.eq_ignore_ascii_case("flycast.exe"))
}

#[cfg(test)]
mod panel_tests {
    #[test]
    fn only_flycast_rests_under_the_control_center() {
        assert!(super::pauses_under_panel(Some(r"C:\Emulators\Flycast\flycast.exe")));
        assert!(!super::pauses_under_panel(Some(r"D:\Games\Hades II\Hades2.exe")));
        assert!(!super::pauses_under_panel(None));
    }
}

/// Aster looks for missing BIOS files, keys and ScummVM's data on public pages (retrobios.rs, retrobios/, asked by
/// bios_folder.rs `sweep`). Off in Core for good: BIOS files come only from his own RomM (romm_bios.rs) or a file he puts in
/// the BIOS folder. The sweep itself stays on: it hands those local files to each emulator.
pub const WEB_BIOS_DOWNLOAD: bool = false;

/// Aster 1.1 moves every original Xbox setup from xemu to xbased at start, without asking (xbased_setup.rs
/// `migrate_in_background`). Off in Core: new setups get xbased, an xemu one keeps playing until he asks for the move
/// (`xbased_setup::move_when_asked`).
pub const XBOX_MOVES_BY_ITSELF: bool = false;

/// Aster 1.2 asks for a song's audio with the listener's own YouTube account (youtube_account.rs), reading the sign-in's
/// cookies for its TV route. Off in Core: YouTube Music's own player in Core's signed-in page plays the songs, the backup
/// uses no account, and the sign-in never leaves that page (src/eternal/music/noCookies.test.mjs). Its ways without an
/// account stay on (youtube_audio.rs `quick`).
pub const YOUTUBE_ACCOUNT_AUDIO: bool = false;

/// Aster installs a Steam game through Steam's own wizard or Steam's own window when its direct route doesn't take it
/// (steam_install.rs `start`). Off in Core: Core's silent route does it (eternal/steam_install.rs), so Steam never comes
/// forward for a download.
pub fn core_takes_steam_installs() -> bool { true }

/// Aster 1.2 refuses to install a Ubisoft game until the Ubisoft account is signed in to Aster (lib.rs `install_game`). Off
/// in Core: not signed in, or with his Ubisoft switch off, Ubisoft Connect installs it as before.
pub const UBISOFT_NEEDS_SIGN_IN: bool = false;

/// Aster 1.2's artwork cleanup (art_cleanup.rs, a few times a day) also deletes the web pictures its own library doesn't
/// name. Off in Core: Core's pages show pictures only the page knows (box art, the Club, the store lists), so to that
/// cleanup they all look unused. It still takes old covers and scaled copies, which are made again when needed.
pub const ART_CLEANUP_TAKES_WEB_PICTURES: bool = false;

/// Aster 1.2 replaces patches.zip in every PCSX2 it finds, at each start (widescreen_patches.rs). In Core only in the copy
/// Core installed itself: EmuDeck's and any other PCSX2 is left as it is.
pub const PATCHES_FOR_EVERY_PCSX2: bool = false;

/// Aster 1.2 writes its own defaults into the settings of every portable emulator it launches (emulator_native_settings.rs
/// `apply_aster_defaults`). In Core a launch does that only to the copy Core installed: EmuDeck's and any other are changed
/// only when he presses for it on the emulator's settings page.
pub const DEFAULTS_FOR_EVERY_EMULATOR: bool = false;

/// The owner's rule (22 and 24 Dec): Steam is never closed or restarted while a game runs or is suspended in Quick Resume,
/// or for two minutes after one closed, nor while Aster's own library work has it. Why it must stay now, or None. Asked by
/// everything that closes Steam: eternal/steam_tools.rs `close`, and aurelia_library.rs's own check (`busy_reason`) counts
/// the same games. Without Core's app (Setup's uninstall) there is no game to protect.
pub fn steam_must_stay() -> Option<&'static str> {
    #[cfg(windows)]
    { crate::aurelia_library::steam_must_stay(crate::eternal::resume::app()?) }
    #[cfg(not(windows))]
    { None }
}

/// Aster 1.2 sends the play time of Epic and GOG games it installed itself to his account at that store
/// (playtime_sync.rs, a queue started with the app). Off in Core until he asks for it: it wasn't in Aster's notes, so it
/// wasn't in the sorting he approved, and it writes to his accounts.
pub const PLAYTIME_GOES_TO_STORES: bool = false;
