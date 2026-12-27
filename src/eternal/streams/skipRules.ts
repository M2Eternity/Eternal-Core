// Core 3.4.0 (drawing 24, board M34Skip): preview pictures while he holds left or right. Pure, no imports
// (skipRules.test.mjs).

/** One picture for every 10 seconds. */
export const SKIP_STEP = 10;

/** The five times the strip shows around where he'd land, on the 10-second grid, inside the film. */
export function stripTimes(target: number, duration: number): number[] {
  const end = duration > 0 ? Math.floor(duration / SKIP_STEP) * SKIP_STEP : Infinity;
  const centre = Math.max(0, Math.min(end, Math.round(target / SKIP_STEP) * SKIP_STEP));
  const times = [-2, -1, 0, 1, 2].map((step) => centre + step * SKIP_STEP).filter((time) => time >= 0 && time <= end);
  return times;
}

/** Which pictures to ask for, nearest first. A 4K film has no lighter copy here, so only the pictures next to him. */
export function wantedTimes(times: readonly number[], target: number, fourK: boolean, have: ReadonlySet<number>): number[] {
  return times.filter((time) => !have.has(time) && (!fourK || Math.abs(time - target) <= SKIP_STEP))
    .sort((a, b) => Math.abs(a - target) - Math.abs(b - target));
}

/** "1:08:30" or "8:30". */
export function clock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600), m = Math.floor(total % 3600 / 60), s = total % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** At most this many pictures kept for one film (the oldest go first); they're all cleared when the film closes. */
export const KEEP = 60;
