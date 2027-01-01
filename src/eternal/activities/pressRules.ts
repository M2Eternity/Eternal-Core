// Core 4.1.0 (his 4.0.1 tour 8; board M41Activities, version A): what one R3 press does, and where the menu hangs. Pure (no
// value imports), so pressRules.test.mjs runs it.
//
// "The menu came back instead of closing" (four times in his video): with the menu open, 4.0.1 waited for the release, and a
// press let go between 0.42 s and 0.6 s counted as neither a tap nor a hold, so it closed nothing ("held r3 cancelled, let go
// after a tap but before the end (after 461 ms of 600)" in his log). Meanwhile the press dip threw the menu off the screen, and
// it came back when the dip ended. Now every press acts as it goes down, opening and closing; a hold still opens all activities.

/** Two R3 presses closer than this are one press that came in twice (a pad and its virtual twin), never a thumb. */
export const ECHO_MS = 90;

export type R3Means = "open" | "close" | "echo";
/** What this press does: `open` is whether the menu is out (not already closing), `sinceLast` the ms since the last R3. */
export function r3Means(open: boolean, sinceLast: number): R3Means {
  if (sinceLast < ECHO_MS) return "echo";
  return open ? "close" : "open";
}

type Box = { left: number; right: number; top: number; bottom: number };
/** The log line for one press: what it did, why, and how far under the clock the menu sits. */
export function pressLine(what: "open" | "close", why: string, menu?: Box | null, clock?: Box | null): string {
  const line = `${what} (${why})`;
  if (!menu || !clock) return line;
  const round = Math.round;
  return `${line}, menu at ${round(menu.left)}..${round(menu.right)}, ${round(menu.top)}; ${round(menu.top - clock.bottom)} px under the clock`;
}
