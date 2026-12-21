// Quick Resume as the Control Center sees it (Core 2.1.0). The engine (suspending a game's process, paging its memory
// out, waking it again) is build/2.1-resume's, in src/eternal/resume/api.ts, with this contract:
//
//   useSuspendedGames(): { id, title, suspendedAt, memoryBytes }[]
//   resumeGame(id)                       wake a suspended game and bring it to the front
//   suspendGame(id)                      suspend a running game
//   closeGame(id, { fully: boolean })    close a game: fully ends it (suspended or running)
//   canSuspend(id): { ok, reason? }      whether Core may suspend it (anti-cheat, online, admin…); may be a promise
//   setNeverSuspend(id, on)              a game that always closes fully
//
// That file may not exist on a branch without the engine, so it is loaded lazily through import.meta.glob (an empty
// match is simply no module); every caller here falls back to plain launch and close when it is missing.
import { useEffect, useState } from "react";
import { create } from "zustand";
import { t } from "../../i18n";
import { closeRunning, launchFromDetails, resumeGameWindow, toast, useStore } from "../../store";
import type { Game } from "../../types";

export type SuspendedGame = { id: string; title: string; suspendedAt: number; memoryBytes: number };
type Verdict = { ok: boolean; reason?: string };
type ResumeApi = {
  useSuspendedGames: () => SuspendedGame[];
  resumeGame: (id: string) => unknown;
  suspendGame: (id: string) => unknown;
  closeGame: (id: string, options: { fully: boolean }) => unknown;
  canSuspend: (id: string) => Verdict | Promise<Verdict>;
  setNeverSuspend: (id: string, on: boolean) => unknown;
};

const modules = import.meta.glob("../resume/api.ts");
const loader = modules["../resume/api.ts"] as (() => Promise<Partial<ResumeApi>>) | undefined;

const useApi = create<{ api: ResumeApi | null; tried: boolean }>(() => ({ api: null, tried: false }));
let loading: Promise<ResumeApi | null> | null = null;

function loadApi(): Promise<ResumeApi | null> {
  if (loading) return loading;
  loading = (loader ? loader() : Promise.resolve(null)).then((mod) => {
    const api = mod && typeof mod.resumeGame === "function" && typeof mod.useSuspendedGames === "function" ? mod as ResumeApi : null;
    useApi.setState({ api, tried: true });
    if (!api && loader) console.warn("[core] quick resume: src/eternal/resume/api.ts has no usable exports");
    return api;
  }, (error) => {
    console.warn("[core] quick resume: engine not loaded", error);
    useApi.setState({ api: null, tried: true });
    return null;
  });
  return loading;
}

/** The engine, once loaded (null when this build has none). */
export function useResumeApi(): ResumeApi | null {
  const api = useApi((state) => state.api);
  useEffect(() => { void loadApi(); }, []);
  return api;
}

/** Whether this build has Quick Resume's engine at all. */
export const resumeAvailable = () => !!loader;

// The engine's own hook can only be called once its module is here, so a small feeder component calls it and
// copies the list into a store everyone reads.
const useSuspendedStore = create<{ list: SuspendedGame[] }>(() => ({ list: [] }));
function Feeder({ hook }: { hook: () => SuspendedGame[] }) {
  const list = hook();
  useEffect(() => { useSuspendedStore.setState({ list: Array.isArray(list) ? list : [] }); }, [list]);
  return null;
}

/** Mount once where the suspended list is shown (the Quick Resume card, its extended view). */
export function SuspendedFeed() {
  const api = useResumeApi();
  return api ? <Feeder hook={api.useSuspendedGames} /> : null;
}

export const useSuspended = () => useSuspendedStore((state) => state.list);

