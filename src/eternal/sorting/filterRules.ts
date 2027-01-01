// Core 4.1.0 (his 4.0.1 tour 13; board M41Sort, "Start: Sort and filter"): Core's own filters beside Aster's (installed, not
// installed, favorites), kept per page with them. Pure (no value imports), so sorting.test.mjs runs it.

export type Beat = "5" | "15" | "30" | "more";
/** Per page, in the page's own saved view (settings libraryViews). Absent: that filter is off. */
export type CoreFilters = {
  /** A store ("steam") or a console ("console:gc"). Other stores keeps its store here too. */
  source?: string;
  beat?: Beat;
  /** Plays with a controller. */
  pad?: boolean;
  /** Not started: never played, no time on it. */
  fresh?: boolean;
  /** Emulation: only what's on this PC. */
  here?: boolean;
};

export type FilterGame = { source: string; emulationPlatform?: string | null; playtimeMinutes?: number | null; lastPlayed?: number | null; installed: boolean };
/** What only Core can look up. Undefined: nobody knows. */
export type Lookups<T> = { hours: (game: T) => number | undefined; pad: (game: T) => boolean | undefined };

export const sourceKey = (game: FilterGame) => game.emulationPlatform ? `console:${game.emulationPlatform}` : game.source;

const BEAT: Record<Beat, (hours: number) => boolean> = { "5": (h) => h <= 5, "15": (h) => h <= 15, "30": (h) => h <= 30, more: (h) => h > 30 };
export function passes<T extends FilterGame>(game: T, filters: CoreFilters, look: Lookups<T>): boolean {
  if (filters.source && sourceKey(game) !== filters.source) return false;
  if (filters.here && !game.installed) return false;
  if (filters.fresh && (game.lastPlayed || (game.playtimeMinutes ?? 0) > 0)) return false;
  // A store that says nothing about controllers keeps its games in: only a known "no" takes one out.
  if (filters.pad && !game.emulationPlatform && look.pad(game) === false) return false;
  if (filters.beat) { const hours = look.hours(game); if (!hours || !BEAT[filters.beat](hours)) return false; }
  return true;
}

export const activeFilters = (filters: CoreFilters | undefined) =>
  filters ? (["source", "here", "fresh", "pad", "beat"] as const).filter((key) => !!filters[key]) : [];

export const BEAT_WORDS: Record<Beat, string> = { "5": "Under 5 hours", "15": "Under 15 hours", "30": "Under 30 hours", more: "Over 30 hours" };

/** What the line over the covers says is filtered: "Everything", the one filter, or how many. */
export function filterWord(names: readonly string[]): { text: string; n?: number } {
  return names.length === 0 ? { text: "Everything" } : names.length === 1 ? { text: names[0] } : { text: "{n} filters", n: names.length };
}
