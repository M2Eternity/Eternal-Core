// Core 4.1.0 (drawing 114, board M41Journal): a game's journal, pure (journalRules.test.mjs). A day is there when he played,
// took a screenshot or left a note. Days come from Core's dated log, screenshots from where they already are, notes only
// from what he saved.
import type { Note } from "./rules.ts";

export type PlayedDay = { day: string; minutes: number; first: number | null; last: number | null; achievements?: string[] };
export type Shot = { path: string; at: number; thumb?: string | null };
export type JournalDay = { day: string; minutes: number; shots: Shot[]; note: Note | null; achievements: string[] };

export const dayKey = (ms: number) => { const at = new Date(ms); return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`; };
/** The day a session belongs to: one that runs past midnight stays with the evening it began (until 6 in the morning). */
export const nightOf = (ms: number, played: ReadonlySet<string>) => {
  const day = dayKey(ms);
  if (new Date(ms).getHours() >= 6 || played.has(day)) return day;
  const before = dayKey(ms - 6 * 3_600_000);
  return played.has(before) ? before : day;
};

/** Newest first, or start to end for the one showing after he finishes it. */
export function journalDays(played: readonly PlayedDay[], shots: readonly Shot[], notes: readonly Note[], gameId: string, fromStart = false): JournalDay[] {
  const days = new Map<string, JournalDay>();
  const day = (key: string) => { let found = days.get(key); if (!found) { found = { day: key, minutes: 0, shots: [], note: null, achievements: [] }; days.set(key, found); } return found; };
  for (const item of played) { const at = day(item.day); at.minutes += item.minutes; at.achievements.push(...(item.achievements ?? [])); }
  const known = new Set(played.map((item) => item.day));
  for (const shot of [...shots].sort((a, b) => a.at - b.at)) day(nightOf(shot.at, known)).shots.push(shot);
  for (const note of notes) if (note.gameId === gameId) day(note.day).note = note;
  const sorted = [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
  return fromStart ? sorted : sorted.reverse();
}

/** The last note, for the game's page: only while it still helps (a note from the last year). */
export function lastNote(notes: readonly Note[], gameId: string, now: number): Note | null {
  const mine = notes.filter((note) => note.gameId === gameId).sort((a, b) => a.day.localeCompare(b.day));
  const last = mine.at(-1);
  return last && now - last.at < 366 * 86_400_000 ? last : null;
}

/** "3 h 10 min", "50 min", "4 h". */
export function playedText(minutes: number): string {
  const all = Math.max(1, Math.round(minutes));
  const h = Math.floor(all / 60), m = all % 60;
  return h ? m ? `${h} h ${m} min` : `${h} h` : `${m} min`;
}

/** Whether to ask for a note after a game closed: one in his backlog, played ten minutes or more, with nothing else running. */
export const asksForNote = (input: { inBacklog: boolean; minutes: number; otherRunning: boolean; coreInFront: boolean }) =>
  input.inBacklog && input.minutes >= 10 && !input.otherRunning && input.coreInFront;

export type DayName = { kind: "today" } | { kind: "yesterday" } | { kind: "date"; date: Date; year: boolean };
export function dayName(day: string, now: number): DayName {
  const [year, month, date] = day.split("-").map(Number);
  const at = new Date(year, month - 1, date);
  if (dayKey(now) === day) return { kind: "today" };
  if (dayKey(new Date(new Date(now).getFullYear(), new Date(now).getMonth(), new Date(now).getDate() - 1).getTime()) === day) return { kind: "yesterday" };
  return { kind: "date", date: at, year: now - at.getTime() > 300 * 86_400_000 };
}
