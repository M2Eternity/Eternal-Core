// Core 4.1.0: where the D-pad goes among a section's items (hubFocus.ts), on plain boxes so a test can try it.
export type Dir = "up" | "down" | "left" | "right";
export type Box = { id: string; left: number; top: number; width: number; height: number };

/** The nearest whose centre lies that way. Rows first: something in the same row or column wins over something nearer on the slant.
 *  Up and down, what lies right under or over it counts as its column however wide it is: the line on the finish card, as wide as
 *  the card, was passed over for the button under it and couldn't be reached. */
export function nearestOf(items: readonly Box[], from: string | null, dir: Dir): string | null {
  const here = items.find((item) => item.id === from);
  if (!here) return items[0]?.id ?? null;
  const upright = dir === "up" || dir === "down";
  let best: { id: string; score: number } | null = null;
  for (const item of items) {
    if (item.id === from) continue;
    const x = item.left + item.width / 2 - here.left - here.width / 2, y = item.top + item.height / 2 - here.top - here.height / 2;
    const along = dir === "left" ? -x : dir === "right" ? x : dir === "up" ? -y : y;
    if (along <= 4) continue;
    const under = upright && item.left < here.left + here.width && here.left < item.left + item.width;
    const score = along + Math.abs(upright ? x : y) * (under ? .25 : 2.5);
    if (!best || score < best.score) best = { id: item.id, score };
  }
  return best?.id ?? null;
}
