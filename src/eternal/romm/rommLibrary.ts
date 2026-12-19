// Core 1.2.0: every game on Vonn's RomM server in the Emulation tab (approved preview "RomM in Emulation",
// 19 Dec 2026, with his two changes: server games follow the library's own dimming for games not installed,
// and carry no "On your server" mark). Games not on this PC are tiles like any other game that isn't
// installed; Y on one (or Install on its page) downloads it into Core's RomM folder, which is one of
// Aster's emulation folders, so Aster's own scan then lists it and its button becomes Play.
// The tiles are kept in the store's `storeGames` so the game page (gameById) can open them.
import { useEffect, useMemo, type ReactNode } from "react";
import { create } from "zustand";
import { activityProgress, trackActivityTransfer } from "../../activityTransfers";
import { patchAster } from "../../aster";
import { errorText, t } from "../../i18n";
import { refreshEmulatedLibrary, toast, useStore } from "../../store";
import type { Game, InstallProgress } from "../../types";
import { core, refreshCoreSecrets, useCoreSecrets } from "../coreApi";
import { eternalSettings, useEternal } from "../settings";

export type ServerGame = {
  id: number; platformId: number; console: string; name: string; fileName: string; size: number | null;
  covers: string[]; year: string | null; summary: string | null; downloaded: boolean;
};
type Install = { id: number; console: string; state: "queued" | "downloading" | "done" | "error" | "canceled";
  received: number; total: number | null; error: string | null; file: string | null };

const PREFIX = "romm:";
export const isRommServerGame = (game: Pick<Game, "id"> | null | undefined) => !!game?.id.startsWith(PREFIX);
const romOf = (game: Pick<Game, "id">) => Number(game.id.slice(PREFIX.length));

export const useRommLibrary = create<{ games: ServerGame[]; tiles: Game[]; installs: Record<number, Install>; loading: boolean; error: string | null }>(
  () => ({ games: [], tiles: [], installs: {}, loading: false, error: null }));

function ready() {
  const secrets = useCoreSecrets.getState().set;
  return !!eternalSettings().rommUrl && secrets.includes("romm-username") && secrets.includes("romm-password");
}

function tileOf(game: ServerGame): Game {
  return {
    id: PREFIX + game.id, source: "custom", sourceId: "romm-" + game.id, name: game.name,
    art: { cover: game.covers, squareCover: game.covers, hero: [], logo: [], icon: [] },
    playtimeMinutes: 0, favorite: false, hidden: false, installed: false, sizeBytes: game.size,
    emulationPlatform: game.console, releaseDate: game.year,
  };
}

let refreshing: Promise<void> | undefined;
/** Reads the server's games (kept ten minutes by the backend unless `fresh`). */
export function refreshRommLibrary(fresh = false): Promise<void> {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    if (!useCoreSecrets.getState().loaded) await refreshCoreSecrets();
    if (!ready()) { publish([]); return; }
    useRommLibrary.setState({ loading: true });
    try {
      publish(await core<ServerGame[]>("romm_games", { address: eternalSettings().rommUrl, refresh: fresh }));
      useRommLibrary.setState({ error: null });
    } catch (error) {
      useRommLibrary.setState({ error: errorText(error) });
    } finally {
      useRommLibrary.setState({ loading: false });
    }
  })().finally(() => { refreshing = undefined; });
  return refreshing;
}

function publish(games: ServerGame[]) {
  const previous = new Map(useRommLibrary.getState().tiles.map((tile) => [tile.id, tile]));
  // The same object for an unchanged game, so its memoised tile isn't drawn again.
  const tiles = games.filter((game) => !game.downloaded).map((game) => {
    const tile = tileOf(game), old = previous.get(tile.id);
    return old && JSON.stringify(old) === JSON.stringify(tile) ? old : tile;
  });
  useRommLibrary.setState({ games, tiles });
  useStore.setState((state) => ({ storeGames: {
    ...Object.fromEntries(Object.entries(state.storeGames).filter(([id]) => !id.startsWith(PREFIX))),
    ...Object.fromEntries(tiles.map((tile) => [tile.id, tile])),
  } }));
}

/** A title as both lists write it: no region or disc tags, no punctuation, no leading "The". */
function titleKey(name: string) {
  return name.replace(/\.[a-z0-9]{1,4}$/i, "").replace(/[([].*?[)\]]/g, " ").toLowerCase().normalize("NFD").replace(/\p{Mark}/gu, "")
    .replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "");
}

