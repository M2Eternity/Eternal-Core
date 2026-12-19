# Fixes that would help Aster

Vonn's rule (19 Dec 2026): any bug fix we make that would also help upstream Aster is set aside so
we can tell Aster's developers. Nothing is sent, filed or opened upstream until Vonn says yes.

How to keep this list:

- Add an entry when a fix isn't Core-specific (a bug in Aster's own behaviour, not a Core design
  choice or feature).
- Keep each such fix as its own clean change where possible, and save it as a patch against the
  Aster release we're based on in `docs/eternal/for-aster/NNNN-short-name.patch`, with any
  "Core:" comments and Core-only parts noted so it can be cleaned up before it's offered.
- Each entry: what's wrong, how to reproduce, our fix, the commit, the patch, and its state
  (`kept` → `offered` once Vonn approves and it's sent → `merged`/`declined`).

## 1. Discord: role-only channels disappear from servers (kept)

- **What's wrong:** in a server where most channels are opened to a role (not to @everyone), the
  channel list shows every channel for a moment, then shrinks to the few @everyone can see.
  Seen by Vonn in one of his servers on Aster 1.0.0 (only `#dont-talk-here` stayed).
- **Why:** `guildChannels` (src-tauri/src/discord_api.js) trusts the web client's permission store
  whenever it answers. While the client has no member record for you in that server, the store
  answers as @everyone, so role channels read as hidden. The fallback computation also read only
  `permission_overwrites` (REST shape), while the client's channel records carry
  `permissionOverwrites` (an object keyed by id), so overrides were ignored on that path.
  Channels you can view inside a category you can't view were also dropped with the category.
  A smaller cache cap (150 channels per server, src/discord.ts) cut large servers short.
- **Reproduce:** sign in to Discord in Aster, open a large server where your access comes from a
  role (not @everyone), and watch the channel list right after it loads.
- **Fix:** use the computed route when our own roles aren't known yet (fetching them); read both
  override field names; draw a category when a visible channel sits under it; keep the computed
  rules a minute per server so the 4-second refresh doesn't call Discord each time; raise the
  cache cap to 500.
- **Commit:** b011782 (mixed with Core 1.1.0 work). **Patch:** `for-aster/0001-discord-missing-channels.patch`.
  Before offering: drop the `route`/`rolesKnown` fields in the `channels` reply (Core's own
  diagnostic log uses them) and rename `window.__corePermissionRules`.
- **Not in the patch:** Core's guard that keeps the saved list when a live read comes back much
  shorter (src/eternal/discordGuard.ts). Aster could do the same in DiscordTab.tsx.
- **Confirmed on hardware:** not yet. Core logs a `[core] discord channels` line per server to
  confirm which route was used.

## 2. Steam software counts as a game and blocks updates (kept)

- **What's wrong:** Steam installs software such as Lossless Scaling and Wallpaper Engine like games,
  so Aster lists them as games and, while one runs, treats it as a game in progress. Updating from
  Settings then stops at "Close the game first, then update", and Aster's other game-time behaviour
  kicks in, even though no game is open. Vonn hit this updating Core with Lossless Scaling running.
- **Reproduce:** start Lossless Scaling from Steam, open Aster's Settings and update.
- **Fix:** `gamesRunning` (src/store.ts) leaves out a short list of Steam software by app id
  (src/eternal/utilities.ts). A fuller fix for Aster would read the app's type from Steam
  (appinfo: Application/Tool) instead of a list.
- **Commit:** see `git log -S isSteamUtility`. Patch to be written when offered.

## 3. Steam updates fail when Steam's remote debugging is off (kept)

- **What's wrong:** Aster starts, queues and resumes Steam downloads by driving Steam's own UI over
  Chrome DevTools on 127.0.0.1:8080 (`steam_update_client.rs`). Steam only opens that port when an
  empty `.cef-enable-remote-debugging` file sits in its folder. Without it, every Update, Update all
  and Resume ends in a warning: "Couldn't update …: Steam's background update control isn't
  available", and nothing happens. Seen by Vonn on Core 1.1.0 (his Steam has no such file).
- **Reproduce:** with no `.cef-enable-remote-debugging` in Steam's folder and Steam running, press
  Update on a Steam game with an update, or Update all in Activities.
- **Fix:** when that error comes back, Aster opens Steam's own Downloads page
  (`api.openSteamDownloads()`, `steam://open/downloads`) and says in one calm line to finish the
  update there, instead of the warning (`src/store.ts`: `startSteamUpdates`, `resumeSteamTransfer`,
  `runNextStoreUpdate`; the helper is `steamHandoff`). New installs already open Steam's install
  prompt, so they're unchanged.
- **Commit:** 9c56eff. **Patch:** `for-aster/0003-steam-update-handoff.patch`. Before offering: move
  `steamHandoff` out of `src/eternal/devices/` into Aster's own files and drop the `Core:` comments.
- **Not in the patch:** Core's Settings switch that creates the marker file on the user's yes and
  offers to restart Steam (`src/eternal/devices/steam.ts`, `src-tauri/src/eternal/steam_tools.rs`).
  Aster could offer the same, with a plain warning that other programs on the PC can then operate Steam.
