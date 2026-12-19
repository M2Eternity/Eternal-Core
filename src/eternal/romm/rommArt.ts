// Core 1.3.0: artwork for RomM server tiles from Aster's own emulation catalog, by title and console, the
// way Aster finds art for the games it scans. RomM's own cover pictures need the server's sign-in, so they
// never load on a tile; IGDB's public cover (from the server's listing) stays as the fallback.
// Lookups run one at a time, console by console (Aster keeps two consoles' search index warm), and the
// answers are kept between sessions.
import { searchEmulationMetadata } from "../../asterApi";

const KEY = "core.romm.art.v1";
type Saved = Record<string, string[]>;

function load(): Saved {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Saved; } catch { return {}; }
}
const saved: Saved = load();
let saveTimer = 0;
function save() {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* full storage: lookups just run again */ }
  }, 2000);
}

/** A title as the catalog compares it: lower case, no accents, punctuation or leading "The". */
export function artKey(name: string) {
  return name.toLowerCase().normalize("NFD").replace(/\p{Mark}/gu, "").replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "");
}

const cacheKey = (console: string, title: string) => `${console}|${artKey(title)}`;

/** Covers already known for a game: the catalog's, an empty list when it has none, undefined when not asked yet. */
export function knownArt(console: string, title: string): string[] | undefined {
  return saved[cacheKey(console, title)];
}

const queue: { console: string; title: string }[] = [];
const queued = new Set<string>();
let running = false;
let listener: (() => void) | undefined;

/** Asks the catalog for these games' covers; `changed` runs as answers arrive (at most every few games). */
export function requestArt(games: { console: string; title: string }[], changed: () => void) {
  listener = changed;
  for (const game of games) {
    const key = cacheKey(game.console, game.title);
    if (key in saved || queued.has(key)) continue;
    queued.add(key);
    queue.push(game);
  }
  // One console after another, so the catalog's search index isn't rebuilt for every game.
  queue.sort((a, b) => a.console.localeCompare(b.console));
  if (!running && queue.length) void work();
}

async function work() {
  running = true;
  let since = 0, done = 0;
  while (queue.length) {
    const { console: platform, title } = queue.shift()!;
    const key = cacheKey(platform, title);
    try {
      const hits = await searchEmulationMetadata(platform, title);
      const wanted = artKey(title);
      // The same title, else one that starts with it ("Metroid Prime" for "Metroid Prime (v2)"); never a guess.
      const hit = hits.find((entry) => artKey(entry.title) === wanted)
        ?? hits.find((entry) => artKey(entry.title).startsWith(wanted) && wanted.length >= 6);
      saved[key] = hit?.covers.filter((url) => /^https:\/\//.test(url)).slice(0, 3) ?? [];
    } catch (error) {
      // The catalog isn't there yet (first start offline): try again next session.
      console.warn("[core] romm artwork", error);
      queue.length = 0;
      queued.clear();
      break;
    }
    queued.delete(key);
    save();
    done++;
    if (++since >= 6 && queue.length) { since = 0; listener?.(); }
  }
  running = false;
  // The tiles redraw with what arrived (never when nothing did, so this can't loop with publish()).
  if (done) listener?.();
}
