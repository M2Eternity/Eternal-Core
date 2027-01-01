// Core 4.1.0 (his 4.0.1 tour 9 and 34): the letters and icons of the top bar read on any picture by themselves, with no shade,
// plate or glow behind them: white, or near-black where the picture under that corner is bright. Pure (no value imports), so
// barTone.test.mjs runs it; barTone.ts reads the picture and sets the two corners.

export type Tone = "light" | "ink";
/** White turns near-black above the first and comes back below the second, so a picture near the line never flickers. At .36 of
 *  full light white letters fall under 2.6:1 and near-black ones reach 8:1. */
export const INK_ABOVE = .36;
export const LIGHT_BELOW = .28;

const linear = (channel: number) => { const v = channel / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };
/** How bright a spot reads (WCAG relative luminance, 0 to 1). */
export const luminance = (r: number, g: number, b: number) => .2126 * linear(r) + .7152 * linear(g) + .0722 * linear(b);

export function toneFor(light: number | null, now: Tone): Tone {
  if (light === null) return "light";
  return light > INK_ABOVE ? "ink" : light < LIGHT_BELOW ? "light" : now;
}

export type Rect = { left: number; top: number; width: number; height: number };
/** The part of a picture (in its own 0 to 1) that shows under `spot`, for a picture that fills `box` as CSS "cover" does, kept
 *  at `x`, `y` (0 to 1). Null when the spot is off the picture. */
export function pictureSpot(spot: Rect, box: Rect, natural: { width: number; height: number }, x = .5, y = 0): Rect | null {
  if (!natural.width || !natural.height || !box.width || !box.height) return null;
  const scale = Math.max(box.width / natural.width, box.height / natural.height);
  const width = natural.width * scale, height = natural.height * scale;
  const left = box.left + (box.width - width) * x, top = box.top + (box.height - height) * y;
  const from = { x: Math.max(0, (spot.left - left) / width), y: Math.max(0, (spot.top - top) / height) };
  const to = { x: Math.min(1, (spot.left + spot.width - left) / width), y: Math.min(1, (spot.top + spot.height - top) / height) };
  return to.x > from.x && to.y > from.y ? { left: from.x, top: from.y, width: to.x - from.x, height: to.y - from.y } : null;
}

/** The mean light of that part, from a small copy of the picture (RGBA, `width` by `height`). See-through pixels are black. */
export function meanLight(pixels: ArrayLike<number>, width: number, height: number, part: Rect): number {
  const x0 = Math.min(width - 1, Math.floor(part.left * width)), x1 = Math.max(x0 + 1, Math.min(width, Math.ceil((part.left + part.width) * width)));
  const y0 = Math.min(height - 1, Math.floor(part.top * height)), y1 = Math.max(y0 + 1, Math.min(height, Math.ceil((part.top + part.height) * height)));
  let sum = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const at = (y * width + x) * 4;
    sum += luminance(pixels[at], pixels[at + 1], pixels[at + 2]) * pixels[at + 3] / 255;
  }
  return sum / ((x1 - x0) * (y1 - y0));
}
