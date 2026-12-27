// Core 3.4.0 (his 3.3.0 tour 21, "choose a trailer with sound; never compete with other audio"). Pure parts first, so node
// tests load them as they are (trailerSound.test.mjs); the small store of silent trailers after.
//
// A store trailer with no sound track is found by the trailer view: after two seconds of playing, Chromium has decoded no
// audio at all. Its address (without the query) is kept on this PC, and the trailer behind a game page skips it from then
// on in favour of one with sound, unless he picked that trailer himself.

/** A trailer's address without its query or fragment, as Aster's own trailerIdentity keeps it for store videos. */
export function silentKey(url: string): string {
  const cut = url.search(/[?#]/);
  return cut >= 0 ? url.slice(0, cut) : url;
}

/** Pure: whether a playing video shows no sound track: played at least two seconds and decoded no audio. `decoded` is
 *  Chromium's webkitAudioDecodedByteCount (undefined where the browser doesn't tell, which never counts as silent). */
export function looksSilent(input: { played: number; decoded: number | undefined; tracks: number | undefined }): boolean {
  if (input.tracks === 0) return true;
  if (input.decoded === undefined) return false;
  return input.played >= 2 && input.decoded === 0;
}

/** Pure: what else plays that the trailer must never sound over. Any one of these keeps it silent. */
export type OtherSound = { music: boolean; pip: boolean; watching: boolean; otherMedia: boolean };
export function trailerMayPlaySound(other: OtherSound): boolean {
  return !other.music && !other.pip && !other.watching && !other.otherMedia;
}

const KEY = "core.trailer.silent.v1";
const KEEP = 300;

export function silentTrailers(): Set<string> {
  try {
    const list = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "[]");
    return new Set(Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : []);
  } catch { return new Set(); }
}

export function markSilent(url: string): boolean {
  const key = silentKey(url);
  const list = [...silentTrailers()];
  if (list.includes(key)) return false;
  list.push(key);
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(list.slice(-KEEP))); } catch { /* full: forgotten next time */ }
  return true;
}
