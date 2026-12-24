# 3.3.0 notes: screen, mouse mode, settings (T25Screen, T25MouseMode)

## UPSTREAM.md: lines in Aster's files

- `display_modes.rs`: `destination()` asks `screen_choice::tried()` first; `output_screen` keeps a screen Windows renumbered; `core_screens()`; `same_screen` is pub(crate).
- `notice_overlay.rs` `foreground_target`, `guide.rs` (`fit_panel`, `panel_layout`), `login_window.rs` `track`: placed by `eternal/screen_choice.rs`.
- `guide.rs`: hold Y (keyboard in his apps), mouse mode off after 1 s back in Core and on for chosen games, `mouse_mode::tick`, `let_game_go`. `guide_gesture.rs` `PadMouseOverride::leave`. `launcher.rs` `front_id`.
- `app_controller.rs` `y_tap`: Y is Esc on release in apps and pages. `external_keyboard.rs` `held_scope`. `app_hints.rs` `keyboard_held`; `components/AppHints.tsx` shows it.
- `native_cursor.rs` `upload_layer`: the ring is drawn with it; in mouse mode the pointer never hides.
- `panel_hold.rs`, `setup_pad.rs` `hold_game`: `aster_guards::pauses_under_panel` / `pause_game_under_panel` (a setting now, not a constant); nothing but Flycast is stopped on Windows 10, where only Core could undo it. `lib.rs` RunEvent::Exit: `guide::let_game_go`.
- `controller_drivers.rs`: `run_elevated` split from `elevate`; `root_devices`, `inf_digests`, `digest` for `eternal/driver_removal.rs`. `main.rs`, `lib.rs`: `--core-remove-driver`.
- `Setup.cs` `Drivers`: `Service`, `TakenOut`, `Wanted` (an update never brings back a removed driver). `PadDrivers.WithSetup` stays false.
- `store.ts` `aster-pad-control-toggle`: `coreMousePill` first. `notifications.ts` `padControl.core`; `components/NoticeToast.tsx` draws `MousePill`.
- `views/Settings.tsx`: `useCoreScreens`, `<CoreScreens>`, `searchedPages` for the search, results shown as found, `coreCategoryRoute(category, rowId)`, no Home combination with R3 in it, version as `t("Aster")`.
- `components/Glyph.tsx` `PadControlShortcutGlyph`: R3. Locale texts of `home-combo` and `home-shortcut` say R3 in all languages (`desktop-controls.ts`, `translations/*.json`, `SettingsContext.tsx`).
- `components/AsterUpdates.tsx`, `components/NotificationSettings.tsx`: the name through `t()`.
- Check at each merge: a new window placed with `primary_monitor`/`current_monitor`/`MonitorFrom*` (use `screen_choice::monitor_for`); a new caller of `set_display_hdr` (it goes back after 10 s unless `finish_display_mode` is called); a new Settings category or row in `devices`/`gaming` (Core hides those pages); the pinned INF hashes, when Aster changes a driver's version (the old package can then not be removed by Core); new button text with "R1" or "Home + Start".

## FOR-ASTER.md

- `set_display_hdr` starts the 10 s preview; a caller that never calls `finish_display_mode` loses the change. Worth a word in its doc comment.

## LAYOUT.md

- `src-tauri/src/eternal/screen_choice.rs`: the picked screen for every Core window, the 15 s trial (in Rust, so a dead page still goes back), a screen that goes and returns.
- `src/eternal/screens/`: the picture, the question, the rows of Settings › Video. `chosen.ts` is what HDR reads.
- `src-tauri/src/eternal/mouse_mode.rs`: the ring, when the mode ends, "Mouse mode when it opens", hold Y.
- `src/eternal/mouse/`: the pill (`pill.ts` when, `MousePill.tsx` how) and the per-game row (`opens.tsx`, in Game settings › Controls).
- `src/eternal/controls/shortcutRows.ts` `mouseRows`: the mode's button map, for the Home + L3 list and Settings › Controllers › Shortcuts.
- `src-tauri/src/eternal/driver_removal.rs`, `src/eternal/devices/drivers.tsx`, `driverRules.ts`: Settings › Controllers › Controller drivers.
- `src/eternal/settingsSearch.ts`, `settingsSearchRules.ts`: Settings' search goes through Core's pages.
- `src/eternal/accounts/xboxAgain.ts`: Settings › Accounts, the quiet row for the new Xbox sign-in.
- Commands: `core_screens`, `core_screen_try`, `core_screen_keep`, `core_screen_done`, `core_drivers`, `core_driver_remove`. Event: `core-screens`.
- Settings: `outputDisplay` and `outputMainInGaming` (Aster's); `eternal.mouseOnOpen` (game ids), `eternal.pauseUnderPanel` (off).
- Registry: `HKLM\SOFTWARE\Eternal\Core` `WithoutHidHide`, `WithoutViGEmBus` (taken out by him; Core's setup clears them), beside `ControllerAccess`.
