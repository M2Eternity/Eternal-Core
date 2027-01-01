// Core marks or Aster's? Core's by default; Settings › General › Aster mode brings Aster's own look back (its Activities
// pill, the yellow point of light; its «a» and its eye until 4.1.0). Read by the small hooks in Aster's files.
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

/** Core 4.1.0 (Aster's license, NOTICE.md 4: "a changed version that is shared needs a name and a logo of its own"): the logo is
 *  always Core's. Aster mode brings back Aster's look and ways, never its logo. The places that draw it ask these. */
export const useCoreLogo = (): boolean => true;
export const coreLogoOn = (): boolean => true;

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
