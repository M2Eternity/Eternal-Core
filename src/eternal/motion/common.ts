// Core 1.4.0 (motion): what every moving piece of this slice checks. Boot, sleep, the screensaver, Warp, the
// switcher's flick and Canon Events all go still with Reduce Motion (Windows' animation setting) and rest while a
// game or video is in front (shell/hold.ts); Aster mode brings Aster's own screens back.
import { useCoreMarks, useReducedMotionSetting } from "../shell/marks";
import { useAnimationsHeld } from "../shell/hold";

export { useCoreMarks, useReducedMotionSetting };
export { animationsHeld, useAnimationsHeld } from "../shell/hold";
export { coreMarksOn } from "../shell/marks";

/** Reduce Motion, read once outside React. */
export const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** True while the moving pieces should be stills: Reduce Motion, or a game or video in front. */
export function useMotionStill(): boolean {
  const reduced = useReducedMotionSetting();
  const held = useAnimationsHeld();
  return reduced || held;
}

export const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/** The top bar's orb on screen (Core's logo), where boot lands and sleep starts. */
export function topBarOrbRect(): DOMRect | null {
  const node = document.querySelector<SVGSVGElement>(".core-brand .core-brand-orb");
  const rect = node?.getBoundingClientRect();
  return rect && rect.width > 4 && rect.height > 4 ? rect : null;
}

/** 1 rem in px (Core's html font size: min(.8333vw, 1.4815vh), 16 px at 1080p). */
export const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
