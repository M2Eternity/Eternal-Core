// Core 4.1.0 (his 4.0.1 tour 13 and 14; board M41Sort): what Core adds to how a Library or Emulation page is sorted and filtered
// (views/libraryView.ts keeps both per page in the settings, so they stay after a restart). Time to beat comes from Core's own
// answers (hltb.ts), looked up quietly while that filter is on; controllers from Steam's store (vr.ts).
import { useEffect } from "react";
import { create } from "zustand";
import type { Game } from "../../types";
import { releaseKey, sagas, setLibraryView, useLibraryViews, type LibrarySort, type LibraryViewOptions, type StoredLibraryView } from "../../views/libraryView";
import { gameSortName } from "../../gameOrder";
import type { GameSeries } from "../../sagaOrder";
import { api } from "../../api";
import { useStore } from "../../store";
import { hltbCached, hltbFor } from "../hltb";
import { ALL_STORES, OTHER_STORES } from "../library";
import { eternalSettings, setEternal } from "../settings";
import { coreMarksOn } from "../shell/marks";
import { playsWithPad, useVrApps } from "../vr";
import { activeFilters, passes, type CoreFilters, type Lookups } from "./filterRules";
import { dayGroup, hoursGroup, letterOf, sizeGroup } from "./jumpRules";

/** "emulation:gc" -> "gc"; nothing for All games, Favorites and Installed. */
export const consoleOf = (id: string) => /^emulation:(?!all$|fav$|installed$)(.+)$/.exec(id)?.[1];

/** A console's page is sorted by last played with what's on this PC first (board M34Emulation), unless he had chosen A to Z. */
export function coreViewOptions(id: string, options: LibraryViewOptions): LibraryViewOptions {
  const console = consoleOf(id);
  if (!console || !coreMarksOn()) return options;
  return { ...options, first: true, defaultFirst: true, defaultSort: (eternalSettings().consoleOrderAz ?? []).includes(console) ? "az" : "played" };
}

/** Bumped as answers come in, so a page filtered by time to beat or controller fills up. */
const useAnswers = create<{ n: number }>(() => ({ n: 0 }));
export function useFilterVersion(): string {
  const n = useAnswers((state) => state.n);
  const pads = useVrApps((state) => state.pad.size);
  return `${n}:${pads}`;
}

const look: Lookups<Game> = {
  hours: (game) => { const times = hltbCached(game); return times ? times.main || times.extras || times.completionist || undefined : undefined; },
  pad: playsWithPad,
};
/** Other stores picks its store before this (library.ts coreLibraryCollections), Game Pass included. */
const ownFilters = (id: string, stored: StoredLibraryView | undefined): CoreFilters => {
  const filters = stored?.core ?? {};
  return id === OTHER_STORES ? { ...filters, source: undefined } : filters;
};
export function coreFiltered(id: string, games: Game[], stored: StoredLibraryView | undefined): Game[] {
  if (!coreMarksOn()) return games;
  const filters = ownFilters(id, stored);
  return activeFilters(filters).length ? games.filter((game) => passes(game, filters, look)) : games;
}
/** How many of Core's filters are on, and a key that changes with them (the page starts from its first game again). */
export const coreChanges = (stored: StoredLibraryView | undefined) => coreMarksOn() ? activeFilters(stored?.core).length : 0;
export const coreViewKey = (stored: StoredLibraryView | undefined) => coreChanges(stored) ? JSON.stringify(stored?.core) : "";

export function setCoreFilter(id: string, patch: CoreFilters) {
  setLibraryView(id, { core: { ...useStore.getState().settings?.aster?.libraryViews?.[id]?.core, ...patch } });
}

/** The store Other stores shows, kept like the rest of its view. */
export function useCoreStore(): string {
  return useLibraryViews()[OTHER_STORES]?.core?.source ?? ALL_STORES;
}

/** What belongs to the whole page beside its view: a console's "Only on this PC" and order from before 4.1.0. */
export function resetCoreView(id: string) {
  const console = consoleOf(id);
  if (!console) return;
  const without = (list: readonly string[] | undefined) => (list ?? []).filter((entry) => entry !== console);
  void setEternal({ consoleOnlyHere: without(eternalSettings().consoleOnlyHere), consoleOrderAz: without(eternalSettings().consoleOrderAz) });
}

/** Seconds or milliseconds, as the stores give them. */
const asMs = (at: number | null | undefined) => at ? at < 1e11 ? at * 1000 : at : null;

const LOOK_UPS = 240;
/** While a page is filtered by time to beat: the games nobody has asked about yet, one at a time, a few hundred a visit. */
export function useHoursLookup(games: readonly Game[], on: boolean) {
  useEffect(() => {
    if (!on) return;
    let live = true;
    void (async () => {
      const wanted = games.filter((game) => hltbCached(game) === undefined).slice(0, LOOK_UPS);
      let found = 0;
      for (const game of wanted) {
        if (!live) break;
        await hltbFor(game);
        found += 1;
        if (found % 8 === 0) useAnswers.setState((state) => ({ n: state.n + 1 }));
        await new Promise((done) => window.setTimeout(done, 350));
      }
      if (found) { useAnswers.setState((state) => ({ n: state.n + 1 })); void api.log("info", `[core:sorting] time to beat: asked about ${found} of ${wanted.length} games`); }
    })();
    return () => { live = false; };
  }, [games, on]);
}
export const hoursUnknown = (games: readonly Game[]) => games.filter((game) => hltbCached(game) === undefined).length;

/** The letter, year or group each game files under, for the jump (jumpRules.ts). */
export function jumpLabels(games: readonly (Game | null)[], sort: LibrarySort, dates?: ReadonlyMap<string, number>, series?: ReadonlyMap<string, GameSeries>): (string | null)[] {
  const real = games.filter((game): game is Game => !!game);
  // A to Z keeps a series together under its own name (libraryView.ts), so its games file under that letter.
  const saga = sort === "az" ? sagas(real.filter((game) => !game.sortAs?.trim()), series, dates) : null;
  const now = Date.now();
  return games.map((game) => {
    if (!game) return null;
    switch (sort) {
      case "az": case "za": return letterOf(saga?.get(game.id)?.saga ?? gameSortName(game));
      case "newest": case "oldest": { const key = releaseKey(game, dates); return key ? String(Math.floor(key / 10000)) : "No date"; }
      case "played": return dayGroup(asMs(game.lastPlayed), now, "Not played");
      case "added": return dayGroup(asMs(game.addedAt ?? game.installedAt), now, "No date");
      case "playtime": return hoursGroup(game.playtimeMinutes);
      case "size": case "smallest": return sizeGroup(game.sizeBytes);
    }
  });
}
