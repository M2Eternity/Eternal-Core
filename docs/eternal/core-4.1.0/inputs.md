# Core 4.1.0, slice "inputs": what reaches a game or an emulator

## For the page (slice "control"): "What the game sees" (board M41Sees)
`control_shown_as({ game })` → `{ inHands, inGame, choices, choice, reason, gains }`, `control_shown_as_set({ game, choice })` → the same, or an error.
- `game`: `{ id, name, source, sourceId, emulationPlatform }` (as `controlGame` in control/api.ts sends it).
- `inHands`, `inGame`: `{ kind, label }` or null. `kind` is a pads kind ("dualsense", "steam2026"...); Core's own pad is `{ kind: "xbox", label: "Xbox controller" }`.
- `choices`: `["auto", "xbox"]`, or `[]` when there is nothing to choose (anti-cheat, drivers missing, a mode Core picked itself). `choice`: "auto" or "xbox".
- `reason`: a plain sentence or null. `gains`: any of "motion", "touchpad", "shape", "triggers" (what the real controller brings here).
- DualSense and Switch are never offered: `PAD_SHAPES_READY = false` in control/shown.rs, the one place to change after the driver trial.

## Built
1. **Emulators (review 3)**: `eternal/emu_players.rs`. Before an emulator's settings are written, Core Control takes the game's controllers, plugs the stand-in in and waits up to 4 s until Windows lists it (else a notice, and it starts anyway). Every emulator's setup then reads one list of players through `guide::connected_pads()`. By name: Dolphin, RPCS3, RetroArch (reserved seat, 1.18 and later). By id: Eden, xemu. By Xbox slot: Cemu, PCSX2, DuckStation. By place in SDL's own order: Flycast, Azahar, melonDS (its empty joystick map is written). The environment tells every SDL but Dolphin's to leave the DolphinBar's Wii slots and the real Steam Controller alone, for that launch only; that alone covers MAME, mGBA, Vita3K, shadPS4 and the rest.
   A map he made in an emulator stays: melonDS, PCSX2 and DuckStation compare with what Core last wrote (`%LOCALAPPDATA%\Core\Control\emulator-pads.json`).
   Wii games: Core stepped aside for them even with no Wii Remote on, so a Steam Controller had nothing there. Now only while a remote is on.
   PC games Steam didn't start get a stand-in for the Steam Controller too (HidHide never lists it, so they had nothing).
2. **Steam's copy (review 1)**: `steam_echo.rs` drops Steam's keys, clicks, pointer and wheel over a game while the Steam Controller is on the monitor or the game runs through Core Control. Steam games on Steam's layout are untouched. All of Core's own sent keys carry a mark and pass. Each move to the monitor logs "the game can still hear ...".
3. **X and the keyboard (review 2)**: the Desktop layout stays quiet while Core is the shell, the desktop open included; looked at at each start and return; Settings always offers the quiet restart.
4. **Start on the monitor (review 4)**: `screens/startGame.ts`. `launch()` opens a game's page by design; Start now starts it, and the controller comes back first. "Open on the second screen" had the same fault.
5. **Double presses (M41Double)**: `control/double.rs`, `src/eternal/control/double/`. Asked from store.ts before the start. Mid game: one line in Activities.
6. **A pinned controller**: Options › Controller, `eternal.controlPins`. P1's slot waits for it; off: Core asks.
7. **The real one (M41Sees)**: `control/shown.rs`. DualSense: Switch, Wii U, PS3, 3DS, Wii, Vita, PS4. GameCube and N64 pads: their own consoles. Xbox pads stay as they are everywhere; everything else goes through Core. Anti-cheat: Core Control does nothing.
8. **Sleep and hibernation**: the virtual pads let go before, and come back after (power notice in system.rs, and before Core's own calls). A sleep that never comes gives them back after 20 s.
9. **Steam Controller motion** for Cemu, Dolphin, Eden and Azahar: Aster's server, fed from Core's one reader (SDL).

## Smaller than asked
- **Touch feedback in menus (steam_haptics.rs)**: off. SDL 3.4.16 passes only 64-byte feature reports to this pad; the waves need a second handle. SDL's main branch is opening this.
- **PC games** always get Core's Xbox pad on automatic, a DualSense too: a game that knows the DualSense needs the shapes that wait for the trial.
- **"Use Core's"** keeps his choice; Steam's own switch goes off the next time Steam is closed (as before), not at once.
- **Mednafen and Snes9x on their own** start with keyboard only and Core writes no map there. Mesen uses Xbox slot 1 by itself. xbased's choice isn't public; it gets the environment.
- **Xenia, PPSSPP, Mesen** read Xbox slots: with a real Xbox pad on as well, it holds slot 1 and the stand-in is player 2.
- HidHide: the 2026 Steam Controller still isn't hidden. Steam already holds it open, so hiding it by its path would not take it from Steam, and a Steam game would then get two pads. Core now says so in the log instead of believing nothing is heard.

## Whole-build review, from Start to leaving the game
- Two games at once (Quick Resume): a game started beside a waiting one is set up for the controllers that really reach it (`shown::beside`), and a controller hidden for a game that ended is shown to the one still there (`rescope`). A pin belongs to its own game.
- A Steam game: Steam's keys and pointer for a Steam Controller are its controls, so `steam_echo` leaves them; a waiting emulator never adds a second pad there.
- After a sleep a real Xbox pad isn't taken for Core's own. HidHide gets 8 s to answer, the look before a game 3 s. B leaves the Windows parts card while an installer works.
- Dolphin: a map he made for the controller in his hands gets that controller (`gets_his_own`). Other emulators that name a pad by hand (Eden, xemu, RPCS3): set the game to "Game sees your controller".

## Only his PC can prove
One game per emulator with the DolphinBar in; the stand-in within 4 s; DualSense motion in a Switch game and the Steam Controller's; a PC game not from Steam with the Steam Controller; sleep in a game; DS4Windows closing; nothing typed in a game from the monitor.

## Aster's files touched
guide.rs (players list, wait, last pad, touch), launcher.rs (two calls), emulators.rs (Flycast, RetroArch, melonDS), pcsx2_video, duckstation_video (slot), azahar_video, emulator_motion (place), emulator_bios (melonDS's file), steam_motion (SDL reading), system.rs (sleep), store.ts (one line); visibility only for tests: xemu_video, rpcs3_pads, dolphin_pads, eden_setup.

## For Aster
- melonDS: every joystick button starts at -1 and nothing fills it, so no controller works in DS games played with it.
- PCSX2, DuckStation and Flycast are told "number 0": a DolphinBar's empty Wii slots are counted first by SDL.
