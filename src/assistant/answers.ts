// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** What the assistant says, read from a text file per language (it/answers.txt explains how it is written). */
export type Details = Record<string, string | undefined>;
/** `plain`: what the voice says instead while a game is open, when `text` holds a name or a number nobody recorded. */
export type Line = { text: string; plain?: string; named: boolean };
type Entry = { kind: "" | "?" | "-" | "-?"; id: string; ways: string[]; slots: string[]; last?: string };

/** Italian: «all'8 per cento», «allo 0 per cento». */
const joined = (text: string) => text.replace(/\bal (1|8|11|8\d)(?= per cento)/g, "all'$1").replace(/\bal 0(?= per cento)/g, "allo 0");

export class Answers {
  private readonly entries: Entry[];

  constructor(source: string, private readonly pick: (count: number) => number = (count) => Math.floor(Math.random() * count)) {
    this.entries = source.split(/\r?\n/).filter((line) => line.trim() && !line.startsWith("#")).map((line) => {
      const cut = line.indexOf(" > "), [, kind, id] = /^(-\??|\??)(.+)$/.exec(line.slice(0, cut).trim())!;
      const ways = line.slice(cut + 3).split("||").map((way) => way.trim());
      return { kind: kind as Entry["kind"], id, ways, slots: [...new Set([...ways[0].matchAll(/\{(\w+)\}/g)].map((slot) => slot[1]))] };
    });
  }

  /** Never the same words twice in a row, when there are others. */
  private way(entry: Entry) {
    const left = entry.ways.filter((way) => way !== entry.last || entry.ways.length === 1);
    return entry.last = left[this.pick(left.length)];
  }

  has(id: string, ask = false) { return this.entries.some((entry) => entry.id === id && entry.kind === (ask ? "?" : "")); }

  /** The line that uses the most of what is known. Null when none can be said with it. */
  line(id: string, details: Details = {}, ask = false): Line | null {
    const known = (slot: string) => details[slot] != null && details[slot] !== "";
    const fits = this.entries.filter((entry) => entry.id === id && entry.kind === (ask ? "?" : "") && entry.slots.every(known));
    if (!fits.length) return null;
    const best = fits.reduce((one, other) => other.slots.length > one.slots.length ? other : one);
    const text = joined(this.way(best).replace(/\{(\w+)\}/g, (_, slot: string) => details[slot] ?? ""));
    if (!best.slots.length) return { text, named: false };
    const bare = this.entries.find((entry) => entry.id === id && entry.kind === (ask ? "-?" : "-"));
    return { text, named: true, plain: bare && this.way(bare) };
  }

  /** Every sentence that never changes: the ones recorded with the language. */
  fixed() { return [...new Set(this.entries.filter((entry) => !entry.slots.length).flatMap((entry) => entry.ways))]; }
}
