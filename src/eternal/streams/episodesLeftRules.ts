// Core 3.4.0 (drawing 29, board M34Left; his 3.3.0 tour, point 29: "New episodes not indicated"): how many episodes are
// left after the one he's on, and how many came out since he last watched. Pure, no imports, so node's test runner reads it
// (episodesLeftRules.test.mjs). Only episodes already out count; specials (season 0) and episodes without a date don't.
// It says nothing rather than guess: a film, or a show whose list doesn't hold the episode he's on, gets no count.

export type EpisodeLite = { id: string; season?: number; episode?: number; number?: number; released?: string };
export type EpisodeCounts = { left: number; fresh: number };

/** The episodes that count, in watching order: season above 0, a real date that has passed. */
export function countable(videos: readonly EpisodeLite[] | undefined, now: number): EpisodeLite[] {
  if (!Array.isArray(videos)) return [];
  const number = (video: EpisodeLite) => [video.episode, video.number].find((value) => typeof value === "number" && Number.isFinite(value)) ?? 0;
  return videos.filter((video) => {
    if (!video || typeof video.id !== "string" || !(typeof video.season === "number" && video.season > 0)) return false;
    const day = typeof video.released === "string" ? Date.parse(video.released) : NaN;
    return Number.isFinite(day) && day <= now;
  }).sort((a, b) => (a.season! - b.season!) || number(a) - number(b));
}

/** Left after `currentId`, and of those, how many came out after `lastWatched` (ms). Null when Core can't count. */
export function episodeCounts(videos: readonly EpisodeLite[] | undefined, currentId: string | undefined, lastWatched: number, now: number): EpisodeCounts | null {
  if (!currentId) return null;
  const list = countable(videos, now);
  const at = list.findIndex((video) => video.id === currentId);
  if (at < 0) return null;
  const after = list.slice(at + 1);
  const fresh = lastWatched > 0 ? after.filter((video) => Date.parse(video.released!) > lastWatched).length : 0;
  return { left: after.length, fresh };
}

/** The corner's words, as drawn: "5 left", "Last one", "9 left, 2 new". */
export function leftWords(counts: EpisodeCounts | null): { text: string; last: boolean } | null {
  if (!counts) return null;
  if (counts.left === 0) return { text: "Last one", last: true };
  return { text: counts.fresh > 0 ? `${counts.left} left, ${counts.fresh} new` : `${counts.left} left`, last: false };
}

/** Tour 29: shows with new episodes since he last watched move to the front of Continue watching; the rest keep their order. */
export function freshFirst<T>(list: readonly T[], isFresh: (item: T) => boolean): T[] {
  return [...list.filter(isFresh), ...list.filter((item) => !isFresh(item))];
}

/** One look a day per show. */
export const RECHECK_MS = 24 * 60 * 60 * 1000;
export function due(checkedAt: number | undefined, now: number): boolean {
  return !checkedAt || now - checkedAt >= RECHECK_MS || checkedAt > now + 60_000;
}

/** One line of words to translate, with its values. */
export type HeroLine = { text: string; vars?: Record<string, number> };

/** Drawing 29 (board M34Left), the hero over Continue watching: above the title "Season 2, episode 3 · 23 min left" (a film:
 *  "48 min left"), below it "5 more episodes are out after this one." It says nothing rather than guess: no length, no line
 *  above; no count, no line below. */
export function heroLines(entry: { videoId: string; position: number; duration: number; type: string }, counts: EpisodeCounts | null): { over: HeroLine | null; under: HeroLine | null } {
  let over: HeroLine | null = null;
  if (entry.duration > 0 && Number.isFinite(entry.position) && entry.position < entry.duration) {
    const min = Math.max(1, Math.round((entry.duration - entry.position) / 60));
    const parts = entry.videoId.split(":");
    const season = Number(parts[parts.length - 2]);
    const episode = Number(parts[parts.length - 1]);
    over = entry.type === "series" && parts.length >= 3 && Number.isInteger(season) && Number.isInteger(episode) && season > 0 && episode > 0
      ? { text: "Season {season}, episode {episode} · {min} min left", vars: { season, episode, min } }
      : { text: "{min} min left", vars: { min } };
  }
  let under: HeroLine | null = null;
  if (entry.type === "series" && counts) {
    if (counts.left === 0) under = { text: "You're on the newest episode." };
    else if (counts.fresh > 0) under = { text: counts.left === 1 ? "1 more episode is out after this one. It's new since you last watched."
      : "{left} more episodes are out after this one, {fresh} new since you last watched.", vars: { left: counts.left, fresh: counts.fresh } };
    else under = { text: counts.left === 1 ? "1 more episode is out after this one." : "{left} more episodes are out after this one.", vars: { left: counts.left } };
  }
  return { over, under };
}
