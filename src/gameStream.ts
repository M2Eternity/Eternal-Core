// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
// What a streamed theme needs before it plays, with no service called: tested in gameStream.test.mjs.

const MINUTE = 60_000;

/** Until when a streamed address can be used again: it says itself when it expires, some hours later. */
export function streamKeptUntil(address: string, now: number) {
  let expires = NaN;
  try { expires = Number(new URL(address).searchParams.get("expire") ?? NaN) * 1000; } catch { /* no address to read */ }
  return expires > now ? Math.min(expires - 15 * MINUTE, now + 240 * MINUTE) : now + 15 * MINUTE;
}

/** The gain that brings a streamed theme to the level of the downloaded ones: 0.12 RMS in each channel (themeMix.ts),
 *  which is about -16.1 LUFS in stereo. The service gives the track's level as dB over its own reference, -14 LUFS.
 *  Unknown: left as it is. */
export function streamGain(loudness?: number | null) {
  if (typeof loudness !== "number" || !Number.isFinite(loudness)) return 1;
  return Math.max(.15, Math.min(3.2, 10 ** ((-16.1 + 14 - loudness) / 20)));
}
