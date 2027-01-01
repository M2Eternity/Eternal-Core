// Core 4.1.0 (drawing 116, board M41Picks, with drawing 46's late-night rule): what Jarvis picks to watch, pure
// (picksRules.test.mjs). Two places go to what he's begun, nearest its end first; the third is new, with one line of why.
// Nothing half done: all three are new, and one of them is always a surprise. Late at night only short ones. "Not for me"
// and what he dropped never come back. Something untouched for five weeks is asked about once.
import { QUIET_MS, titleKey, type Backlog, type Kind, type Seen, type SeenFilm, type SeenShow } from "./rules.ts";

export type NewTitle = { id: string; type: string; name: string; poster?: string; background?: string; genres?: readonly string[]; seconds: number | null;
  /** The row it came from, as its add-on names it ("Because you watched Dark"). */ row?: string; rating?: number };
export type Ended = { id: string; type: string; name: string; at: number; genres?: readonly string[] };
export type PickWhy = { kind: "left"; n: number } | { kind: "minutes"; n: number } | { kind: "fresh" } | { kind: "going" } | { kind: "because"; name: string } | { kind: "row"; row: string } | { kind: "surprise" } | { kind: "new" } | { kind: "watchlist" };
export type Pick = { key: string; kind: Kind; id: string; type: "movie" | "series"; name: string; started: boolean; surprise?: boolean; /** 0 to 1 */ part: number | null; why: PickWhy;
  seconds: number | null; videoId?: string; poster?: string; background?: string };

/** Half past eleven to five is late; from one he wants short ones. */
export const isLate = (hour: number) => hour >= 1 && hour < 5;
const SHORT_S = 35 * 60;

const leftSeconds = (film: SeenFilm) => film.seconds ? film.seconds * (1 - film.part) : 3600;
/** How much is left, in minutes: what "nearest the end" goes by. */
const showLeft = (show: SeenShow) => (show.left ?? 30) * ((show.seconds ?? 45 * 60) / 60);

/** What he's begun, nearest its end first. */
export function startedPicks(backlog: Pick_<Backlog, "entries" | "notForMe">, seen: Pick_<Seen, "shows" | "films">, now: number, late: boolean): Pick[] {
  const open = (key: string) => !["dropped", "waiting", "finished"].includes(backlog.entries[key]?.status ?? "") && !backlog.notForMe.includes(key);
  const said = (key: string) => backlog.entries[key]?.status === "playing";
  const out: (Pick & { left: number })[] = [];
  for (const show of seen.shows) {
    const key = titleKey("series", show.id);
    if (!open(key) || show.left === 0 || (show.last < now - QUIET_MS && !said(key))) continue;
    if (late && (show.seconds ?? 0) > SHORT_S) continue;
    out.push({ key, kind: "show", id: show.id, type: "series", name: show.name, started: true, part: show.on && show.of ? (show.on - 1) / show.of : null, left: showLeft(show),
      why: show.left !== null && show.left <= 3 ? { kind: "left", n: show.left } : show.fresh ? { kind: "fresh" } : show.left !== null ? { kind: "left", n: show.left } : { kind: "going" },
      seconds: show.seconds ?? null, videoId: show.videoId, poster: show.poster, background: show.background });
  }
  for (const film of seen.films) {
    const key = titleKey("movie", film.id);
    if (film.part <= 0 || !open(key) || (film.last < now - QUIET_MS && !said(key))) continue;
    const left = leftSeconds(film);
    if (late && left > SHORT_S) continue;
    out.push({ key, kind: "film", id: film.id, type: "movie", name: film.name, started: true, part: film.part, left: left / 60, why: { kind: "minutes", n: Math.max(1, Math.round(left / 60)) },
      seconds: film.seconds, poster: film.poster, background: film.background });
  }
  return out.sort((a, b) => a.left - b.left || a.name.localeCompare(b.name)).map(({ left: _left, ...pick }) => pick);
}
type Pick_<T, K extends keyof T> = { [P in K]: T[P] };

const BECAUSE = /^(?:because|since) you (?:watched|finished|liked|loved|saw)\s+(.+)$/i;
const plain = (name: string) => name.trim().toLowerCase();

/** New ones, best first: what's like the last things he finished counts most, then his add-ons' own "because" rows, then his
 *  watchlist. Finished ones weigh by how lately; what he dropped counts against its kind. */
