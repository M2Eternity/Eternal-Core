// Core 4.1.0 (his 4.0.1 tour, item 28: "the monitor slows the TV"): what the main window sends the monitor, in parts.
// Once a second Core worked out everything the monitor shows again, from the whole library, and sent each page's data whole
// when any bit of it had moved. Now each piece is worked out again only when something it's made from changed, and only the
// parts that differ travel; the monitor's window puts them into what it already has. Pure: node tests and the measurement
// (feedCost.test.mjs) run this file.

/** A piece of the feed: made once, and again only when one of its ingredients is another value (compared as they are). */
export function remembered<A extends readonly unknown[], R>(make: (...from: A) => R): (...from: A) => R {
  let last: A | null = null;
  let value: R;
  return (...from) => {
    if (last && last.length === from.length && last.every((item, at) => Object.is(item, from[at]))) return value;
    value = make(...from);
    last = from;
    return value;
  };
}

/** The mark of a message that holds only the parts that changed. */
const PART = "__changed";
type Parts = Record<string, unknown>;

/** One channel to the monitor: the first message is whole, later ones only carry the parts that changed, and nothing goes out
 *  when none did. `reset` after the monitor's window starts again: the next message is whole. */
export function partSender(emit: (message: unknown) => void) {
  let held: Parts | null = null;
  let texts: Record<string, string> = {};
  return {
    push(next: Parts): boolean {
      const changed: Parts = {};
      let any = false;
      for (const key of Object.keys(next)) {
        const value = next[key] ?? null;
        if (held && Object.is(held[key], value)) continue; // the same object as last time: nothing to compare
        const text = JSON.stringify(value);
        if (held && texts[key] === text) continue;
        texts[key] = text;
        changed[key] = value;
        any = true;
      }
      const first = !held;
      held = {};
      for (const key of Object.keys(next)) held[key] = next[key] ?? null;
      if (!any && !first) return false;
      emit(first ? next : { [PART]: changed });
      return true;
    },
    reset() { held = null; texts = {}; },
  };
}

/** The monitor's side: what it has, with a message put into it. A part that comes before anything whole is left (the window
 *  has just said it listens, and the whole is on its way). */
export function withParts<T>(has: T | null, message: unknown): T | null {
  const changed = message && typeof message === "object" ? (message as Parts)[PART] : undefined;
  if (changed === undefined) return (message ?? null) as T | null;
  return has && typeof has === "object" ? { ...has, ...(changed as Parts) } : has;
}

/** While he moves on the TV the monitor waits for him, this long at most. */
export const MOVING_WAIT_MS = 3000;
export const waitsForHim = (moving: boolean, sentAt: number, now: number) => moving && now - sentAt < MOVING_WAIT_MS;
