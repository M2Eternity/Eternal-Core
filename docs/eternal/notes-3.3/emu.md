# 3.3.0 notes: emulation (T25Cheats, T25Systems)

## UPSTREAM.md: lines in Aster's files

- `launch_curtain.rs` `emulator_exit_surface`: xemu.exe closes like xbased.exe.
- `emulator_bios.rs` `store_firmware_config`, `write_emulator_config`, `copy_new`; `bios_folder.rs` `place`; `emulator_game_settings.rs` `safe_target`; `emulator_native_settings.rs` (a chosen folder); `emulation_textures.rs` `pcsx2_root`, `subject_for`, `profile_texture_roots`; `cloud_saves_epic_folders.rs` `safe_target` (every Epic and GOG save write passes it): refused when the path is in OneDrive (`core_folders::is_onedrive`).
- `emulators.rs`: Aster's defaults at a launch only for Core's own copy (`aster_guards::DEFAULTS_FOR_EVERY_EMULATOR`); RPCS3's patches switched on and its list refreshed only with `eternal.emuPatches`; `mod core_xbox`.
- `widescreen_patches.rs` `refresh_in_background_after`, `emulator_portable.rs` (two `xenia_patches::provision` calls): only with `eternal.emuPatches`.
- `xenia_patches.rs`: `unpack` and `prepare` take `switch_on`; `provide_when_opened` gets the list with every patch off. Called from `game_enhancements.rs` `emulation_game_enhancements`.
- `cemu_graphics.rs`: `mod core_choices`; `emulation_textures.rs` re-exports it as `core_cemu`.
- `components/GameQuickMenu.tsx`: with Core's marks the menu asks the web for nothing, and its row opens Forge.
- `components/EmulationConsoleMark.tsx`: Core's drawn badge for sega-cd, fbneo, dos, scummvm.
- `xbased_game_improvements.rs` `apply_for_screen`, `apply_all_in_background`: xbased's patches only with `eternal.emuPatches` (`aster_guards::xbox_patches_by_themselves`).
- `emulator_portable.rs` `PLAYER_FOLDERS`: folders at the top of an emulator that are the player's when a version is swapped. A new package needs its save folder there (or in `player_data`).
- `rpcs3_trophies.rs` `save_disk`, `vita3k_trophies.rs` `save_storage`, `xenia_achievements.rs` `storage_settings` (now `pub(crate)`): read by `emu_save_folders.rs`.
- `cloud_saves.rs` `tell_onedrive`, `cloud_saves_epic.rs` `Failure::OneDrive`, `cloud_saves_epic_folders.rs` `held_by_onedrive`, one line in `store.ts`: one kept notice for a game whose saves OneDrive holds.
- `art_cleanup.rs` `clean` takes `web` as an Option: None leaves the web pictures out.
- Check at each merge: any new caller of `write_emulator_config`'s siblings (direct `fs::write` into an emulator), any new list Aster downloads by itself, a badge file for the four systems (then Core's drawing still wins in `variant="badge"`).

## LAYOUT.md

- `src/eternal/forge/cheatRules.ts`: tells cheats, patches and Cemu packs apart, the short list, hardcore rules. The page is `ForgePage.tsx` › Installed for a ROM.
- `src/eternal/emulation/systemMarks.tsx` + `system-marks.css`: the four systems' drawings (tab badge, tile badge, page banner). `consoleShort.ts` `tileName`, `consoleModel.ts` `systemKind`.
- `src/eternal/emulation/arcadeTwins.ts`, `arcade.tsx`: one tile for a game MAME and FinalBurn Neo both have; the pick is `eternal.arcadeWith`.
- `src/eternal/emulation/xboxMove.tsx`: X on the Xbox page, xemu to xbased and back.
- `src-tauri/src/eternal/xbox_move.rs` (inside emulators.rs as `core_xbox`): how xemu was set up, in `<emulators>\xbox-before-xbased.json`.
- `src-tauri/src/eternal/emu_own_saves.rs`: mGBA's and melonDS's saves beside the games (backup, move, sync).
- `src-tauri/src/eternal/emu_save_folders.rs`: where each emulator's own settings say its saves are (backup, move, sync), cards kept apart, and the choices Core's copy needs to read them. A copy that was used but whose saves aren't found is never switched.
- `src-tauri/src/eternal/xemu_files.rs`: xemu's boot ROM, BIOS, hard disk and EEPROM: readiness and the move.
- `src-tauri/src/eternal/cemu_choices.rs` (inside cemu_graphics.rs): a pack's `[Preset]` choices in Cemu's settings.xml.
- Commands: `emu_xbox_state`, `emu_xbox_back`, `emu_cemu_choices`, `emu_cemu_choose`, `emu_patches_now`.
- Settings: `cheatGames` and `cheatsAsked` (hardcore off while a cheat is on, `emu_launch::hardcore_wanted`), `emuPatches` (off), `arcadeWith`.
- RomM: `romm.rs` `console_for` ("win"/"pc" is never MS-DOS; neogeo*, fbneo, fba are FinalBurn Neo), `platform_ids` (all platforms of a console, for its BIOS).
- Saves: `places::kind_for` refuses Sega CD, FinalBurn Neo, MS-DOS, ScummVM; `backup::beside_folder` is where a copy's folders really are (RetroArch's settings, `portable` for Cemu, Vita3K, RPCS3).
