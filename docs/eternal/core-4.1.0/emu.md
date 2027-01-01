# Core 4.1.0, slice "emu": emulator windows, installs, counters

Tour items 5, 43, 42, 41, 15, 12, 6, 7, 29 and 30. Logs: `[core:emuwindow]`, `[core:twoscreens]`, `[core:romm]`, `[core:health]`, `[core:dock]`, `[core:overlay]`.

## Built
- **5 and 43, one owner per emulator window.** `eternal/emu_window_rules.rs` (every decision, pure) and `eternal/emu_windows.rs` (Win32). Xenia, Cemu, Azahar, melonDS, DuckStation, PCSX2, PPSSPP, Dolphin and RPCS3 have a full screen of their own, so Core's frame and fit code leaves their windows alone. For as long as the game runs Core looks for a title bar, a menu, a gap or the wrong screen, and asks with that emulator's own key, held 100 ms. 5 s of grace for the start option; pauses 2, 4, 10, 25, 60, 120, 240 s; at most 7 asks, given back only after 5 minutes in full screen. Nothing is pressed unless the emulator is in front.
- Cemu and Xenia get the key as a message to that one window (Cemu acts on the key coming up, so an F11 whose focus moved turned the TV window). Every second try is by keyboard.
- Two screens (`two_screen_games.rs`): the second window is known by its title as it opens, is placed, has to stay 400 ms on the monitor, gets its key, then is looked at; three tries, then a notice. melonDS turns both windows with one key, so it is pressed only while neither is full screen. Swap screens uses the same steps.
- Xenia: `--disable_doubleclick_fullscreen=true` when the program has that option.
- Any game whose frame Core put back keeps it (`gaming_mode.rs`), so those two checks can't alternate.
- **42** `eternal/romm_hash.rs`: the file, then the largest file inside a zip or 7z, then all files in turn (RomM does that for arcade sets). Unreadable kinds go by size. A real mismatch stops and the game's page says Install anyway.
- **41** One column in `newgames/FirstLaunch.tsx`; Aster's logo steps aside. Measured at 1280, 1920 and 3840 with a tall, wide, small and missing logo and a 96 letter name: nothing overlaps, all on screen.
- **15** PS4's wide mark drawn for Core (`extended/ps4.svg`), its tab picture shows; `eternal/ps4_names.rs` cleans names and tells updates and add-ons from games; `romm/versions.ts` puts them inside their game (Version lists "Update 1.09"). The page says PS4 games can't start yet and why.
- **12** Health and Jarvis: one line per gone emulator, "Xbox · xemu", with Set up or Pick where it is, and Remove it (second press).
- **6** `eternal/fps_counter.rs`, one rule for both ways of starting Lossless Scaling. **7** the overlay stays through pauses in the frame reading.
- **29** Steam's tools count as apps in `launcher.rs`; their hours leave the totals. **30** a run that isn't steady, or shows what can't be, is thrown away and run once more; a kept result that can't be is dropped.

## Aster's files touched
- `gaming_mode.rs`, `gaming_mode/session/emulator_screen.rs`: ask `emu_windows::owns` first; a game's frame that was put back stays.
- `emulators.rs`: hand the launch to `emu_windows`. `launcher.rs`: Steam tools are apps (4 lines).
- `lossless_scaling.rs`: its counter follows Core's. `components/EmulationConsoleMark.tsx`: PS4's mark. `assistant/actions.ts`: total hours without tools.

## Only his PC can prove
- Each emulator going back to full screen after Escape; Cemu and Xenia taking the posted key; Azahar's second window staying on the monitor.
- His DS zips against his RomM; the PS4 names on his server (not seen, so made from the usual patterns).

## Smaller than asked
- RetroArch, MAME, Eden, Vita3K, xemu, xbased and the other emulators keep Core's old fit (MAME and Eden rely on it). They are looked at too, but a bar there is only logged.
- melonDS on one screen has no full-screen key bound, so Core only looks and logs. If one of its two windows is full screen and the other isn't, nothing is pressed.
- 7: with Core itself in front the overlay goes on the second look (about a second), not after three, so it never sits on a Core page.
- 6: a Lossless Scaling profile he made himself is never changed, so its counter can still show beside Core's.
- 29: lines already in the dated log stay in its files.

## For Aster
- `check_bands` puts a game's frame back, and `fit_frame` takes it off again when its attempts rest (4 s): a window with a menu loops for the whole game.
- `emulators.rs`: an emulator with its own full screen that loses it is stretched without its frame, so its menu stays.
