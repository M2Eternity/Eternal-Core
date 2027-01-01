# Core 4.1.0: Aster 1.4.0 in the Rust side

Merged from refs/upstream-tags/1.4.0 (base 1.3.6): everything under `src-tauri/` and `setup/`, CONTRIBUTING.md, CREDITS.md.
Front end: merge-front.md. Sorting: ../aster-sorting/1.4.0.md. Checked with a Windows
build of the unit tests run under Wine: 3413 of 3459 pass; the other 46 need real windows, links, PowerShell or SQLite, so the
Windows check on GitHub has the last word on them.

## Switches (`src-tauri/src/eternal/aster_guards.rs`)

| Switch | What it keeps off | Asked by |
|---|---|---|
| `ASTER_VOICE_ASSISTANT` (false) | Hey Aster: microphone, downloads, overlay, alerts, commands | assistant/mod, files, front, mind; notice_overlay |
| `ASTER_HOME_SHORTCUTS` (false) | Home + A, Home + B. guide.rs has no such chord: the constant only says so | nobody |
| `ASTER_SHIFT_TAB` (false) | Shift + Tab opening the Control Center | guide.rs start_keyboard_shortcuts |
| `SLEEPS_AGAIN_BY_ITSELF` (false) | The PC going back to sleep when nobody came | system.rs rest_again |
| `CLOSES_STEAM_AFTER_A_GAME` (false) | Closing a Steam opened for a game | aurelia_library.rs put_steam_back |
| `reads_launcher(source)` | Hydra, Kryoto, Ascendara. RecompLauncher is read | library/launchers.rs, store_switch.rs |
| `emulator_raises_itself(id)` | Newest version for Dolphin, RetroArch, Mednafen, MAME: Core's pin stays (Dolphin 2609b) | emulator_portable.rs newest |
| `ASTER_STEAM_KEYS` (false) | Aster's filter for Steam's keys; steam_echo.rs does it | steam_keys.rs keep_out |
| `ASTER_STEAM_PAD_READER` (false) | Aster's own reader of the 2026 Steam Controller; SDL 3.4.16 reads it | steam_controller.rs, guide.rs, setup_pad.rs |
| `ASTER_STEAM_PAD_IN_EMULATORS` (false) | Aster's virtual pad for emulators; Core Control makes it | launcher.rs EmulatorPad |
| `DUALSENSE_BT_MIC_READY`, `DUALSENSE_BT_SPEAKER_READY` (false) | DualSense sound over Bluetooth: stock SDL reads it as buttons | pad_audio.rs |
| `GAME_COMPRESSION` (false) | Compression, until 4.4.0 | game_compression.rs |
| `lowers_under_a_voice` | Lower sounds under a voice, unless pref `voiceDuck` is true | voice_duck.rs |
| `puts_epic_overlay_aside(id)` | Nothing by itself: pref `eternal.epicOverlayOn` keeps the overlay for a game | epic_overlay.rs hide |
| `may_rest_for_sleep(pid)` | Resting a game Quick Resume holds | sleep_rest.rs rest_games |

Only on a press, so no switch: runtime components (game_tools.rs), OpenSense, Hibernate beside Sleep. Games hidden in Steam
follow pref `steamHiddenGames`, on at first.

## What was joined

- SDL3.dll, tauri.conf.json's identity and the installer's look are Core's. Aster's 126 MB of voices and its cues are out.
- Setup.cs: Aster's security parts (locked setup file, task files only administrators can change); Core still asks what to keep.
  The updater checks the setup again just before Windows' prompt, beside Core's rollback and stalled download rules.
- guide.rs: Core's one reader of Home stays; Aster's Xbox bridging for more than one pad comes in, without Core Control's own pads.
- launcher.rs: Aster's pad bridge leaves Core Control's games alone; a suspended game doesn't keep the screen on.
- display_modes, crash_watch, dualsense_xbox, dolphin_pads, pad_battery, launch_audio, notice_overlay, store: both sides kept.
- resume.rs: a game still at rest since sleep is let go before Quick Resume takes its picture.
- youtube_audio.rs: Aster's list of recent links, Core's quick start. youtube_music.rs and volume_watch.rs stay Core's.
- Xenia's patch list: what is on stays on, and with Core's switch off new patches arrive off.

## Smaller than planned

- Touch feedback and emulator motion for the 2026 Steam Controller are in the code but quiet: both need Aster's reader.
  Core Control would have to feed steam_haptics.rs and steam_motion.rs.
- OpenSense and the DualSense microphone for Jarvis: only the code, no use in Core yet.

## Needs his PC

- Sleep with a game open that Quick Resume doesn't hold, then wake: it goes on when a controller, screen and sound are back.
- Hibernate and wake. Two controllers in a game Core Control doesn't take.
- An Epic game: no notices over it, and the overlay is back afterwards.
- The installer and an update from 4.0.1. The backing window behind a full screen game.

## Hotspots for the next merge

guide.rs, launcher.rs, lib.rs, system.rs, emulator_portable.rs, dualsense_xbox.rs, display_modes.rs, store.rs, setup/Setup.cs.

## For Aster

Nothing found in the Rust side this time.
