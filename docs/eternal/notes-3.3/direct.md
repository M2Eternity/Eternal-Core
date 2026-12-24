# Core 3.3.0: direct downloads, the install sheet, two different saves

For UPSTREAM.md and LAYOUT.md. Boards: T25SteamSignIn, T25Install, T25CloudSave.

## Hotspots (UPSTREAM.md)

- `src-tauri/src/aurelia_steam.rs`: `linked`, `linked_now` ask `direct_downloads::steam_usual()`; new `linked_app`, `linked_app_now`
  (one game), `signed_in_here`, `sign_in_unread`, `sealed_file` (a sign-in Aurelia couldn't seal is revoked and deleted);
  `linked_for` asks `steam_any()`; `install` has no `space` any more, tells `direct_jobs` (begun, folder, reached, ended) and
  asks `direct_rules::after_trouble` what becomes of a run that stopped (`Ran`, `Outcome::Kept`); `steam_lists` is `pub(crate)`;
  `keep_web_session`, `renew_after_sign_out` for Core's own Steam pages (steam_web_read.rs, store_window.rs).
- `src-tauri/src/aurelia_library.rs`: `let_steam_read_new_installs` waits up to 24 h and says why (`direct_jobs::restart_waits`);
  `start_permit`/`start_permit_here` (Gate `starting`) for every start of a closed Steam that isn't a game's; `uninstall` leaves
  a folder two games share to Steam; a found update whose game runs ends its row.
- `src-tauri/src/steam_update_client.rs`: `owner_or_start` takes `start_permit`.
- `src-tauri/src/store_disk_space.rs`: `occupied` is `pub(crate)`, `Reservation::within`.
- `src-tauri/src/store_game_operations.rs`: `paused_by_line`: any end of a run the line stopped keeps the files.
- `src-tauri/vendor/aurelia-steam/src/steam_client/client.rs`, `ubisoft_direct/signin.rs`: the device's name is "Core".
- `src-tauri/src/steam_install.rs`: `own_session` is `linked_app(appid)`; a pause leaves the row; the hand-over goes to
  `eternal::steam_install::begin_in` with the library he picked.
- `src-tauri/src/steam_dlc.rs`: the account's DLC list only when direct is the usual way.
- `src-tauri/src/steam_licenses.rs`: `text_before`, `agreed_before` above `client`.
- `src-tauri/src/lib.rs`: `install_game` (Steam, `client` or not direct: Core's route), `cancel_install`, `resume_steam_transfer`
  (now with `app`) ask `direct_jobs` first; the Ubisoft gate is per game.
- `src-tauri/src/store.rs`: `ubisoft_session` has `skip_serializing`; `AppState::load` calls `ubisoft_session::load`.
- `src-tauri/src/ubisoft_direct/mod.rs`, `store_ubisoft.rs`, `store_game_operations.rs`: `ubisoft_for(id)`; `save`, `sign_out`, `lose`
  use `eternal::ubisoft_session`; the end of an install tells the trial; `chosen_roots` is `pub(crate)`.
- `src-tauri/src/cloud_saves.rs` (2), `cloud_saves_epic.rs` (3), `save_conflict.rs` (2): each kept copy calls `store_saves::note`.
  `save_conflict.rs` also has `steam_now`, `steam_place`, `keep_before`; `root_number` is `pub(crate)`.
- `src/store.ts`: `launchSelected` (Core's sheet for every Steam game), `storeAsksWhere`, `askStoreAccount`, `installWithAccount`
  (the Ubisoft warning), `startInstall` and `installProgress` (backup), `askCancel` (every Steam game through `coreSteamCancel`).
- `src/views/Details.tsx`: `StoreInstallDialog` only in Aster mode. `src/components/AccountFlow.tsx`: "downloads" opens Core's QR page.
  `src/components/ExternalStoreLink.tsx`: the Ubisoft warning. `src/components/SaveConflict.tsx`, `SteamDialogFrame.tsx`: `SaveChooser`.

If a merge moves Aster's gate functions, these must still hold: with both switches off nothing downloads directly; while a
store is trying, only the picked game does; no sign-in is written outside Windows' Credential Manager in the clear.

## Files (LAYOUT.md)

- `src-tauri/src/eternal/direct_rules.rs`: the rules alone (trial steps, restart of Core, the kept sign-in's parts), with tests.
- `direct_downloads.rs`: the switches and the trial (`Data\core-direct.json`), the gates, the watcher, event `core-direct`.
- `direct_jobs.rs`: direct Steam downloads from the press to their end (`Data\core-direct-jobs.json`): pause, resume, cancel,
  clearing. An entry goes only when installed, taken by Steam's app, or cancelled (then its folder first, its row after).
- `ubisoft_session.rs`: the Ubisoft sign-in in Credential Manager (`Core/ubisoft-session`, `-a1`..`-b12`), moved once from user.json.
- `install_places.rs`: drives and room, Steam's licence text. `steam_size.rs`: also the download size and many sizes at once.
- `store_saves.rs`: save backups of Steam, Epic and GOG games (`Data\core-save-copies.json`), the last 5, bring back.
- `src/eternal/devices/`: `directRules.ts` (words and sums, tests), `directStores.ts` (state, settings rows, backup lines),
  `DirectPages.tsx` (QR page, Ubisoft warning, one game first), `InstallSheet.tsx`, `direct.css`.
- `src/eternal/saves/`: `storeSaveRules.ts` (tests), `StoreSaves.tsx` (the choice; Options › Saves), `store-saves.css`.

## Needs his PC

Both sign-ins; a direct Steam and Ubisoft install; Pause, a Core restart, Resume, Cancel; the fallback to Steam and Connect; the
drive on Steam's own route; the licence; Steam's quiet restart after a direct install; a real save conflict and Bring back.
