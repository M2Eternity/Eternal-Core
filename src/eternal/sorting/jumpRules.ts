// Core 4.1.0 (his 4.0.1 tour 13 and 14; board M41Sort): L2 and R2 jump through a sorted page: a letter by name, a year by date,
// a group of hours or of sizes. Pure (no value imports), so sorting.test.mjs runs it.

/** A stretch of the page that shares a letter, a year or a group: where it starts and what it's called. */
export type JumpGroup = { start: number; label: string };
export type JumpKind = "letters" | "groups";

export const LETTERS = ["#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
/** The letter a name files under: its first one without accents; digits and everything else under "#". */
export function letterOf(name: string): string {
  const first = name.trim().normalize("NFD").replace(/^[^\p{L}\p{N}]+/u, "")[0]?.toUpperCase() ?? "";
  return first >= "A" && first <= "Z" ? first : "#";
}

const HOURS: readonly [number, string][] = [[100, "Over 100 h"], [50, "50 to 100 h"], [20, "20 to 50 h"], [10, "10 to 20 h"], [5, "5 to 10 h"], [1, "1 to 5 h"]];
export function hoursGroup(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return "Not played";
  return HOURS.find(([from]) => minutes / 60 >= from)?.[1] ?? "Under 1 h";
}
const SIZES: readonly [number, string][] = [[100, "Over 100 GB"], [50, "50 GB"], [20, "20 GB"], [10, "10 GB"], [5, "5 GB"], [1, "1 GB"]];
export function sizeGroup(bytes: number | null | undefined): string {
  if (bytes == null) return "No size";
  return SIZES.find(([from]) => bytes / 1024 ** 3 >= from)?.[1] ?? "Under 1 GB";
}
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** A day he did something (played it, got it), in ms: this year by month, the rest by year. */
export function dayGroup(at: number | null | undefined, now: number, none: string): string {
  if (!at) return none;
  const then = new Date(at);
  return then.getFullYear() === new Date(now).getFullYear() ? MONTHS[then.getMonth()] : String(then.getFullYear());
}

/** The page's groups, top to bottom, from each tile's own (null: a tile that isn't a game stays with what's above it). By
 *  name, one game out of its letter (a series kept together) doesn't break the run: a letter needs to hold, or to be next. */
export function jumpGroups(labels: readonly (string | null)[], kind: JumpKind): JumpGroup[] {
  const groups: JumpGroup[] = [];
  labels.forEach((label, index) => {
    if (label === null) return;
    const last = groups[groups.length - 1];
    if (last?.label === label) return;
    if (kind === "letters" && last) {
      const after = labels.slice(index + 1, index + 4).filter((next) => next !== null);
      if (after.length && !after.includes(label) && after.includes(last.label)) return;
    }
    groups.push({ start: last ? index : 0, label });
  });
  return groups;
}

/** The group a tile is in. */
export function groupAt(groups: readonly JumpGroup[], index: number): number {
  let at = 0;
  groups.forEach((group, n) => { if (group.start <= index) at = n; });
  return at;
}

/** The next group for R2, for L2 the one before (from inside a group, its own start comes first). Null at the end. */
export function jumpTo(groups: readonly JumpGroup[], index: number, step: 1 | -1): number | null {
  if (!groups.length) return null;
  const at = groupAt(groups, index);
  if (step < 0 && index > groups[at].start) return at;
  const next = at + step;
  return next < 0 || next >= groups.length ? null : next;
}

/** Held: the wait before the letters run, and how long each stays, quicker as they go. */
export const RUN_AFTER_MS = 320;
export const runEvery = (steps: number) => Math.max(55, 130 - steps * 9);
