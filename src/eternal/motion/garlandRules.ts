// Core 3.0.0 (2.5.0 tour, review L6: "the Christmas decoration seems to be making things look off in animations", board
// Tour25Small (b)): the garland hung 6 px under the bar's clock, exactly where the Activities drop unrolls and where
// notices and the volume pill drop, so it popped in and out mid-animation and crossed the clock line. Now it strings along
// the bar itself, level with the clock and to its left, ending clear of the drop's left edge, so nothing that drops from
// the clock ever passes over it. Pure, so the node tests run it.
import { dropBox, type ClockRect } from "../shell/dropRules.ts";

/** At 1080p (1 rem = 16 px), from the board: about 384 px of garland, 24 px clear of the drop, 16 px deep. */
export const GARLAND = { widthRem: 24, gapRem: 1.5, minLeftRem: 4, heightRem: 1, dropRem: .25 } as const;

export type GarlandBox = { left: number; top: number; width: number };

/** Where the garland goes: on the bar, its right end 24 px left of both the clock and the drop's left edge, at the clock's
 *  height. Null when there is no clock or not enough room for a short garland (a narrow window). */
export function garlandBox(screen: number, rem: number, clock: ClockRect | null | undefined): GarlandBox | null {
  if (!clock || clock.width <= 0) return null;
  const drop = dropBox(screen, rem, clock);
  const right = Math.min(clock.left, drop.left) - GARLAND.gapRem * rem;
  const left = Math.max(GARLAND.minLeftRem * rem, right - GARLAND.widthRem * rem);
  const width = Math.round(right - left);
  if (width < 8 * rem) return null;
  return { left: Math.round(left), top: Math.round(clock.top + GARLAND.dropRem * rem), width };
}
