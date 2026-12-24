# 3.3.0 notes: fixes after the review (controllers, Setup, notices, privacy)

## UPSTREAM.md: lines in Aster's files

- `motion.rs` is not asked in Core (`MOTION_WHATEVER_WINDOWS_SAYS`, asterGuards.ts and aster_guards.rs): `App.tsx`, `guide.rs`, `views/Home.tsx` (`MotionConfig`, `duration: 0`).
- `lib.rs` `launch_game`: `NOT_SIGNED_IN` goes on. `dualsense_support::watch` behind `ASKS_PCGAMINGWIKI_ABOUT_EVERY_GAME`.
- `launcher.rs`: Aster's automatic Xbox pad asks `control::automatic_pad_allowed`. `launch_arguments.rs`: the same for the row's default; no live pad beside a Core Control session.
- `guide.rs`: `app_window` (hold Select over an app or a page), `app_controller.reset()` before the call notice's `continue`, `mouse_opened.first`.
- `display_modes.rs` `game_hdr`: only in Aster mode. `components/GameQuickMenu.tsx`: no HDR row in Core, no Xbox pad row where Core Control has the game (`control/gameMode.ts`).
- `Setup.cs`: `PadTask` only with the Access page's switch; `UpdateFiles.InUse`; the terms and the Access note say so.
- `gog_move.rs`: the task's name comes from `setup_pad.rs`; without the task Windows asks (`run_asking`). `ubisoft_installs.rs`: `task_ready()`, never a question.
- `uninstall.rs` `steam(.., window)`: Steam's window only from his press (`steam_uninstall_window`).
- `window_log.rs` `STEAMS_OWN`; `diagnostics.rs` `personal_settings`, `diagnostics/stream.rs` `network_addresses`.
- `store.ts`, `components/SaveConflict.tsx`: saves notices carry the brand "saves"; `components/AsterIcon.tsx` has its icon.
- `views/Setup.tsx`: no "padShortcuts" step (`ASTER_SHORTCUTS_IN_SETUP`). `components/GamePadTypeField.tsx`: Settings > Controllers.
- Check at each merge: a new selector `?? []` in a zustand hook; a new caller of `gog_move::run_task`; a new log line with a window's title.
