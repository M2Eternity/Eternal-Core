// Core 3.4.0 (build notes, "Trakt"): Trakt's paused places join Continue watching, and the newer of Trakt and Stremio wins.
// Pure, no imports (traktRules.test.mjs).

/** One paused place as trakt.rs `trakt_playback` gives it: a Stremio id ("tt1" or "tt2:1:3"), 0 to 100. */
export type TraktPaused = { id: string; kind: string; progress: number; paused_at: string; runtime: number | null; title: string; episode_title: string | null };

type MetaLike = { id: string; type: string; name: string; poster?: string };
type EntryLike<M extends MetaLike> = { meta: M; videoId: string; videoTitle: string; position: number; duration: number; updated: number };

/** Cinemeta's own poster for an IMDb id (portrait, so it is never cropped into a wide tile). */
export const cinemetaPoster = (imdb: string) => `https://images.metahub.space/poster/small/${imdb}/img`;

/** Trakt's places folded into Continue watching. Per title the newer place wins: Trakt's when it was paused after
 *  Stremio's last update, Stremio's otherwise. A place with no length to measure it by (neither Stremio's for that
 *  same episode nor Trakt's runtime) is left out, and so is one at the very start or end. */
export function mergeTrakt<M extends MetaLike, E extends EntryLike<M>>(entries: readonly E[], paused: readonly TraktPaused[], shell: (paused: TraktPaused, imdb: string) => M): E[] {
  const out = [...entries];
  for (const place of paused) {
    const imdb = place.id.split(":")[0];
    const at = Date.parse(place.paused_at);
    if (!imdb || !Number.isFinite(at) || place.progress < 1 || place.progress > 95) continue;
    const index = out.findIndex((entry) => entry.meta.id === imdb);
    const existing = index >= 0 ? out[index] : undefined;
    if (existing && existing.updated >= at) continue;
    const duration = existing && existing.videoId === place.id && existing.duration > 0 ? existing.duration
      : place.runtime && place.runtime > 0 ? place.runtime * 60 : 0;
    if (!duration) continue;
    const entry = { ...(existing ?? {}), meta: existing?.meta ?? shell(place, imdb), videoId: place.id,
      videoTitle: place.episode_title || place.title, position: Math.round(duration * place.progress / 100), duration, updated: at } as E;
    if (existing) out[index] = entry; else out.push(entry);
  }
  return out.sort((a, b) => (b.updated || 0) - (a.updated || 0));
}

/** What to tell Trakt when the player's state changes: start on playing, pause on a pause, nothing twice. */
export function scrobbleAction(before: "start" | "pause" | null, playing: boolean): "start" | "pause" | null {
  const next = playing ? "start" : "pause";
  if (before === next) return null;
  if (!playing && before === null) return null;
  return next;
}

/** Percent watched, 0 to 100, for a scrobble. */
export const percent = (position: number, duration: number) =>
  duration > 0 && Number.isFinite(position) ? Math.max(0, Math.min(100, position / duration * 100)) : 0;
