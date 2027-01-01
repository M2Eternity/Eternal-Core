// Core 4.1.0 (drawing 120): the list, one install at a time, and the look before a game starts (store.ts launchSelected).
import { create } from "zustand";
import { isTauri } from "../../api";
import type { Game } from "../../types";
import { core } from "../coreApi";
import { coreLog } from "../downloads/log";
import { eternalSettings, setEternal } from "../settings";
import { playedAnyway, toAsk, type Part, type Progress, type Why } from "./partsRules.ts";

export type Installed = { ok: boolean; restart: boolean; canceled: boolean; why: Why };
type From = { x: number; y: number } | null;
/** The question before a game: its parts, and where its Play button is, which the card grows from. */
type Asked = { id: string; game: string; parts: Part[]; from: From; answer: (play: boolean) => void };

export const useParts = create<{ open: boolean; parts: Part[] | null; asked: Asked | null; installing: { ids: string[]; progress: Progress | null } | null }>(() =>
  ({ open: false, parts: null, asked: null, installing: null }));

export async function refreshParts() {
  if (!isTauri) return;
  const parts = await core<Part[]>("parts_list").catch(() => null);
  if (parts) useParts.setState({ parts });
}

export function openPartsPage() { useParts.setState({ open: true }); void refreshParts(); }
export function closePartsPage() { useParts.setState({ open: false }); }

/** Installs these parts and nothing else. Windows asks him first. */
export async function installParts(parts: readonly Part[]): Promise<Installed> {
  const ids = parts.map((part) => part.id);
  useParts.setState({ installing: { ids, progress: { phase: "consent", index: 0, count: 0, received: 0, size: 0 } } });
  const { listen } = await import("@tauri-apps/api/event");
  const off = await listen<Progress>("game-tools-progress", ({ payload }) => useParts.setState((all) => all.installing ? { installing: { ...all.installing, progress: payload } } : all));
  try {
    return await core<Installed>("parts_install", { packages: parts.flatMap((part) => part.packages) });
  } catch {
    return { ok: false, restart: false, canceled: false, why: "failed" };
  } finally {
    off();
    useParts.setState({ installing: null });
    void refreshParts();
  }
}

/** Where the button he pressed is, in the page. */
function pressed(): From {
  const node = document.querySelector<HTMLElement>("[data-details-play], .game-details .is-focused, .game-details [data-focused='true']") ?? document.activeElement;
  const box = node instanceof HTMLElement && node !== document.body ? node.getBoundingClientRect() : null;
  return box && box.width ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : null;
}

/** True: start the game. Reading its programs may never hold a game up: after a second and a half it starts. */
export async function partsBeforePlay(game: Game): Promise<boolean> {
  if (!isTauri) return true;
  const slow = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1500));
  const found = await Promise.race([core<Part[]>("parts_for_game", { id: game.id }).catch(() => null), slow]);
  const parts = toAsk(found ?? [], eternalSettings().partsPlayAnyway[game.id]);
  if (!parts.length) return true;
  const from = pressed();
  const play = await new Promise<boolean>((resolve) => {
    useParts.getState().asked?.answer(false); // an earlier question starts nothing
    useParts.setState({ asked: { id: game.id, game: game.name, parts, from, answer: resolve } });
  });
  useParts.setState({ asked: null });
  coreLog("info", `[core:parts] before ${game.id}: ${parts.map((part) => part.id).join(", ")} missing, ${play ? "starts" : "doesn't start"}`);
  return play;
}

/** "Play anyway" is remembered for these parts of this game. */
export function rememberAnyway(gameId: string, parts: readonly Part[]) {
  const now = eternalSettings().partsPlayAnyway;
  void setEternal({ partsPlayAnyway: { ...now, [gameId]: playedAnyway(now[gameId], parts) } });
}
