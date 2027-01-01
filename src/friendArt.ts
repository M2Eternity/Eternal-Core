// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { discordInvoke } from "./discord";
import { gameKey } from "./friendsModel";

/* The picture of a game a friend plays and this library does not have. */

export const sceneCache = new Map<string, { until: number; misses: number; urls: Promise<string[]> }>();
// Discord's icon for the game carries the number Discord knows it by.
const applicationOf = (icon?: string) => /\/app-icons\/(\d{16,20})\//.exec(icon ?? "")?.[1];
export function resolveFriendArt(title: string, icon?: string) {
  const key = gameKey(title);
  const old = sceneCache.get(key);
  if (old && old.until > Date.now()) {
    sceneCache.delete(key); sceneCache.set(key, old);
    return old.urls;
  }
  sceneCache.delete(key);
  if (sceneCache.size >= 6) sceneCache.delete(sceneCache.keys().next().value!);
  const request = discordInvoke<string[]>("discord_game_art", { title, app: applicationOf(icon) }).then(urls =>
    Array.isArray(urls) ? urls.filter(url => url.startsWith("data:image/jpeg;base64,") && url.length <= 350000).slice(0, 1) : []).catch(() => []);
  const item = { until: Date.now() + 1800000, misses: old?.misses ?? 0, urls: request };
  sceneCache.set(key, item);
  // A game without a picture was searched again every minute for the whole evening: each miss waits longer.
  void request.then(urls => { if (!urls.length) item.until = Date.now() + Math.min(1800000, 60000 * 4 ** item.misses++); });
  return request;
}
