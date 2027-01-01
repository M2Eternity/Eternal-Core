// Core 4.1.0 (M35Skip, the Stremio part): intros, recaps and credits in an episode or a film. Where they are comes from the
// file's own chapters first, then from TheIntroDB (theintrodb.org). Pure; IntroSkip.tsx draws it, introParts.ts asks.
//
// TheIntroDB's times are people's, taken on their own copy. Core sends the file's length with the question, drops a part that
// doesn't fit inside the file, and skips by itself (Auto) only when the file's length is close to the length the title is
// known to have; otherwise it asks.
import type { UpNext } from "./NextEpisodeCard";

export type PartKind = "intro" | "recap" | "credits";
export type Part = { kind: PartKind; start: number; end: number; from: "chapters" | "db" };
export type IntroSkipMode = "off" | "ask" | "auto";

/** The notice stays this long; the red line is the time left. */
export const NOTICE_S = 8;
/** A part shorter than this, or with less than this left, is not worth a word. */
const LEAST = 5;
const LONGEST: Record<PartKind, number> = { intro: 300, recap: 1200, credits: 1800 }; // TheIntroDB's own limits

type Chapter = { title?: unknown; time?: unknown };
const RECAP = /\b(recap|previously( on)?|last time)\b/i;
const INTRO = /\b(intro|introduction|opening|op|title sequence|main titles?|theme song)\b/i;
const CREDITS = /\b(end\s*credits|credits?|outro|ending|closing|ed)\b/i;
const kindOf = (title: string): PartKind | null =>
  RECAP.test(title) ? "recap" : INTRO.test(title) ? "intro" : CREDITS.test(title) ? "credits" : null;

const sane = (part: Part, duration: number) => part.end - part.start >= LEAST && part.end - part.start <= LONGEST[part.kind]
  && part.start >= 0 && part.end <= duration + 2
  && (part.kind === "credits" ? part.start >= duration / 2 : part.start < duration / 2);

/** The parts a file marks itself (mpv's chapter-list): a part runs to the next chapter. */
export function partsFromChapters(chapters: unknown, duration: number): Part[] {
  if (!Array.isArray(chapters) || !(duration > 0)) return [];
  const marks = (chapters as Chapter[]).map((chapter) => ({ title: typeof chapter?.title === "string" ? chapter.title : "", time: Number(chapter?.time) }))
    .filter((mark) => Number.isFinite(mark.time)).sort((a, b) => a.time - b.time);
  const found: Part[] = [];
  marks.forEach((mark, index) => {
    const kind = kindOf(mark.title);
    if (!kind) return;
    const part: Part = { kind, start: mark.time, end: marks[index + 1]?.time ?? duration, from: "chapters" };
    if (sane(part, duration)) found.push(part);
  });
  return found;
}

/** TheIntroDB's answer as Rust hands it over: milliseconds, null for the file's own start or end. */
export type DbParts = Partial<Record<PartKind, [number | null, number | null][]>>;
export function partsFromDb(answer: DbParts | null | undefined, duration: number): Part[] {
  if (!answer || !(duration > 0)) return [];
  const found: Part[] = [];
  for (const kind of ["recap", "intro", "credits"] as const) {
    for (const [from, to] of answer[kind] ?? []) {
      if (from === null && to === null) continue;
      const part: Part = { kind, start: (from ?? 0) / 1000, end: to === null ? duration : to / 1000, from: "db" };
      if (sane(part, duration)) found.push({ ...part, end: Math.min(part.end, duration) });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

/** The file's own marks win for each kind; TheIntroDB fills in the rest. */
export function mergeParts(own: Part[], db: Part[]): Part[] {
  const marked = new Set(own.map((part) => part.kind));
  return [...own, ...db.filter((part) => !marked.has(part.kind))].sort((a, b) => a.start - b.start);
}

/** The file is as long as the title is known to be (`runtime` in seconds), within a tenth or two minutes. Unknown: no. */
export function lengthsMatch(duration: number, runtime: number | undefined): boolean {
  return !!runtime && duration > 0 && Math.abs(duration - runtime) <= Math.max(120, runtime * .1);
}

/** Skip this part without asking? The file's own marks always; TheIntroDB's only when the lengths match closely. */
export const skipsAlone = (mode: IntroSkipMode, part: Part, duration: number, runtime: number | undefined) =>
  mode === "auto" && (part.from === "chapters" || lengthsMatch(duration, runtime));

export const partKey = (part: Part) => `${part.kind}:${Math.round(part.start)}`;
/** The part playing now, unless he already answered it or hardly any of it is left. */
export function partNow(parts: Part[], elapsed: number, answered: ReadonlySet<string>): Part | null {
  return parts.find((part) => elapsed >= part.start && elapsed < part.end - LEAST + 1 && !answered.has(partKey(part))) ?? null;
}

/** Where a skip lands: the part's end, and for credits that run to the end a second before it, so the player's own end (and
 *  the next episode) comes as always. */
export const landing = (part: Part, duration: number) => Math.max(part.start, Math.min(part.end, duration - 1));

/** Next episode wins over Skip: while its card is up (or about to be), nothing is offered over it. */
export const nextCardWins = (upNext: Pick<UpNext, "auto"> | undefined, shown: boolean) => !!upNext?.auto && shown;

const NAMES: Record<PartKind, string> = { intro: "intro", recap: "recap", credits: "credits" };
export const askTitle = (kind: PartKind) => `Skip ${NAMES[kind]}`;
export const doneTitle = (kind: PartKind) => ({ intro: "Intro skipped", recap: "Recap skipped", credits: "Credits skipped" })[kind];
/** "1 min 32 s", "48 s". */
export function lengthWords(seconds: number): { key: string; vars: Record<string, number> } {
  const all = Math.max(1, Math.round(seconds)), m = Math.floor(all / 60), s = all % 60;
  return m && s ? { key: "{m} min {s} s", vars: { m, s } } : m ? { key: "{m} min", vars: { m } } : { key: "{s} s", vars: { s } };
}

/** What TheIntroDB is asked: an IMDb title, and for a series its season and episode ("tt0903747:1:3"). */
export function askFor(id: string): { imdb: string; season?: number; episode?: number } | null {
  const match = /^(tt\d{6,10})(?::(\d{1,4}):(\d{1,5}))?$/.exec(id);
  if (!match) return null;
  return match[2] ? { imdb: match[1], season: Number(match[2]), episode: Number(match[3]) } : { imdb: match[1] };
}
