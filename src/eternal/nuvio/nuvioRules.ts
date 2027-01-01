// Core 4.1.0 (M41Nuvio, motion in M41Motion3): the setup's own rules. Pure.
import type { CinemaAccountEntry } from "../../asterApi";

export type Step = "sign-in" | "profile" | "bring";
export const STEPS: Step[] = ["sign-in", "profile", "bring"];
/** Where the setup starts: at the first thing not done yet. */
export const firstStep = (status: { signedIn: boolean; profile: unknown; settled: boolean }): Step | "done" =>
  !status.signedIn ? "sign-in" : !status.profile ? "profile" : !status.settled ? "bring" : "done";

const half = (entry: CinemaAccountEntry) => (entry.position ?? 0) > 0 && (entry.duration ?? 0) > 0;
const usable = (entry: CinemaAccountEntry) => entry.type === "movie" || entry.type === "series";
const when = (entry: CinemaAccountEntry) => Date.parse(entry.lastWatched ?? "") || 0;

/** What he has at Stremio, counted before anything is asked; the three pictures are the last he watched. */
export function whatIsThere(list: CinemaAccountEntry[], addons: number) {
  const titles = list.filter(usable);
  const places = titles.filter(half).sort((a, b) => when(b) - when(a));
  return { library: titles.filter((entry) => entry.saved).length, half: places.length, addons,
    pictures: places.filter((entry) => entry.poster).slice(0, 3).map((entry) => ({ id: entry.id, name: entry.name, poster: entry.poster!, share: Math.min(1, entry.position! / entry.duration!) })) };
}
/** The list as Rust takes it (nuvio_book.rs `FromStremio`). */
export const toBring = (list: CinemaAccountEntry[]) => list.filter(usable).map((entry) => ({ id: entry.id, type: entry.type, name: entry.name, poster: entry.poster, saved: entry.saved,
  videoId: entry.videoId, position: entry.position, duration: entry.duration, watchedMs: when(entry) || undefined }));

/** How far one of `count` posters has crossed, 0 to 1, when `done` of `total` are over: one after the other, each half
 *  way into the next. */
export function crossed(index: number, count: number, done: number, total: number): number {
  if (total <= 0) return 1;
  const share = Math.min(1, done / total), span = 2 / (count + 1);
  return Math.max(0, Math.min(1, (share - index * span / 2) / span));
}

/** Health's one line while Nuvio is away: nothing stops, and it says so. */
export function awayLine(status: { on: boolean; awaySince: number | null; again: boolean; waiting: number }, clock: (ms: number) => string): { title: string; detail: string; vars: Record<string, string> } | null {
  if (!status.on) return null;
  if (status.again) return { title: "Nuvio needs you to sign in again", detail: "Everything still plays from the copy on this PC. Your place goes up once you have.", vars: {} };
  if (status.awaySince == null) return null;
  return { title: "Nuvio isn't answering", detail: status.waiting ? "Everything still plays from the copy on this PC. Your place goes up as soon as it's back. Since {time}."
    : "Everything still plays from the copy on this PC. Since {time}.", vars: { time: clock(status.awaySince) } };
}

export const initial = (name: string) => [...name.trim()][0]?.toUpperCase() ?? "?";
/** A colour from the account, or Core's own. */
export const faceColour = (hex: string | null | undefined) => /^#[0-9a-f]{6}$/i.test(hex ?? "") ? hex! : "#E0314A";
