// Core 4.1.0 (his 4.0.1 tour 10 and 11; board M41Words): nothing on a cover but the cover. What Core has to say about a game
// stands in one line with its name, at most two facts. Pure (no value imports), so words.test.mjs runs it.

/** What is known about the game on focus. Times in ms, sizes as words already. */
export type WordFacts = {
  playing?: boolean;
  suspended?: boolean;
  /** A download: its step in words when it has one ("Paused", "2nd in line"), its percent, and the time left in words. */
  install?: { step?: string; percent: number | null; left?: string } | null;
  installed: boolean;
  /** "42 GB", once known. */
  size?: string;
  update?: boolean;
  pass?: "leaving" | "new" | "on" | null;
  /** "Mar 3, 2027" for a game that isn't out. */
  coming?: string | null;
  /** The player's own tag for the game (Properties). */
  tag?: string | null;
  lastPlayed?: number | null;
  /** The console's short name, on tabs that mix them. */
  console?: string | null;
};
/** A fact: the words (English, the key `t` takes) and what fills them. `own`: a name, never changed to small letters. */
export type Word = { text: string; values?: Record<string, string>; own?: boolean };

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "Played today", "Played Tuesday", "Played in May", "Played in 2019". */
export function playedWord(at: number, now: number): Word | null {
  if (!(at > 0) || at > now) return null;
  const then = new Date(at), today = new Date(now);
  const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
  const days = day(today) - day(then);
  if (days <= 0) return { text: "Played today" };
  if (days === 1) return { text: "Played yesterday" };
  if (days < 7) return { text: `Played ${DAYS[then.getDay()]}` };
  if (days < 14) return { text: "Played last week" };
  if (days < 330) return { text: `Played in ${MONTHS[then.getMonth()]}` };
  return { text: "Played in {year}", values: { year: String(then.getFullYear()) } };
}

/** The one or two facts that matter most now, the first one the loudest. */
export function gameWords(facts: WordFacts, now: number, max = 2): Word[] {
  const words: Word[] = [];
  const { install } = facts;
  if (facts.suspended) words.push({ text: "Suspended" });
  else if (facts.playing) words.push({ text: "Playing" });
  if (install) {
    const percent = install.percent === null ? null : `${Math.round(Math.max(0, Math.min(100, install.percent)))}%`;
    words.push(percent ? { text: `${install.step ?? "Downloading"}, {percent}`, values: { percent } } : { text: install.step ?? "Starting" });
    if (install.left) words.push({ text: install.left, own: true });
  } else if (facts.coming) words.push({ text: "Coming {date}", values: { date: facts.coming } });
  else if (!facts.installed) words.push(facts.size ? { text: "Not installed, {size}", values: { size: facts.size } } : { text: "Not installed" });
  if (facts.update && !install) words.push({ text: "Update ready" });
  if (facts.pass) words.push({ text: facts.pass === "leaving" ? "Leaving Game Pass soon" : facts.pass === "new" ? "New on Game Pass" : "On Game Pass" });
  if (facts.tag?.trim()) words.push({ text: facts.tag.trim(), own: true });
  const played = facts.lastPlayed ? playedWord(facts.lastPlayed, now) : null;
  if (played && !facts.playing && !facts.suspended) words.push(played);
  if (facts.console) words.push({ text: facts.console, own: true });
  return words.slice(0, max);
}

/** A fact after the first reads on in the same line: "Suspended · update ready". */
export const readsOn = (words: string) => words.replace(/^\p{Lu}(?=\p{Ll})/u, (letter) => letter.toLowerCase());
