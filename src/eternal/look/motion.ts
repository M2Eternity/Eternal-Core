// Core 3.0.0, one motion system (review item M3): the same four speeds and three curves as motion.css, for
import type React from "react";
// code that animates from TypeScript (Web Animations, motion/react, timers that wait for a move to end).
// Built on Aster's tokens: src/design/tokens.css (curves) and src/motion.ts (springs stay Aster's).

/** The four speeds, in ms. Page entry keeps Aster's 360 ms (screenEntryDuration in src/motion.ts). */
export const DUR = {
  /** Press, colour, the focus ring fading in. */
  fast: 120,
  /** Fades, exits, a tab crossfade, a sheet closing. */
  base: 200,
  /** Anything that travels: sheets opening, the drop, focus glide, tab folds, tile to page. */
  move: 320,
  /** Notices settling, logo moments. */
  slow: 600,
} as const;
export type MotionSpeed = keyof typeof DUR;

/** Aster's three curves (tokens.css --ui-ease-out / -standard / -in), as cubic-bezier numbers. */
export const CURVE = {
  out: [0.16, 1, 0.3, 1],
  std: [0.2, 0.8, 0.2, 1],
  in: [0.4, 0, 1, 1],
} as const;
export type MotionCurve = keyof typeof CURVE;

/** The same curves as CSS strings, for element.animate() and inline styles. */
export const EASE: Record<MotionCurve, string> = {
  out: "cubic-bezier(.16, 1, .3, 1)",
  std: "cubic-bezier(.2, .8, .2, 1)",
  in: "cubic-bezier(.4, 0, 1, 1)",
};

/** CSS variable names, matching motion.css. */
export const DUR_VAR: Record<MotionSpeed, string> = {
  fast: "var(--core-dur-1, 120ms)",
  base: "var(--core-dur-2, 200ms)",
  move: "var(--core-dur-3, 320ms)",
  slow: "var(--core-dur-4, 600ms)",
};
export const EASE_VAR: Record<MotionCurve, string> = {
  out: "var(--core-ease-out, cubic-bezier(.16, 1, .3, 1))",
  std: "var(--core-ease-std, cubic-bezier(.2, .8, .2, 1))",
  in: "var(--core-ease-in, cubic-bezier(.4, 0, 1, 1))",
};

const MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** Windows' animation setting, as Aster reads it (shell/marks.ts uses the same query). */
export function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia(MOTION_QUERY).matches;
}

/** A speed in ms. Under Reduce Motion the speeds stay (motion.css drops travel, not time): pass `reduced`
 *  where a move that only travels should instead be a short fade, and it plays at the fast speed. */
export function durMs(speed: MotionSpeed, travelOnly = false, reduced = reducedMotion()): number {
  return travelOnly && reduced ? DUR.fast : DUR[speed];
}

/** A CSS transition list on the tokens, transform and opacity only: coreTransition(["transform", "opacity"], "move"). */
export function coreTransition(props: readonly ("transform" | "opacity")[], speed: MotionSpeed, curve: MotionCurve = "out"): string {
  return props.map((p) => `${p} ${DUR_VAR[speed]} ${EASE_VAR[curve]}`).join(", ");
}

/** Web Animations timing on the tokens. */
export function coreTiming(speed: MotionSpeed, curve: MotionCurve = "out", extra: KeyframeAnimationOptions = {}): KeyframeAnimationOptions {
  return { duration: DUR[speed], easing: EASE[curve], ...extra };
}

/** A bar's fill as a CSS variable (0 to 1), drawn with transform in CSS instead of width (M3: bars use
 *  scaleX or translateX, never width, so a moving bar never re-lays out the page). */
export function fillStyle(fraction: number): React.CSSProperties {
  const f = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
  return { ["--core-fill" as string]: f } as React.CSSProperties;
}

/** The four speeds in seconds, for motion/react transitions. */
export const SEC = { fast: 0.12, base: 0.2, move: 0.32, slow: 0.6 } as const;
