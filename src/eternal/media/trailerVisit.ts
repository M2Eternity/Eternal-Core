// Core 4.1.0 (4.0.1 tour, item 40: "Stremio's big trailer failed each time it was tried"): after one trailer that didn't
// play, Stremio's top keeps each title's picture until he leaves Stremio; the next visit tries again.
import { api, isTauri } from "../../api";
import { useStore } from "../../store";
import { create } from "zustand";
import { afterFailure, afterView } from "./trailerVisitRules";

export const useTrailerVisit = create<{ failed: boolean }>(() => ({ failed: false }));

export function trailerFailedOnce(why: string) {
  const before = useTrailerVisit.getState();
  const next = afterFailure(before);
  if (next === before) return;
  useTrailerVisit.setState(next);
  if (isTauri) void api.log("info", `[core:media] Stremio's trailer didn't play (${why}); the picture stays until the next visit`);
}

useStore.subscribe((now, was) => {
  if (now.view === was.view) return;
  const before = useTrailerVisit.getState();
  const next = afterView(before, now.view);
  if (next !== before) useTrailerVisit.setState(next);
});
