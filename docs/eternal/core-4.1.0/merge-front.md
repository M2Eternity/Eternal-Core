# Core 4.1.0: Aster 1.4.0 in the front end

Merged from refs/upstream-tags/1.4.0 (base 1.3.6): everything under `src/`, `package.json`, `package-lock.json`. Aster's
libraries come in (vite 8.3.7); Core's version numbers stay. Rust: merge-rust.md.

## Switches (src/eternal/asterGuards.ts)

| Switch | What it keeps off | Asked by |
|---|---|---|
| `ASTER_ASSISTANT` (false) | Hey Aster: its layer, mascot over games, Settings page, setup step, and Dictate on the keyboard. No Core page imports `src/assistant`, so the bundle has none of it (checked in a build). | App, NoticeOverlay, Keyboard, Setup, SetupGuide, Settings (left out); assistant/session.ts `order` (refuses) |
| `ASTER_HOME_CHORDS` (false) | The Home + A and Home + B rows of Aster's shortcut list. | PadShortcuts.tsx |
| `HIBERNATE_IN_SLEEPS_PLACE` (false) | Hibernate taking Sleep's place. Both show, Sleep first, on a PC that can. | ShellPowerConfirmation, shellPower |
| `ASTER_COMPRESSION` (false) | The compression row, page and job watcher (4.4.0). | GameQuickMenu, App |
| `ASTER_LAUNCHERS_OFF` | Hydra, Kryoto, Ascendara. RecompLauncher is in. | storeSwitchRules `storeHidden`, Settings |
| `DUALSENSE_CALL_AUDIO` (false) | Two rows: DualSense microphone and speaker in calls over Bluetooth. | Settings |
| `VOICE_DUCK_AT_FIRST` (false) | Lower sounds under a friend's voice starts off; its switch is in Settings, Audio. | Settings (Rust: `lowers_under_a_voice`) |
| `ASTER_STEAM_ECHO` (false) | Aster's page filter for Steam's desktop keys; steam_echo.rs does it. | input.ts |
| `STEAM_PAD_HAPTICS` (false) | The 2026 Steam Controller in the haptics row, until its waves go through Core's reader. | Settings |

`src/eternal/asterGuards14.test.mjs` holds these.

## What was joined

- Friends: Aster's one widget id `friends` replaces `discord` and `steamFriends`. Core's card and page show under it; Aster's
  show in Aster mode (`aster` prop of FriendsPreview and FriendsExtended). `widgetList.ts` is Aster's new file with Core's
  widgets and steps in it; Core's list version goes from 6 to 7 and older lists and orders are carried over.
- Properties: Aster's five sections (Game, Graphics, Controller, Launch, Files). Core's Lossless row is in Graphics, the new
  Epic row in Launch. L1/R1 change section in Core, L2/R2 in Aster mode. Restyling to Core's drawing is a later slice.
- New row: Keep Epic's overlay in this game (`eternal/game/epicOverlay.tsx`, `eternal.epicOverlayOn`, read by Rust).
- A game Core Control runs now keeps its DLSS and Skip the launcher rows; only the two pad rows leave.
- Emulated games' options: Aster's `emulatedMenu.ts` asks early; in Core's look it reads only the emulator's own settings,
  nothing from the web (3.3.0's rule).
- Hibernate: Control Center row (beside the sleep button, press twice), window dashboard, Settings. The Control Center's plays
  Core's sleep scene, tells Home Assistant and turns the LG TV off (`power.tsx` `hibernatePc`).
- Search: Core's page stays. Aster mode gets the store or console under the name (Cover.tsx).
- RecompLauncher's achievement count shows on the game page with Core's stat.
- Hold Back for Home stays out; its haptics lines went with it (`feelHold` stays for the launch screen).

## Hotspots for the next merge

Settings.tsx, GameQuickMenu.tsx (sections, `asterActions`), QuickMenu.tsx, Keyboard.tsx (Core's file plus the license line),
NoticeOverlay.tsx, Setup.tsx (assistant lines taken out), widgetList.ts (version number), ControlCenterWidgets.tsx (friends).

## Not seen on a screen

No browser was available here, so Properties, the power row and Aster mode's Friends card were checked by types, tests and a
build only. On his PC: hibernate and wake, the Epic switch, the carried over widget order.

## For Aster

- `discordVoicePeople.test.mjs`'s stand-in client has no GuildMemberStore, which Discord always has (Core needs it).