/** A game's suspend verdict, read when shown (undefined while it's being asked). */
export function useCanSuspend(id: string | null | undefined): Verdict | undefined {
  const api = useResumeApi();
  const [verdict, setVerdict] = useState<Verdict | undefined>();
  useEffect(() => {
    setVerdict(undefined);
    if (!id) return;
    if (!api) { setVerdict({ ok: false, reason: loader ? undefined : t("Quick Resume isn't in this build") }); return; }
    let live = true;
    void Promise.resolve().then(() => api.canSuspend(id)).then((next) => { if (live) setVerdict(next ?? { ok: false }); },
      () => { if (live) setVerdict({ ok: false }); });
    return () => { live = false; };
  }, [api, id]);
  return verdict;
}

/** Plays a game from the Control Center: wakes it when suspended, brings it forward when running, else starts it. */
export async function playOrResume(game: Game) {
  const state = useStore.getState();
  const api = await loadApi();
  const suspended = useSuspendedStore.getState().list.some((entry) => entry.id === game.id);
  if (api && suspended) { await Promise.resolve(api.resumeGame(game.id)); return; }
  if (state.running.some((entry) => entry.id === game.id)) { await resumeGameWindow(game.id); return; }
  useStore.setState({ detailsId: game.id, selectedId: game.id });
  await launchFromDetails(game);
}

/**
 * Close game (the Control Center's bottom row, Now Playing's button): suspends the game when Core may, else says
 * why and closes it fully. Without the engine it closes as before.
 */
export async function closeOrSuspend(game: Game) {
  const api = await loadApi();
  if (!api) { await closeRunning(game.id); return; }
  let verdict: Verdict = { ok: false };
  try { verdict = await Promise.resolve(api.canSuspend(game.id)); } catch { /* treated as no */ }
  if (verdict?.ok) {
    try {
      await Promise.resolve(api.suspendGame(game.id));
      toast(t("{game} is suspended. Quick Resume will pick it up where you left off.", { game: game.name }), "good", "system", game.id);
      return;
    } catch (error) {
      console.warn("[core] quick resume: suspend failed, closing", error);
      toast(t("{game} wouldn't suspend, so it's closing fully.", { game: game.name }), "warn", "system", game.id);
    }
  } else {
    const reason = verdict?.reason?.trim();
    toast(reason ? t("{game} can't be suspended ({reason}), so it's closing fully.", { game: game.name, reason })
      : t("{game} can't be suspended, so it's closing fully.", { game: game.name }), "info", "system", game.id);
  }
  try { await Promise.resolve(api.closeGame(game.id, { fully: true })); } catch { await closeRunning(game.id); }
}

/** Suspend now (Now Playing's Suspend button). */
export async function suspendNow(game: Game) {
  const api = await loadApi();
  if (!api) { toast(t("Quick Resume isn't in this build"), "info"); return; }
  const verdict = await Promise.resolve(api.canSuspend(game.id)).catch(() => ({ ok: false } as Verdict));
  if (!verdict?.ok) {
    toast(verdict?.reason ? t("{game} can't be suspended: {reason}", { game: game.name, reason: verdict.reason })
      : t("{game} can't be suspended.", { game: game.name }), "info", "system", game.id);
    return;
  }
  await Promise.resolve(api.suspendGame(game.id));
  toast(t("{game} is suspended. Quick Resume will pick it up where you left off.", { game: game.name }), "good", "system", game.id);
}

/** Close fully, suspended or running (Quick Resume's Close game fully). */
export async function closeFully(game: Game) {
  const api = await loadApi();
  if (api) { await Promise.resolve(api.closeGame(game.id, { fully: true })); return; }
  await closeRunning(game.id);
}

/** Never suspend this game (a value button). Kept by the engine; mirrored here so the button shows it at once. */
const useNever = create<{ ids: Record<string, boolean> }>(() => ({ ids: {} }));
export const useNeverSuspend = (id: string) => useNever((state) => !!state.ids[id]);
export async function setNeverSuspend(id: string, on: boolean) {
  const api = await loadApi();
  useNever.setState((state) => ({ ids: { ...state.ids, [id]: on } }));
  if (api) await Promise.resolve(api.setNeverSuspend(id, on)).catch(() => toast(t("Could not save settings"), "warn"));
}
