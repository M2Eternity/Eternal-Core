# 3.3.0, games (build/3.3-games): for UPSTREAM.md and LAYOUT.md

## UPSTREAM.md

Added in 3.3.0 (download queue, game settings, DLC: build/3.3-games), each marked `Core 3.3.0`:

- `src-tauri/src/store_game_operations.rs`: `StoreTicket` holds only the game's id and waits in Core's one line
  (`eternal/download_queue.rs`); Aster's `QUEUES` and `CHANGED` per store are gone. `start()` resumes a paused one and loops
  while a stop was only a pause; `stop_for_now(id)`; `cancel()` clears a pause first. `run_prerequisites` takes `app`, waits
  while any game runs or is suspended, and reports to the page (`download_queue::extras`).
- `src-tauri/src/steam_install.rs`: the direct route waits in the line and can pause; a cancel removes its partial files
  (`aurelia_library::drop_partial`); `cancel_direct(id)`.
- `src-tauri/src/aurelia_library.rs`: its jobs join the line and keep its order (`line_moved`, `whose_turn`, `cancel_job`,
  `Pass::Stopped`); `staged()` for the page; `drop_partial`; `game_running` counts Quick Resume.
- `src-tauri/src/lib.rs`: `eternal::resume::in_use` in place of the running list in the Steam, Xbox and store updates, the
  Ubisoft check, move and uninstall; no move while the game is in the line; Steam updates go through
  `download_queue::steam_update` and `steam_updates`.
- `src-tauri/src/game_language.rs`, `epic_dlc.rs`, `xbox_dlc.rs`, `store_managed_updates.rs`, `external_installs.rs`: the
  same `in_use` line.
- `src-tauri/src/steam_update_client.rs`: `read_install_licence` (Aster's licence reader for Core's hidden install wizard).
- `src/store.ts`: `askCancel` always uses `coreSteamCancel` for a Steam game.
- `src/views/Details.tsx`: the DLC button opens Core's page (`openCoreGamePage("dlc", game, "page")`). Aster's DLC picker below
  it is never opened; `dlcRules.test.mjs` fails if a merge brings it back.

If a merge brings a per-store queue back, two stores download at once again: every new route needs `join`, `wait` and `leave`.

## LAYOUT.md

**Download queue** (board T25Queue; `src-tauri/src/eternal/download_queue.rs`, `src/eternal/downloads/queue.ts`,
`queueRules.ts`; log `[core:queue]`):
- One line for every store, one download at a time. Activities shows Now, Next (numbered), Paused, then Updates ready. A
  Steam row says "Core is downloading it" (direct) or "Steam is downloading it".
- X: Pause, Resume, Download now, Move up, Move down, Take out of the queue or Cancel, only what the route can do. Hold A
  picks a row up, the D-pad moves it, A drops it.
- Pause works on new Epic, GOG, Amazon, Ubisoft and direct Steam games. Updates and file checks have only Cancel: they would
  start over. The line isn't kept over a restart of Core.
- Not in the line, since their own program downloads: Xbox, the EA app, Battle.net, Ubisoft Connect, updates Steam starts.
- Steam keeps its turn while it works: 5 minutes without a byte, 20 while installing, or its own pause let the next one go.
- "Waiting for {game} to close": a finished Steam change waits for Steam to be free. A store's own setup programs (Visual
  C++, DirectX) wait the same way, since Windows may ask for an administrator.
- A Steam licence shows in Core's reader during a silent install; phase "licence". Declined: the install ends and says so.

**Game settings** (board T25GameSettings; `game/fileRows.tsx`, `fileRowRules.ts`): Files (Where it's installed, Check the
files, Language, PCGamingWiki) and In your Library (Sort as, Tag); How it starts and Its program sit under Launch. A row a
store can't do stays and says why.

**DLC** (board T25Dlc; `game/DlcPage.tsx`, `dlcRules.ts`): one page for Steam, GOG, Epic and Xbox, from Options and from the
game page's DLC button (B returns to where it was opened).
- Steam: switches and Buy as before. With direct downloads on, turning on a missing one downloads it in Core, and the list
  works without Steam's window.
- GOG, Epic, Xbox: Install on an owned one, a green check on an installed one, no switch (none can be taken off alone). GOG
  brings every missing owned one at once. One not owned opens its store page; there are no prices or sizes.
