// Core 2.3.0 (the control rules: "where nothing focused has pages, the right stick scrolls the page"): the right stick
// scrolls a page's own scroll box while the page is in front, without moving the focus. Read every frame from input.ts's
// right stick, like Aster's update notes (components/AsterUpdates.tsx). Dead zone .2, strength^1.4, about 150 rem/s at
// full tilt. A D-pad press afterwards brings the focused item back into view through the page's useScrollFocus.
import { useEffect, type RefObject } from "react";
import { currentRightStick, topPriority } from "../../input";

const DEAD = .2;

/** Pure: how far to scroll this frame (px) for a stick value `y`, `seconds` since the last frame and a rem of `rem` px. */
export function stickScrollStep(y: number, seconds: number, rem: number): number {
  if (Math.abs(y) <= DEAD) return 0;
  const strength = ((Math.abs(y) - DEAD) / (1 - DEAD)) ** 1.4 * Math.sign(y);
  return strength * Math.min(.05, seconds) * 150 * rem;
}

/** Scrolls `box` with the right stick while `active` and the page's input layer (`priority`) is the top one. */
export function useStickScroll(box: RefObject<HTMLElement | null>, active: boolean, priority: number) {
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    let last = performance.now();
    const rem = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const tick = (now: number) => {
      const seconds = (now - last) / 1000;
      last = now;
      const element = box.current;
      if (element && topPriority() <= priority) {
        const step = stickScrollStep(currentRightStick().y, seconds, rem());
        if (step) element.scrollBy({ top: step, behavior: "instant" });
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [box, active, priority]);
}
