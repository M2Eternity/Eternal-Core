// Core 4.1.0 (drawing 109 M41Pip, review item 23): the hand-over from the big picture to the small window, as pure rules
// (pipHandover.test.mjs). Over a game the film in Core's window plays on while the small window loads it, held at a second a
// little ahead; Windows shrinks the big picture into the corner meanwhile (Rust pip_stage.rs). When the film gets to that
// second and the small window has its first frame, they swap: one stops, the other starts, at the same second.
// Leaf file: no imports.

/** How far ahead of the film the small window waits, in seconds: about what a player needs for its first frame. */
export const LEAD_S = 1.2;
/** How long the big picture takes to shrink into the corner. */
export const SHRINK_MS = 460;
/** A place this close needs no seek (a seek costs a moment). */
export const CLOSE_S = 0.25;

/** Where the small window loads the film: a little ahead, never past the end. */
export function holdAt(at: number, duration: number): number {
  const ahead = at + LEAD_S;
  return duration > 0 ? Math.max(0, Math.min(ahead, duration - 1)) : ahead;
}

/** What to do now that the small window is ready at `held` and the film is at `film`: wait so many ms, or go (and where to,
 *  when the film is already past it; undefined: it is where it should be). */
export function swapPlan(film: number, held: number): { wait: number } | { go: true; at?: number } {
  const ahead = held - film;
  if (ahead > 0.02) return { wait: Math.min(1500, Math.round(ahead * 1000)) };
  return Math.abs(ahead) > CLOSE_S ? { go: true, at: film } : { go: true };
}

/** What Core says when YouTube won't show the video in the small window (drawing 109, top right), and why: YouTube wants its
 *  check, it won't play this one here, or nothing has played 14 s after its page opened. */
export type Refusal = "check" | "unplayable" | "silent";
export function youtubeRefusal(said: string | null, waited: number, time: readonly [number, number, boolean] | null): Refusal | null {
  if (time && time[0] > 0.5) return null; // it plays
  if (said === "check" || said === "unplayable") return said;
  return waited >= 14_000 ? "silent" : null;
}
export const refusalTitle = (why: Refusal) => why === "check" ? "YouTube wants a quick check" : why === "unplayable" ? "YouTube won't show it here" : "YouTube isn't showing it";

/** After his check on the full page the video shrinks again by itself: once it has played there a moment, once only, and only
 *  for ten minutes after Core opened the page. */
export const mayShrinkAgain = (openedAt: number, now: number) => now - openedAt < 10 * 60_000;
