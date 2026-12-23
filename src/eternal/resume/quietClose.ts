// Core 2.5.0 (2.4.0 tour: "no warp if closing suspended game, a different notification would work better"): a suspended
// game that closes fully has no window in front to hide, and Warp's cover played unseen under the Control Center. Now:
// no Warp for it (motion/warp.tsx asks `quietClose`), its card dims and slides out of the list (`useLeaving`), and one
// notice under the clock with its cover says "<Game> closed · 4.7 GB freed" (resume/api.ts `closeGame`).
// A leaf with no imports but zustand, so the node tests read it as it is.
import { create } from "zustand";

/** How long the card takes to dim and slide out before the game is let go (none with reduced motion). */
export const LEAVE_MS = 280;

const quiet = new Set<string>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export const useLeaving = create<{ ids: readonly string[] }>(() => ({ ids: [] }));

/** The close of a suspended game starts: no Warp, the card leaves. Ends by itself after 30 s if nothing ends it. */
export function beginQuietClose(id: string) {
  quiet.add(id);
  useLeaving.setState((state) => ({ ids: [...state.ids.filter((known) => known !== id), id] }));
  const old = timers.get(id);
  if (old) clearTimeout(old);
  timers.set(id, setTimeout(() => endQuietClose(id), 30_000));
}

export function endQuietClose(id: string) {
  quiet.delete(id);
  const timer = timers.get(id);
  if (timer) clearTimeout(timer);
  timers.delete(id);
  useLeaving.setState((state) => ({ ids: state.ids.filter((known) => known !== id) }));
}

/** Warp leaves this close alone: the game was suspended, nothing of it is on screen. */
export function quietClose(id: string): boolean { return quiet.has(id); }

/** The card of a suspended game that is closing: it dims and slides out. */
export function useIsLeaving(id: string | null | undefined): boolean {
  return useLeaving((state) => !!id && state.ids.includes(id));
}

/** Whole megabytes freed, for the log. */
export function freedMegabytes(bytes: number): number {
  return Number.isFinite(bytes) && bytes > 0 ? Math.round(bytes / 1024 ** 2) : 0;
}

/** The log line (aster.log): "quick resume: closed Red Dead Redemption fully (was suspended, 4813 MB freed)". */
export function closedLogLine(name: string, bytes: number): string {
  return `[core] quick resume: closed ${name} fully (was suspended, ${freedMegabytes(bytes)} MB freed)`;
}
