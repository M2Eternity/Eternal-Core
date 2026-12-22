// Core 2.4.0 (2.3.0 tour, "Pages you left blank": Quick Resume and the game view): the last screenshot he took of a
// game, for the Resume screen, the Quick Resume page and the game page's "where you left off" strip. Read from the
// captures Core already lists (media/captures.ts: Steam, Game Bar, Core's own, emulators'); nothing is copied. With no
// screenshot of that game the callers fall back to its art.
import { useEffect, useMemo } from "react";
import { thumbSrc } from "../../artLoader";
import { refreshCaptures, useCaptureList } from "../media/captures";
import { lastScreenshotOf } from "./quickResumeRules";

let readAt = 0;
const STALE_MS = 120_000;

/** Reads the captures again when the list is missing or older than two minutes (one read at a time). */
export function freshenCaptures() {
  const { list, loading } = useCaptureList.getState();
  if (loading || (list && Date.now() - readAt < STALE_MS)) return;
  readAt = Date.now();
  void refreshCaptures();
}


/** The game's last screenshot as a picture address sized for `width` px, and when it was taken. */
export function useLastScreenshot(gameId: string | null | undefined, width = 960): { src: string; at: number; path: string } | null {
  const list = useCaptureList((state) => state.list);
  useEffect(() => { if (gameId) freshenCaptures(); }, [gameId]);
  const shot = useMemo(() => lastScreenshotOf(list, gameId), [list, gameId]);
  return useMemo(() => shot ? { src: thumbSrc(shot.path, width), at: shot.at, path: shot.path } : null, [shot, width]);
}
