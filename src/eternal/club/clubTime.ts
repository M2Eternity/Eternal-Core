// Core 4.1.0 (his 4.0.1 tour, item 17: "2027 games went into December 2026"): the club's own calendar. January's picks start
// at midnight on 1 January in world time, which is 7 PM on 31 December here, and Core filed and named them by his clock. A
// pick belongs to the month it was made for, so where a day, a month or a year is meant, these read the club's calendar; a
// moment ("Ends in 17 h", "tonight at 7 PM") stays on his clock. Pure, so node tests read it.

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** The month a pick says it was made for ("January 2027"), or null for a week, a season or anything else. */
export function namedMonth(period: string | null | undefined): { year: number; month: number } | null {
  const said = /^\s*([a-z]+)\.?,?\s+(\d{4})\s*$/i.exec(period ?? "");
  if (!said) return null;
  const word = said[1].toLowerCase();
  const month = MONTHS.findIndex((name) => name === word || (word.length >= 3 && name.startsWith(word)));
  return month < 0 ? null : { year: Number(said[2]), month };
}

/** A date from the club as its own calendar shows it: that day and time put on this PC's clock, so the ordinary day, month
 *  and year of the result are the club's. Plain days are already that; a time written as midnight is the day it's written
 *  on, whatever its zone; any other moment is read in world time, the club's. */
export function clubDay(value: string | null | undefined, end = false): number | null {
  const text = value?.trim();
  if (!text) return null;
  const day = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ]00:00(?::00(?:\.0+)?)?(?:Z|[+-]\d{2}:?\d{2})?$)/.exec(text);
  if (day) {
    const date = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]));
    if (end && text.length === 10) date.setHours(23, 59, 59, 0); // a whole day runs to its end
    return date.getTime();
  }
  const at = /^\d{9,11}$/.test(text) ? Number(text) * 1000 : Date.parse(text);
  if (!Number.isFinite(at)) return null;
  const world = new Date(at);
  return new Date(world.getUTCFullYear(), world.getUTCMonth(), world.getUTCDate(), world.getUTCHours(), world.getUTCMinutes(), world.getUTCSeconds()).getTime();
}

/** Where a pick is filed: its start on the club's calendar, and always inside the month it says it was made for. */
export function filedAt(run: { starts?: string | null; period?: string | null } | null | undefined): number | null {
  const at = clubDay(run?.starts);
  const named = namedMonth(run?.period);
  if (!named) return at;
  const date = at === null ? null : new Date(at);
  return date && date.getFullYear() === named.year && date.getMonth() === named.month ? at : new Date(named.year, named.month, 1).getTime();
}

/** When a month of the club's calendar is over, as a real moment. */
export const clubMonthEnds = (year: number, month: number) => Date.UTC(year, month + 1, 1);
