// Core 4.1.0 (drawing 108): what the PC versions page knows: the library (RecompLauncher's games are in it already), the
// Start menu's shortcuts, his ROMs with the region their file's name says, his RomM server's copies, and RecompLauncher's
// own catalog on this PC (pc_versions.rs). Nothing is asked online here.
import { useCallback, useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import { api, isTauri } from "../../../api";
import { emulatedGameSettings } from "../../../emulator";
import { toast, useStore } from "../../../store";
import { t } from "../../../i18n";
import type { Game } from "../../../types";
import { isEmulatedGame } from "../../../views/libraryView";
import { core } from "../../coreApi";
import { portOpen } from "../../newgames/api";
import { changeNewGames, useNewGames } from "../../newgames/follows";
import { refreshPortFinds, usePortFinds } from "../../newgames/launch";
import { plainName, PORTS } from "../../newgames/rules";
import { refreshRommLibrary, useRommLibrary } from "../../romm/rommLibrary";
import { pcVersions, regionNames, regionsOf, type Offer, type Region } from "./pcRules";

type Catalog = { launcher: boolean; versions: Offer[] };
type State = { catalog: Catalog | null; files: Record<string, Region[]>; /** Set-ups he started from here, by tile, so the tile says so. */ adding: Record<string, number> };
export const usePcData = create<State>(() => ({ catalog: null, files: {}, adding: {} }));

const SHOWN_KEY = "core.forge.portsShown.v1"; // Start menu ports already put in the Library once: taking one out is his word
const shown = (): string[] => { try { const list = JSON.parse(localStorage.getItem(SHOWN_KEY) ?? "[]") as unknown; return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : []; } catch { return []; } };

const plausible = (name: string) => { const plain = plainName(name); return PORTS.some((port) => port.romNames.some((word) => plain.includes(word))); };

export function usePcVersions(active: boolean) {
  const games = useStore((state) => state.games);
  const server = useRommLibrary((state) => state.games);
  const finds = usePortFinds((state) => state.finds);
  const choices = useNewGames((state) => state.portChoice);
  const { catalog, files } = usePcData();
  const [looking, setLooking] = useState(false);
  const roms = useMemo(() => games.filter((game) => !game.hidden && isEmulatedGame(game)), [games]);
  const read = useCallback(async () => {
    const names = [...new Set([...roms.map((game) => game.name), ...useRommLibrary.getState().games.map((game) => game.name)])];
    const [found] = await Promise.all([isTauri ? core<Catalog>("pc_versions", { games: names, known: PORTS.flatMap((port) => [port.id, port.name, ...port.names]) }).catch(() => null) : mock(), refreshPortFinds()]);
    if (found) usePcData.setState({ catalog: found });
    // Only files that matter here are asked for: games with a known PC version or one in the catalog.
    const offered = new Set((found?.versions ?? []).map((offer) => plainName(offer.game)));
    const known = usePcData.getState().files;
    for (const game of roms.filter((rom) => !known[rom.id] && (plausible(rom.name) || offered.has(plainName(rom.name)))).slice(0, 60)) {
      const path = isTauri ? (await emulatedGameSettings(game.id).catch(() => null))?.romPath : `${game.name} (USA).z64`;
      usePcData.setState((state) => ({ files: { ...state.files, [game.id]: regionsOf(path) } }));
    }
  }, [roms]);
  useEffect(() => { if (active) void read(); }, [active, read]);
  const lists = useMemo(() => pcVersions({
    games: games.filter((game) => !game.hidden && game.kind !== "app" && !isEmulatedGame(game)).map((game) => ({ id: game.id, name: game.name, source: game.source, sourceId: game.sourceId, recomp: game.source === "recomp" })),
    roms: roms.map((game) => ({ id: game.id, name: game.name, console: game.emulationPlatform ?? null, regions: files[game.id] ?? [] })),
    server: server.map((game) => ({ name: game.name, console: game.console, regions: [...new Set([...regionNames(game.regions), ...regionsOf(game.fileName)])] })),
    shortcuts: finds.ports.map(([word, path]) => ({ word, path })), offers: catalog?.versions ?? [], choices }), [games, roms, server, files, finds, catalog, choices]);
  // "Recomps don't show up": one he set up by hand, known only by its Start menu shortcut, joins the Library as a game, once.
  useEffect(() => {
    if (!active || !isTauri || !finds.ports.length) return;
    for (const tile of lists.yours) for (const version of tile.versions) {
      if (version.gameId || !version.shortcut || shown().includes(version.shortcut)) continue;
      const path = version.shortcut;
      try { localStorage.setItem(SHOWN_KEY, JSON.stringify([...shown(), path])); } catch { continue; }
      void api.addCustomGame(path, version.name).then((list) => { useStore.setState({ games: list }); api.log("info", `[core:forge] PC versions: ${version.name} joined the Library from its Start menu shortcut`); },
        (error) => api.log("info", `[core:forge] PC versions: ${version.name} didn't join the Library: ${String(error)}`));
    }
  }, [active, lists, finds]);
  const lookOnServer = useCallback(async () => {
    setLooking(true);
    await refreshRommLibrary(true).catch(() => {});
    setLooking(false);
  }, []);
  return { ...lists, launcher: !!catalog?.launcher || !!finds.launcher, known: !!catalog, looking, lookOnServer, read };
}

/** Hands over to RecompLauncher, on this version when its catalog has it: its own question comes next, then its set-up. */
export async function addVersion(key: string, offer: string | null, add: boolean) {
  const launcher = usePortFinds.getState().finds.launcher;
  try {
    if (offer) await core<void>("pc_version_open", { id: offer, add });
    else if (launcher) await portOpen(launcher);
    else return;
    if (add) usePcData.setState((state) => ({ adding: { ...state.adding, [key]: Date.now() } }));
  } catch (error) {
    api.log("warn", `[core:forge] PC versions: RecompLauncher didn't open: ${String(error)}`);
    toast(t("RecompLauncher didn't open."), "warn");
  }
}

/** Play starts this one from now on, for its original too (newgames/launch.ts). */
export function chooseVersion(romId: string, name: string) {
  const port = PORTS.find((item) => item.name === name);
  if (port) changeNewGames((now) => ({ portChoice: { ...now.portChoice, [romId]: port.id } }));
}

const mock = async (): Promise<Catalog> => ({ launcher: true, versions: [
  { id: "starship", name: "Starship", game: "Star Fox 64", author: "", about: "A PC version of Star Fox 64.", cover: null }] });
export type { Game };