export function newPicks(titles: readonly NewTitle[], ended: readonly Ended[], backlog: Pick_<Backlog, "entries" | "notForMe">, known: ReadonlySet<string>, now: number, late: boolean): Pick[] {
  const seen = new Set<string>();
  const droppedKinds = new Map<string, number>();
  const genresOf = new Map(titles.map((title) => [titleKey(title.type, title.id), title.genres ?? []]));
  for (const entry of Object.values(backlog.entries)) if (entry.status === "dropped") for (const genre of genresOf.get(entry.key) ?? []) droppedKinds.set(plain(genre), (droppedKinds.get(plain(genre)) ?? 0) + 1);
  const recent = [...ended].sort((a, b) => b.at - a.at).slice(0, 12);
  const scored: { pick: Pick; score: number; usual: boolean }[] = [];
  for (const title of titles) {
    const key = titleKey(title.type, title.id);
    if (seen.has(key) || known.has(key) || backlog.notForMe.includes(key) || ended.some((item) => item.id === title.id)) continue;
    if (["dropped", "finished", "playing"].includes(backlog.entries[key]?.status ?? "")) continue;
    if (late && !(title.seconds !== null && title.seconds <= SHORT_S)) continue;
    seen.add(key);
    const mine = new Set((title.genres ?? []).map(plain));
    let like: Ended | null = null, best = 0;
    for (const item of recent) {
      const shared = (item.genres ?? []).filter((genre) => mine.has(plain(genre))).length;
      const age = Math.max(.35, 1 - (now - item.at) / (180 * 86_400_000));
      const weight = shared * age * (item.type === title.type ? 1.15 : 1);
      if (weight > best) { best = weight; like = item; }
    }
    const row = BECAUSE.exec(title.row ?? "")?.[1]?.trim();
    const against = [...mine].reduce((sum, genre) => sum + (droppedKinds.get(genre) ?? 0), 0);
    const why: PickWhy = row ? { kind: "because", name: row } : like && best >= 1.3 ? { kind: "because", name: like.name } : title.row ? title.row === "watchlist" ? { kind: "watchlist" } : { kind: "row", row: title.row } : { kind: "new" };
    scored.push({ usual: !!row || best >= .9, score: best * 3 + (row ? 4 : 0) + (title.row === "watchlist" ? 2.5 : 0) + (title.rating ? (title.rating - 6) * .6 : 0) - against * 1.5,
      pick: { key, kind: title.type === "movie" ? "film" : "show", id: title.id, type: title.type === "movie" ? "movie" : "series", name: title.name, started: false, part: null, why, seconds: title.seconds, poster: title.poster, background: title.background } });
  }
  scored.sort((a, b) => b.score - a.score || a.pick.name.localeCompare(b.pick.name));
  // The surprise: the best of what isn't his usual, kept third from the top so three new ones always hold one.
  const surprise = scored.find((item) => !item.usual);
  const usual = scored.filter((item) => item !== surprise).map((item) => item.pick);
  return surprise ? [...usual.slice(0, 2), { ...surprise.pick, surprise: true, why: surprise.pick.why.kind === "watchlist" ? surprise.pick.why : { kind: "surprise" } }, ...usual.slice(2)] : usual;
}

/** The three: two begun and one new; fewer begun, more new; nothing begun, three new with one surprise. `sourced`: whether a
 *  good source is ready (undefined: not looked at yet); only titles without one are passed over. */
export function threePicks(started: readonly Pick[], fresh: readonly Pick[], sourced: (pick: Pick) => boolean | undefined): Pick[] {
  const good = (pick: Pick) => sourced(pick) !== false;
  const begun = started.filter(good).slice(0, 2);
  const ready = fresh.filter(good);
  const need = 3 - begun.length;
  const fill = need === 3 ? ready.slice(0, 3) : ready.filter((pick) => !pick.surprise || ready.length <= need).slice(0, need);
  const out = [...begun, ...fill];
  for (const pick of started.filter(good).slice(2)) if (out.length < 3) out.push(pick);
  return out;
}

/** The line at the top, in his voice. */
export function greeting(begun: number, late: boolean, any: boolean, unready = 0): { text: string; n?: number } {
  if (!any) return { text: "Nothing to offer just yet, sir." };
  if (late) return { text: "It's late, sir. Short ones." };
  // Begun, but none of it has a good source just now: said plainly, so the new ones aren't taken for "all done".
  if (!begun && unready) return { text: "What you've begun has no good source just now, sir." };
  if (!begun) return { text: "Nothing half done, sir. Well played." };
  return begun === 1 ? { text: "You have one on the go, sir." } : { text: "You have {n} on the go, sir.", n: begun };
}

/** One begun thing untouched for five weeks (and less than a year), asked about once. */
export function quietOne(backlog: Pick_<Backlog, "entries" | "asked">, seen: Pick_<Seen, "shows" | "films">, now: number): { key: string; kind: Kind; name: string; weeks: number; poster?: string; background?: string } | null {
  const all = [...seen.shows.filter((show) => show.left !== 0).map((show) => ({ key: titleKey("series", show.id), kind: "show" as const, name: show.name, last: show.last, poster: show.poster, background: show.background })),
    ...seen.films.filter((film) => film.part > 0).map((film) => ({ key: titleKey("movie", film.id), kind: "film" as const, name: film.name, last: film.last, poster: film.poster, background: film.background }))]
    .filter((item) => item.last > 0 && item.last < now - QUIET_MS && item.last > now - 365 * 86_400_000 && !backlog.asked.includes(`quiet:${item.key}`)
      && !["dropped", "waiting", "finished"].includes(backlog.entries[item.key]?.status ?? "")).sort((a, b) => b.last - a.last);
  const first = all[0];
  return first ? { key: first.key, kind: first.kind, name: first.name, poster: first.poster, background: first.background, weeks: Math.floor((now - first.last) / (7 * 86_400_000)) } : null;
}

/** The same rule for games on Play: two he's begun, nearest the end first, before anything new. */
export function beginFirst<T extends { id: string }>(begun: readonly T[], rest: readonly T[], count: number): T[] {
  const two = begun.slice(0, 2);
  const ids = new Set(two.map((item) => item.id));
  return [...two, ...rest.filter((item) => !ids.has(item.id))].slice(0, count);
}
