// Core's Library tabs (Vonn, 1.1.0 tour, 19 Dec): Steam is the main store, so its collection leads and is the
// one the Library opens on, then Installed and Favorites. Every other store (Xbox, Game Pass, Epic, GOG, ...)
// is one "Other stores" collection with a store filter inside it (Aster's FilterRibbon on LT/RT), instead of
// a tab per store. Library.tsx calls coreLibraryCollections(...) and renders <CoreStoreFilter> (Core hooks).
import { create } from "zustand";
import { libraryIcons } from "../components/libraryIcons";
import type { Game, Source } from "../types";

/** The fields of Library.tsx's own Filter that Core reads and writes. */
export type CoreCollection = {
  id: string;
  label: string;
  source?: Source;
  pass?: boolean;
  console?: string;
  games: Game[];
  signIn: ("steam" | "xbox")[];
};

/** One choice of the store filter inside Other stores. */
export type CoreStoreChoice = { id: string; label: string; source?: Source; pass?: boolean; count: number };

export const OTHER_STORES = "others";
export const ALL_STORES = "all";

/** Which store the Other stores collection shows; kept while Core runs. */
export const useCoreStoreFilter = create<{ value: string; set: (value: string) => void }>((set) => ({
  value: ALL_STORES,
  set: (value) => set({ value }),
}));

// Tabler's "Building Store (Outline)", verbatim from assets/shortcuts/icon-catalog.json, for the collection's tab.
libraryIcons[OTHER_STORES] = ["Building Store (Outline)", 0, [["M3 21l18 0"], ["M3 7v1a3 3 0 0 0 6 0v-1m0 1a3 3 0 0 0 6 0v-1m0 1a3 3 0 0 0 6 0v-1h-18l2 -4h14l2 4"], ["M5 21l0 -10.15"], ["M19 21l0 -10.15"], ["M9 21v-4a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v4"]]];

/** The store choices of the Other stores collection (Library.tsx's copies of the entry keep the field). */
export function coreStoreChoices(entry: object): CoreStoreChoice[] {
  return (entry as { coreStores?: CoreStoreChoice[] }).coreStores ?? [];
}

/**
 * Aster's collections in Core's order: Steam, Installed, Favorites, Other stores. `store` is the store
 * filter's choice: Other stores then holds only that store's games. The store tabs and Game Pass go into
 * Other stores; Aster's "Downloadable" collection goes too, since Steam and Other stores already hold
 * each store's games that aren't installed (it stays when Aster made no store collections at all).
 */
export function coreLibraryCollections<T extends CoreCollection>(list: T[], store: string): T[] {
  const steam = list.find((entry) => entry.id === "steam");
  const installed = list.find((entry) => entry.id === "installed");
  const favorites = list.find((entry) => entry.id === "fav");
  const others = list.filter((entry) => (entry.source || entry.pass) && entry.id !== "steam");
  const out = [steam, installed, favorites].filter((entry): entry is T => !!entry);
  if (others.length) {
    const seen = new Set<string>();
    const all: Game[] = [];
    // Installed first across the stores, then the rest, each in the order Aster gave them.
    for (const here of [true, false]) for (const entry of others) for (const game of entry.games) {
      if (!!game.installed !== here || seen.has(game.id)) continue;
      seen.add(game.id);
      all.push(game);
    }
    const choices: CoreStoreChoice[] = [
      { id: ALL_STORES, label: "All stores", count: all.length },
      ...others.map((entry) => ({ id: entry.id, label: entry.label, source: entry.source, pass: entry.pass, count: entry.games.length })),
    ];
    const picked = others.find((entry) => entry.id === store);
    out.push({
      ...others[0],
      id: OTHER_STORES,
      label: "Other stores",
      // A source keeps Aster's store-collection defaults (installed first in Sort and filter); the tab's
      // own icon comes from libraryIcons, so no store's icon shows on it.
      source: picked?.source ?? others[0].source,
      pass: undefined,
      games: picked ? picked.games : all,
      signIn: [...new Set((picked ? [picked] : others).flatMap((entry) => entry.signIn))],
      coreStores: choices,
    });
  }
  const storeTabs = !!steam || others.length > 0;
  // Anything else Aster adds later keeps its place after Core's four.
  for (const entry of list) {
    if (out.includes(entry) || others.includes(entry) || (storeTabs && entry.id === "uninstalled")) continue;
    out.push(entry);
  }
  return out.length ? out : list;
}
