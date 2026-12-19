// Core marks or Aster's? Core's by default; Settings › General › Aster mode brings Aster's own marks back
// (its «a», the eye, its Activities pill, the yellow point of light). Read by the small hooks in Aster's files.
import { useSyncExternalStore } from "react";
import { useStore } from "../../store";
import { ETERNAL_DEFAULTS } from "../settings";

const asterMode = (state: ReturnType<typeof useStore.getState>) =>
  state.settings?.aster?.eternal?.asterMode ?? ETERNAL_DEFAULTS.asterMode;

/** Aster's yellow point of light as the accent in Aster mode, while no accent has been chosen in Settings. */
export const ASTER_YELLOW = "#FFCF12";
export function asterModeAccent(state: ReturnType<typeof useStore.getState>): string | undefined {
  return asterMode(state) ? ASTER_YELLOW : undefined;
}

/** True while Core's marks are shown (Aster mode off). */
export function useCoreMarks(): boolean {
  return !useStore(asterMode);
}

/** The same, outside React. */
export function coreMarksOn(): boolean {
  return !asterMode(useStore.getState());
}

// Reduced motion, as Aster reads it (Windows' animation setting through the browser's media query).
const MOTION_QUERY = "(prefers-reduced-motion: reduce)";
function subscribeMotion(notify: () => void) {
  const media = matchMedia(MOTION_QUERY);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}
export function useReducedMotionSetting(): boolean {
  return useSyncExternalStore(subscribeMotion, () => matchMedia(MOTION_QUERY).matches, () => false);
}
