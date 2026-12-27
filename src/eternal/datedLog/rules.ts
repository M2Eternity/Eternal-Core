// Core 3.4.0 (build notes, "Core's dated log"): what goes in, pure (node tests load it as it is, rules.test.mjs).
// Days are his local days. YouTube Music's history gives days only; a song Core played itself keeps Core's exact time and
// is never counted twice.

export type DatedKind = "games" | "achievements" | "music" | "musicHistory" | "jarvis";
export const DATED_KINDS: DatedKind[] = ["games", "achievements", "music", "musicHistory", "jarvis"];

export type DatedEntry = { kind: "game" | "achievement" | "song" | "song-history" | "jarvis-asks"; day: string; at: number | null;
  minutes: number | null; name: string; detail: string | null; source: string | null; id: string | null };

/** "2027-01-09" for a time, in his own time zone. */
export function dayOf(ms: number): string {
  const at = new Date(ms);
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
}

/** Whether a kind is on (every kind is on until he turns it off). */
export const kindOn = (switches: Partial<Record<DatedKind, boolean>> | null | undefined, kind: DatedKind) => switches?.[kind] !== false;

/** Pure: YouTube Music's "Yesterday" section, by its name in English or as the page writes it ("Yesterday"). */
export function yesterdaySection<T extends { title: string }>(days: readonly T[]): T | null {
  return days.find((day) => /^yesterday$/i.test(day.title.trim())) ?? null;
}

/** Pure: the history lines for one day, leaving out every song Core already logged that day (by video id). */
export function historyEntries(day: string, items: readonly { id: string; title: string; byline: string | null }[], playedByCore: ReadonlySet<string>): DatedEntry[] {
  return items.filter((item) => !playedByCore.has(item.id)).map((item) => ({
    kind: "song-history", day, at: null, minutes: null, name: item.title, detail: item.byline, source: "youtube-music", id: item.id,
  }));
}

/** Pure: a game session's line, once it ended (a minute or more). */
export function sessionEntry(game: { id: string; name: string; source?: string | null }, startedAt: number, endedAt: number): DatedEntry | null {
  const minutes = Math.round((endedAt - startedAt) / 60_000);
  if (!(minutes >= 1)) return null;
  return { kind: "game", day: dayOf(startedAt), at: startedAt, minutes, name: game.name, detail: null, source: game.source ?? null, id: game.id };
}
