// Press and hold for the shell's own buttons (Core 2.0.0, T15Controls): L3 (Orbit, hold Home), R3 (Activities, hold
// its page) and Y (search, hold to talk to Jarvis). Unlike ../hold.tsx, which needs the screen to own the press, this
// reads how long the pad button has been down straight from input.ts, so it works from a pass-through layer over any
// screen. A key on the keyboard has no hold: it taps.
import { useEffect, useRef } from "react";
import { coreHeldMs, type Action, type Handler } from "../../input";

type Origin = Parameters<Handler>[3];
export const SHELL_HOLD_MS = 600;
/** Let go after this and before the hold fires, and nothing happens (a press that changed its mind). */
const TAP_LIMIT_MS = 420;

const watching = new Map<Action, number>();

/** Starts watching a press of `action`: `tap` when it's let go quickly, `hold` once it's held `ms`. */
export function pressOrHold(action: Action, origin: Origin, handlers: { tap: () => void; hold: () => void; ms?: number; onStart?: () => void }) {
  if (origin === "interface") { handlers.tap(); return; }
  if (watching.has(action)) return;
  const ms = handlers.ms ?? SHELL_HOLD_MS;
  const started = performance.now();
  let fired = false;
  handlers.onStart?.();
  const timer = window.setInterval(() => {
    const held = coreHeldMs(action);
    // The first tick can come before input.ts has recorded the press.
    if (held === 0 && performance.now() - started < 50) return;
    if (held <= 0) {
      window.clearInterval(timer);
      watching.delete(action);
      if (!fired && held === 0 && performance.now() - started <= TAP_LIMIT_MS) handlers.tap();
      return;
    }
    if (!fired && held >= ms) { fired = true; handlers.hold(); }
  }, 30);
  watching.set(action, timer);
}

/** For a screen that owns its button (the Control Center's widgets): calls `onHold` once while `action` has been held
 *  `ms`, and nothing on a tap. The screen's own press handling still decides what a tap does. */
export function useActionHold(action: Action, onHold: () => void, active: boolean, ms = SHELL_HOLD_MS) {
  const latest = useRef(onHold);
  latest.current = onHold;
  useEffect(() => {
    if (!active) return;
    let fired = false;
    const timer = window.setInterval(() => {
      const held = coreHeldMs(action);
      if (held <= 0) { fired = false; return; }
      if (!fired && held >= ms) { fired = true; latest.current(); }
    }, 40);
    return () => window.clearInterval(timer);
  }, [action, active, ms]);
}
