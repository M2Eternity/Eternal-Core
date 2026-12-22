// Core 2.4.0 (2.3.0 tour, T23Activities): where things hang from the clock. Pure, so the tests can run it.
// The drop is centred on the clock but never crosses the bar's right margin; notices and the volume pill are centred on it.

/** 2.4.0 (pure): the drop's box. Centred on the clock; never past the bar's right margin
 *  (the bar's 72 px at 1080p) nor the left edge; at least the clock's width and 37.5 rem (600 px at 1080p). */
export function dropBox(screen: number, rem: number, clock: { left: number; right: number; width: number } | null | undefined) {
  const margin = Math.max(8, Math.min(4.5 * rem, clock ? screen - clock.right : 4.5 * rem));
  const width = Math.min(screen - 2 * 8, Math.max(clock?.width ?? 0, 37.5 * rem));
  const center = clock ? clock.left + clock.width / 2 : screen - margin - width / 2;
  const left = Math.max(8, Math.min(center - width / 2, screen - margin - width));
  return { left, width, center };
}

/** 2.4.0 (pure): a card of this width centred on the clock's centre, kept on screen. */
export function centredLeft(screen: number, center: number, width: number) {
  return Math.max(8, Math.min(center - width / 2, screen - 8 - width));
}
