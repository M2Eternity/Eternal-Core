// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** With Steam running, its Desktop layout sends a key, a click or the wheel for the same press of a Steam
 *  Controller that Aster reads itself. Either one may arrive first, a few milliseconds apart. */
export const PAD_KEY_ECHO_MS = 60;
/** How much further a trigger goes before it counts as moving: 1/64 of its way, more than it wavers at rest. */
const PULL_STEP = 512;
/** A trigger this far in is held. */
const PULLED = 4_096;
/** Below these bits are the buttons, above them the directions of the left stick (sampleSteamController in input.ts). */
const DIRECTIONS = 20;

export function createPadEcho(windowMs = PAD_KEY_ECHO_MS) {
  let pressedAt = -Infinity;
  let down = 0;
  let pulled: number[] = [];
  const keys = new Map<string, number>();
  const near = (before: number, at: number) => at >= before && at - before <= windowMs;
  return {
    /** Everything the Steam Controller holds now, one bit each, and how far its triggers are pulled. Steam
     *  clicks at a depth of its own, so a trigger is a press for as long as it goes further in. */
    sample(held: number, at: number, pulls: readonly number[] = []) {
      if (held & ~down) pressedAt = at;
      down = held;
      pulled = pulls.map((pull, index) => {
        const before = pulled[index] ?? 0;
        if (pull < before + PULL_STEP) return Math.min(pull, before);
        pressedAt = at;
        return pull;
      });
    },
    /** A key or a click that comes with a press of the Steam Controller. Only right after it: a pad left
     *  with a button held down must not silence the keyboard and the mouse. `sentAt` is the event's own
     *  time: a page busy opening something hands it over late. */
    repeats: (at: number, sentAt = at) => near(pressedAt, at) || Math.abs(sentAt - pressedAt) <= windowMs,
    /** The wheel goes on turning while a trigger or a stick that scrolls is held; a button held down turns nothing. */
    turns: (at: number) => down >>> DIRECTIONS !== 0 || pulled.some((pull) => pull > PULLED) || near(pressedAt, at),
    /** A key went through: the pad's own press for the same action may still be on its way. */
    key(action: string, at: number) { keys.set(action, at); },
    /** The pad's press for an action whose key was just handled. Counts once. `sentAt` is when the pad was
     *  read, which a busy page learns late as well. */
    pressRepeats(action: string, at: number, sentAt = at) {
      const before = keys.get(action);
      keys.delete(action);
      return before !== undefined && (near(before, at) || Math.abs(sentAt - before) <= windowMs);
    },
  };
}
