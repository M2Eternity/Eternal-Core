// Core 4.1.0 (drawing 47): what kind of game each one is (its genres, and how it plays: single player, co-op), so asking in
// plain words can be answered on this PC. The library knows it for some games; for the rest Core reads the same page details
// the game's own page shows, one game every second and a half while Jarvis's page is open and nothing runs, and keeps only
// those words here. Nothing he asks is ever sent: these are the games, not the question.
import { create } from "zustand";
import { api, isTauri } from "../../api";
import { gamesRunning, useStore } from "../../store";
import type { Game } from "../../types";
import { hltbCached, hltbFor } from "../hltb";

const KEY = "core.gameTags.v1";
const AGAIN_MS = 90 * 86_400_000;
const EMPTY_AGAIN_MS = 7 * 86_400_000;
type Tags = { g: string[]; f: string[]; at: number };

function load(): Record<string, Tags> {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Tags>;
    return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  } catch { return {}; }
}
export const useGameTags = create<{ byId: Record<string, Tags>; /** Games still to read in this round. */ left: number }>(() => ({ byId: load(), left: 0 }));

/** A game's genres and how it plays, as far as Core knows. */
export function tagsOf(game: Pick<Game, "id" | "genres">): { genres: string[]; features: string[] } {
  const kept = useGameTags.getState().byId[game.id];
  return { genres: [...new Set([...(game.genres ?? []), ...(kept?.g ?? [])])], features: kept?.f ?? [] };
}

let run = 0;
/** Fills in what's missing while `active` stays true: the games most likely to be asked for first. Returns what stops it. */
export function fillTags(games: readonly Game[]): () => void {
  const mine = ++run;
  if (!isTauri) return () => {};
  const now = Date.now();
  const due = games.filter((game) => {
    const kept = useGameTags.getState().byId[game.id];
    return !kept || now - kept.at > (kept.g.length || kept.f.length ? AGAIN_MS : EMPTY_AGAIN_MS);
  });
  const lengths = games.filter((game) => hltbCached(game) === undefined);
  const jobs: (() => Promise<unknown>)[] = [];
  for (let at = 0; at < Math.max(due.length, lengths.length) && jobs.length < 160; at++) {
    const details = due[at], length = lengths[at];
    if (details) jobs.push(async () => {
      const found = await api.getDetails(details.id).catch(() => null);
      const byId = { ...useGameTags.getState().byId, [details.id]: { g: (found?.genres ?? []).slice(0, 8), f: (found?.features ?? []).slice(0, 10), at: Date.now() } };
      useGameTags.setState({ byId });
      try { localStorage.setItem(KEY, JSON.stringify(byId)); } catch { /* full: known until Core closes */ }
    });
    if (length) jobs.push(() => hltbFor(length));
  }
  void (async () => {
    for (let at = 0; at < jobs.length; at++) {
      await new Promise((resolve) => window.setTimeout(resolve, 1500));
      if (mine !== run) return;
      if (gamesRunning(useStore.getState()).length) { at--; continue; }
      await jobs[at]();
      useGameTags.setState({ left: jobs.length - at - 1 });
    }
  })();
  return () => { if (mine === run) run++; };
}

const ONLINE = /\b(mmo|massively multiplayer|online pvp|online multiplayer|multi.?player|pvp)\b/i;
const ALONE = /\b(single.?player|solo|campaign)\b/i;
/** A game with no finish line: online only, by HowLongToBeat or by how its store says it plays. */
export function onlineOnly(game: Game): boolean {
  if (hltbCached(game)?.multiplayerOnly) return true;
  const { genres, features } = tagsOf(game);
  if (genres.some((name) => /\bmassively multiplayer|mmo/i.test(name))) return true;
  return features.some((name) => ONLINE.test(name)) && !features.some((name) => ALONE.test(name));
}
