// Core 1.3.0: which games support VR, for the Library's VR tab and the purple focus edge. Steam's store
// says it per app (src-tauri/src/eternal/vr.rs); the answers are kept here for a month, so the store is
// asked only about Steam games it hasn't been asked about lately, a hundred at a time.
import { useEffect } from "react";
import { create } from "zustand";
import { isTauri } from "../api";
import type { Game } from "../types";

const KEY = "core.vr.v1";
const FRESH_MS = 30 * 24 * 3600 * 1000;

type Saved = { asked: Record<string, number>; vr: number[] };

function load(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
    if (saved && typeof saved.asked === "object" && Array.isArray(saved.vr)) return saved;
  } catch { /* asked again */ }
  return { asked: {}, vr: [] };
}

const saved = load();
/** Steam app ids that support VR, as far as Core knows. */
export const useVrApps = create<{ ids: ReadonlySet<number> }>(() => ({ ids: new Set(saved.vr) }));

/** True for a game Core knows supports VR. */
export function isVrGame(game: Game, ids: ReadonlySet<number> = useVrApps.getState().ids): boolean {
  return !!game.steamAppId && ids.has(game.steamAppId);
}

let asking = false;
async function ask(appIds: number[]) {
  if (asking || !isTauri) return;
  const now = Date.now();
  const missing = [...new Set(appIds)].filter((id) => id > 0 && !(now - (saved.asked[id] ?? 0) < FRESH_MS));
  if (!missing.length) return;
  asking = true;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const found = await invoke<number[]>("plugin:eternal|steam_vr_support", { ids: missing.slice(0, 1000) });
    const answered = new Set(missing.slice(0, 1000));
    for (const id of answered) saved.asked[id] = now;
    saved.vr = [...saved.vr.filter((id) => !answered.has(id)), ...found];
    try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* full */ }
    useVrApps.setState({ ids: new Set(saved.vr) });
  } catch (error) {
    console.info("[core] vr: Steam's store couldn't be asked", error); // asked again next time
  } finally {
    asking = false;
  }
}

/** Keeps the VR answers current for these games while the Library is open; answers the set to read. */
export function useCoreVr(games: Game[], active: boolean): ReadonlySet<number> {
  const ids = useVrApps((s) => s.ids);
  const key = games.map((game) => game.steamAppId ?? 0).filter(Boolean).join(",");
  useEffect(() => {
    if (!active || !key) return;
    const timer = window.setTimeout(() => void ask(key.split(",").map(Number)), 1500);
    return () => window.clearTimeout(timer);
  }, [key, active]);
  return ids;
}