/**
 * The Emulation tab's server tiles: on while "Games on your RomM server" is on (Sort and filter), and
 * active when the tab is. A game this PC already has (in Core's RomM folder or elsewhere) isn't listed twice.
 */
const NONE: Game[] = [];
export function useRommServerTiles(enabled: boolean, active: boolean, emulated: readonly Game[]): Game[] {
  const shown = useEternal("rommServerGames") && enabled;
  const tiles = useRommLibrary((state) => state.tiles);
  const games = useRommLibrary((state) => state.games);
  useEffect(() => { if (active && shown) void refreshRommLibrary(); }, [active, shown]);
  return useMemo(() => {
    if (!shown || !tiles.length) return NONE;
    const local = new Set(emulated.filter((game) => !isRommServerGame(game)).map((game) => game.emulationPlatform + "|" + titleKey(game.name)));
    const files = new Map(games.map((game) => [PREFIX + game.id, titleKey(game.fileName)]));
    return tiles.filter((tile) => !local.has(tile.emulationPlatform + "|" + titleKey(tile.name))
      && !local.has(tile.emulationPlatform + "|" + files.get(tile.id)));
  }, [shown, tiles, games, shown ? emulated : NONE]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Makes sure Core's RomM folder is one of Aster's emulation folders. False when emulation isn't set up. */
async function addRommFolder() {
  const emulation = useStore.getState().settings?.aster?.emulation;
  if (!emulation || emulation.libraryRemoved) return false;
  const folder = await core<string | null>("romm_folder");
  if (!folder) throw new Error(t("Couldn't make Core's RomM folder"));
  if (!emulation.roots.some((root) => root.toLowerCase() === folder.toLowerCase()))
    await patchAster({ emulation: { ...emulation, roots: [...emulation.roots, folder] } });
  return true;
}

const jobs = new Map<number, ReturnType<typeof trackActivityTransfer>>();
let polling = false;

/** Y on a server tile, or Install on its page. */
export async function installRommGame(game: Game) {
  if (!isRommServerGame(game)) return;
  const rom = romOf(game);
  const current = useRommLibrary.getState().installs[rom];
  if (current && (current.state === "queued" || current.state === "downloading")) return;
  try {
    if (!await addRommFolder()) return toast(t("Set up the emulation library first, then download from RomM"), "warn");
    await core("romm_install", { address: eternalSettings().rommUrl, rom });
  } catch (error) {
    return toast(errorText(error), "warn");
  }
  useRommLibrary.setState((state) => ({ installs: { ...state.installs,
    [rom]: { id: rom, console: game.emulationPlatform ?? "", state: "queued", received: 0, total: game.sizeBytes ?? null, error: null, file: null } } }));
  if (!jobs.has(rom)) jobs.set(rom, trackActivityTransfer({
    id: `core:romm:${rom}`, kind: "install", state: "queued", title: game.name, gameId: game.id,
    icon: "install-start", image: game.art.cover[0], secondary: t("Waiting to install…"),
    open: () => useStore.setState({ detailsId: game.id, overlay: null }),
    action: { kind: "cancel", run: () => cancelRommGame(game) },
  }));
  poll();
}

export function cancelRommGame(game: Pick<Game, "id">) {
  if (!isRommServerGame(game)) return;
  void core("romm_cancel", { rom: romOf(game) }).catch(() => {});
}

function poll() {
  if (polling) return;
  polling = true;
  const tick = async () => {
    const list = await core<Install[]>("romm_installs").catch(() => null);
    if (!list) { polling = false; return; }
    const finished: Install[] = [];
    useRommLibrary.setState({ installs: Object.fromEntries(list.map((install) => [install.id, install])) });
    for (const install of list) {
      const job = jobs.get(install.id);
      if (install.state === "queued" || install.state === "downloading") {
        job?.update({ state: install.state === "queued" ? "queued" : "running", secondary: install.state === "queued" ? t("Waiting to install…") : t("Downloading…"),
          progress: activityProgress(install.received, install.total, "bytes") });
        continue;
      }
      finished.push(install);
    }
    for (const install of finished) {
      jobs.get(install.id)?.finish();
      jobs.delete(install.id);
      void settle(install);
    }
    if (finished.length) await core("romm_clear_finished").catch(() => {});
    if (list.some((install) => install.state === "queued" || install.state === "downloading")) window.setTimeout(() => void tick(), 1000);
    else polling = false;
  };
  void tick();
}

/** A download that ended: Aster's scan picks the game up, and an open page moves to it (Play). */
async function settle(install: Install) {
  const tile = useRommLibrary.getState().tiles.find((entry) => entry.id === PREFIX + install.id);
  const name = tile?.name ?? t("The game");
  if (install.state === "error") return toast(install.error ?? t("Couldn't download {name} from RomM", { name }), "warn");
  if (install.state !== "done") return;
  await refreshEmulatedLibrary({ platforms: [install.console] }).catch(() => {});
  const found = installedGame(install, tile);
  // Its page moves to the library's own game (Play); if the scan hasn't listed it yet, the page closes.
  if (useStore.getState().detailsId === PREFIX + install.id) useStore.setState({ detailsId: found?.id ?? null });
  await refreshRommLibrary();
  toast(t("{name} is ready to play", { name }), "good");
}

/** The library's own game for a file Core just downloaded: by its path in the launch line, then by title. */
function installedGame(install: Install, tile: Game | undefined) {
  const games = useStore.getState().games.filter((game) => game.emulationPlatform === install.console && game.installed);
  const file = install.file?.toLowerCase();
  const byPath = file ? games.find((game) => JSON.stringify((game as Game & { launch?: unknown }).launch ?? "").toLowerCase()
    .includes(JSON.stringify(file).slice(1, -1))) : undefined;
  return byPath ?? (tile ? games.find((game) => titleKey(game.name) === titleKey(tile.name)) : undefined);
}

/** A server tile's download, as Aster's tiles read an install (the bar at the foot of the cover). */
export function useRommInstall(id: string | null | undefined): InstallProgress | undefined {
  const rom = id && id.startsWith(PREFIX) ? Number(id.slice(PREFIX.length)) : NaN;
  const state = useRommLibrary((library) => Number.isFinite(rom) ? library.installs[rom]?.state : undefined);
  const percent = useRommLibrary((library) => {
    const install = Number.isFinite(rom) ? library.installs[rom] : undefined;
    return install?.total ? Math.floor(Math.min(100, install.received * 100 / install.total)) : 0;
  });
  const received = useRommLibrary((library) => Number.isFinite(rom) ? library.installs[rom]?.received ?? 0 : 0);
  const total = useRommLibrary((library) => Number.isFinite(rom) ? library.installs[rom]?.total ?? 0 : 0);
  return useMemo(() => state === "queued" || state === "downloading"
    ? { id: id!, state: state === "queued" ? "pending" : "downloading", percent, downloaded: received, total } : undefined,
  // Only the whole percent redraws a tile; the bytes ride along.
  [id, state, percent]); // eslint-disable-line react-hooks/exhaustive-deps
}

type PageAction = { id: string; label: string; icon: ReactNode; primary?: boolean; progress?: number; busy?: boolean; run: () => void };

function megabytes(bytes: number) {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}

/**
 * A server game's page: Install with its size; while it downloads, the progress on the button and
 * Cancel beside it. Achievements follow as on any page. Null for every other game.
 */
export function rommPageActions(game: Game, install: InstallProgress | undefined, icons: { download: ReactNode },
  showAchievements: (() => void) | null, achievementsIcon: ReactNode): PageAction[] | null {
  if (!isRommServerGame(game)) return null;
  const extra: PageAction[] = showAchievements ? [{ id: "achievements", label: t("Achievements"), icon: achievementsIcon, run: showAchievements }] : [];
  if (install) {
    const label = install.state === "pending" ? t("Waiting to install…")
      : install.total ? `${t("Downloading {n}%", { n: install.percent })} · ${t("{done} of {total}", { done: megabytes(install.downloaded), total: megabytes(install.total) })}`
      : t("Downloading…");
    return [{ id: "play", label, primary: true, icon: icons.download, progress: install.total ? install.percent : undefined, run: () => {} },
      { id: "cancel", label: t("Cancel"), icon: null, run: () => cancelRommGame(game) }, ...extra];
  }
  return [{ id: "play", label: game.sizeBytes ? `${t("Install")} · ${megabytes(game.sizeBytes)}` : t("Install"), primary: true, icon: icons.download,
    run: () => void installRommGame(game) }, ...extra];
}
