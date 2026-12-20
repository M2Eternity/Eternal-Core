// When Core's moving pieces rest (1.3.0 fix): the starfield and the living orb stop only while a game's window
// is actually in front of Core, or a video plays, or the window is hidden. Before 1.3.0 they stopped whenever
// a tracked program was running at all (a launcher, a game left in the background), so they froze in front of
// you. Each time a pause starts, Core's log says what caused it.
import { useEffect } from "react";
import { create } from "zustand";
import { api, isTauri } from "../../api";
import { gamesRunning, useStore } from "../../store";
import { core } from "../coreApi";
import { isToolExe, isToolId } from "../utilities";

type Hold = {
  /** The tracked game whose window is in front (its program's name), or null. */
  game: string | null;
  /** A film or episode plays in Core's player (reported by the starfield, which knows the player). */
  video: boolean;
  hidden: boolean;
};

export const useCoreHold = create<Hold>(() => ({ game: null, video: false, hidden: typeof document !== "undefined" && document.hidden }));

const youtubeInFront = (state: ReturnType<typeof useStore.getState>) => state.youtubeSiteOpen && !state.youtubeSiteBackground;

/** Why the animations rest right now, or null while they run. */
function reason(): string | null {
  const hold = useCoreHold.getState();
  if (hold.game) return hold.game;
  if (hold.video) return "video (Core's player)";
  if (youtubeInFront(useStore.getState())) return "video (YouTube)";
  if (hold.hidden) return "Core's window is hidden";
  return null;
}

/** True while the animations rest. */
export const animationsHeld = () => reason() !== null;
export function useAnimationsHeld(): boolean {
  const hold = useCoreHold();
  const youtube = useStore(youtubeInFront);
  return !!hold.game || hold.video || youtube || hold.hidden;
}

/** The starfield knows the player: it reports whether a video plays. */
export function useReportVideo(playing: boolean) {
  useEffect(() => { if (useCoreHold.getState().video !== playing) useCoreHold.setState({ video: playing }); }, [playing]);
}

const POLL_MS = 1500;
let last: string | null = null;
let lastTool: string | null = null;

function apply() {
  const now = reason();
  document.documentElement.classList.toggle("core-anim-hold", now !== null);
  if (now && now !== last) api.log("info", `[core] animations paused: ${now}`);
  else if (!now && last) api.log("info", "[core] animations resumed");
  last = now;
}

/** Started once with the shell: asks Rust which window is in front only while a tracked program runs. */
export function watchHold() {
  let timer = 0;
  const running = () => {
    const state = useStore.getState();
    return gamesRunning(state).length > 0 || state.watching;
  };
  const ask = async () => {
    timer = 0;
    if (!running() || !isTauri) {
      if (useCoreHold.getState().game) useCoreHold.setState({ game: null });
      return;
    }
    try {
      const front = await core<{ name: string; id?: string | null } | string | null>("animation_hold");
      const name = typeof front === "string" ? front : front?.name ?? null;
      const id = typeof front === "string" ? null : front?.id ?? null;
      // 1.4.0: a tool in front (Lossless Scaling, Steam, a launcher) never pauses them (utilities.ts).
      const tool = isToolExe(name) || (!!id && isToolId(id, useStore.getState().games));
      const game = tool ? null : name;
      if (tool && name && name !== lastTool) api.log("info", `[core] animations keep running: ${name} in front is a tool`);
      lastTool = tool ? name : null;
      if (useCoreHold.getState().game !== game) useCoreHold.setState({ game });
    } catch { /* an older build or a busy moment: ask again */ }
    if (running() && !timer) timer = window.setTimeout(ask, POLL_MS);
  };
  const kick = () => { if (!timer) timer = window.setTimeout(ask, 0); };
  useStore.subscribe((state, previous) => {
    if (state.running !== previous.running || state.watching !== previous.watching || state.games !== previous.games) kick();
    if (youtubeInFront(state) !== youtubeInFront(previous)) apply();
  });
  useCoreHold.subscribe(apply);
  document.addEventListener("visibilitychange", () => {
    useCoreHold.setState({ hidden: document.hidden });
    kick();
  });
  window.addEventListener("focus", kick);
  window.addEventListener("blur", kick);
  kick();
  apply();
}
