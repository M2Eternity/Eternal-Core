// Core 3.4.0 (drawing 26, board M34Open; motion board M34Motion2): the poster he stops on for a quarter of a second opens
// into the title's wide picture, at the same height, with the title's own logo on the card. Only the focused poster loads
// its wide picture (one extra picture held at a time), and only a picture that really is wide opens: otherwise the poster
// stays a poster, never cropped (3.1.0's rule).
import { useEffect, useState } from "react";
import { safeMediaUrl, stremioArtwork, type Meta } from "../../stremio";

export const OPEN_AFTER_MS = 250;
const wideCache = new Map<string, boolean>();

/** Loads and decodes `url`; true when it is wide (at least 4:3). */
function wideReady(url: string): Promise<boolean> {
  const known = wideCache.get(url);
  if (known !== undefined) return Promise.resolve(known);
  return new Promise((resolve) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      const wide = image.naturalWidth >= image.naturalHeight * 4 / 3;
      void image.decode().catch(() => {}).finally(() => {
        if (wideCache.size > 64) wideCache.clear();
        wideCache.set(url, wide);
        resolve(wide);
      });
    };
    image.onerror = () => { wideCache.set(url, false); resolve(false); };
    image.src = url;
  });
}

/** The wide picture to open into, once he has stopped on the poster and it is ready; null otherwise. */
export function usePosterOpen(meta: Pick<Meta, "background">, focused: boolean, enabled: boolean, pixels: number): string | null {
  const [open, setOpen] = useState<string | null>(null);
  const wide = enabled ? stremioArtwork(meta.background, "background", pixels) ?? safeMediaUrl(meta.background) ?? null : null;
  useEffect(() => {
    if (!focused || !wide) { setOpen(null); return; }
    let live = true;
    const timer = window.setTimeout(() => { void wideReady(wide).then((ok) => { if (live) setOpen(ok ? wide : null); }); }, OPEN_AFTER_MS);
    return () => { live = false; window.clearTimeout(timer); };
  }, [focused, wide]);
  return open;
}

/** While a poster is open its logo is on the card, so the page's hero hides its own (never on screen twice). */
const openNow = new Set<string>();
export function markPosterOpen(id: string, open: boolean) {
  if (open) openNow.add(id); else openNow.delete(id);
  document.documentElement.classList.toggle("core-poster-open", openNow.size > 0);
}
