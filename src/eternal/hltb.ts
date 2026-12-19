// How long to beat in the frontend: asks Core's Rust lookup (src-tauri/src/eternal/hltb.rs) once per game
// and caches the answer in localStorage, a week for times and a day for "none", as Core Legacy did.
import { useEffect, useState } from "react";
import type { Game } from "../types";

export type HltbTimes = { main: number; extras: number; completionist: number; gameId: number; name: string };

const PREFIX = "core.hltb.v1:";
const HIT_MS = 7 * 24 * 3600 * 1000;
const MISS_MS = 24 * 3600 * 1000;
const pending = new Map<string, Promise<HltbTimes | null>>();

const appIdOf = (game: Game) => (game.source === "steam" && game.steamAppId && game.steamAppId > 0 ? game.steamAppId : undefined);
const keyOf = (game: Game) => PREFIX + (appIdOf(game) ? `app:${appIdOf(game)}` : `name:${game.name.trim().toLowerCase()}`);

function cached(key: string): HltbTimes | null | undefined {
  try {
    const entry = JSON.parse(localStorage.getItem(key) ?? "null") as { at: number; times?: HltbTimes; none?: boolean } | null;
    if (!entry) return undefined;
    const age = Date.now() - entry.at;
    if (entry.times && age < HIT_MS) return entry.times;
    if (entry.none && age < MISS_MS) return null;
  } catch { /* a bad entry is asked again */ }
  return undefined;
}

/** What the cache already knows, without asking: times, null for "HowLongToBeat has none", undefined for unknown. */
export function hltbCached(game: Game): HltbTimes | null | undefined {
  return cached(keyOf(game));
}

export function hltbFor(game: Game): Promise<HltbTimes | null> {
  const key = keyOf(game);
  const known = cached(key);
  if (known !== undefined) return Promise.resolve(known);
  const running = pending.get(key);
  if (running) return running;
  const ask = (async () => {
    if (!("__TAURI_INTERNALS__" in window)) return null;
    const { invoke } = await import("@tauri-apps/api/core");
    const times = await invoke<HltbTimes | null>("plugin:eternal|hltb_lookup", { name: game.name, appId: appIdOf(game) ?? null }).catch(() => undefined);
    if (times === undefined) return null; // the site couldn't be reached: ask again next time, cache nothing
    try { localStorage.setItem(key, JSON.stringify(times ? { at: Date.now(), times } : { at: Date.now(), none: true })); } catch { /* full */ }
    return times;
  })().finally(() => pending.delete(key));
  pending.set(key, ask);
  return ask;
}

export function useHltb(game: Game | null | undefined): HltbTimes | null {
  const [times, setTimes] = useState<HltbTimes | null>(() => (game ? cached(keyOf(game)) ?? null : null));
  useEffect(() => {
    if (!game || game.emulationPlatform && !game.name) { setTimes(null); return; }
    let live = true;
    setTimes(cached(keyOf(game)) ?? null);
    void hltbFor(game).then((value) => { if (live) setTimes(value); });
    return () => { live = false; };
  }, [game?.id, game?.name]); // eslint-disable-line react-hooks/exhaustive-deps
  return times;
}

/** "32 h", "45 min", "1.5 h". */
export function formatHours(value: number): string {
  if (!(value > 0)) return "";
  if (value < 1) return `${Math.max(1, Math.round(value * 60))} min`;
  return `${value < 10 ? Math.round(value * 10) / 10 : Math.round(value)} h`;
}
