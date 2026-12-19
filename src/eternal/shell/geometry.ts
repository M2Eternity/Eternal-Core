// Core's Mark V geometry, copied from the final logo files (src/eternal/brand/core-keyhole-hero.svg and
// core-by-eternal-horizontal.svg, 13 Dec 2026). All in the marks' own 256 × 256 box. Do not edit by hand:
// take new values from the brand files if the marks change.

/** The keyhole: outer outline and the inner cut (even-odd). */
export const FRAME_OUTER = "M 92.0 147.34 A 61.08 61.08 0 1 1 164.0 147.34 L 183.91 234.92 L 72.09 234.92 Z";
export const FRAME_INNER = "M 111.35 138.32 A 43.62 43.62 0 1 1 144.65 138.32 L 162.34 217.53 L 93.66 217.53 Z";
export const FRAME = `${FRAME_OUTER} ${FRAME_INNER}`;
/** The bevel band and the plinth of the hero mark. */
export const FRAME_FACE = "M 99.08 144.54 A 54.79 54.79 0 1 1 156.92 144.54 L 176.04 228.64 L 79.96 228.64 Z M 108.2 139.91 A 46.35 46.35 0 1 1 147.8 139.91 L 165.74 220.26 L 90.26 220.26 Z";
export const FRAME_PLINTH = "M 72.09 234.92 L 79.96 228.64 L 176.04 228.64 L 183.91 234.92 Z";
export const FRAME_LIP = "M 108.2 139.91 A 46.35 46.35 0 1 1 147.8 139.91 L 165.74 220.26 L 90.26 220.26 Z M 111.35 138.32 A 43.62 43.62 0 1 1 144.65 138.32 L 162.34 217.53 L 93.66 217.53 Z";

/** The orbit ring, as the two tube halves the mark draws (the back half passes behind the keyhole). */
export const ORBIT_BACK = "M 28.58 194.77 A 112.65 45.86 -26.76 0 1 107.86 101.9 A 112.65 45.86 -26.76 0 1 229.67 93.37 L 219.42 97.23 A 101.76 34.65 -26.76 0 0 112.53 111.16 A 101.76 34.65 -26.76 0 0 37.78 188.82 Z";
export const ORBIT_FRONT = "M 229.1 92.12 A 112.65 45.86 -26.76 0 1 149.16 183.79 A 112.65 45.86 -26.76 0 1 27.92 193.57 L 37.27 187.91 A 101.76 34.65 -26.76 0 0 143.73 173.03 A 101.76 34.65 -26.76 0 0 218.99 96.28 Z";
/** The centre line of the tube, for the light that runs round the ring (Loading). */
export const ORBIT_CENTER = { cx: 128.32, cy: 142.47, rx: 107.2, ry: 40.25, rotate: -26.76 };
/** The small world on the ring. */
export const WORLD = { cx: 223.4, cy: 97.71, r: 13.43, gap: 15.3 };

/** The heart sits at (128, 98). Three outer segments and three inner ones, a ring and the white core. */
export const HEART_CENTER = { x: 128, y: 98 };
export const HEART_OUTER = [
  "M -8.22 -32.98 A 33.98 33.98 0 0 0 -32.67 9.37 L -22.36 6.41 A 23.26 23.26 0 0 1 -5.63 -22.57 Z",
  "M -24.45 23.61 A 33.98 33.98 0 0 0 24.45 23.61 L 16.73 16.16 A 23.26 23.26 0 0 1 -16.73 16.16 Z",
  "M 32.67 9.37 A 33.98 33.98 0 0 0 8.22 -32.98 L 5.63 -22.57 A 23.26 23.26 0 0 1 22.36 6.41 Z",
];
export const HEART_INNER = [
  "M 16.29 -13.67 A 21.27 21.27 0 0 0 -16.29 -13.67 L -9.95 -8.35 A 12.99 12.99 0 0 1 9.95 -8.35 Z",
  "M -19.98 -7.27 A 21.27 21.27 0 0 0 -3.69 20.94 L -2.26 12.79 A 12.99 12.99 0 0 1 -12.21 -4.44 Z",
  "M 3.69 20.94 A 21.27 21.27 0 0 0 19.98 -7.27 L 12.21 -4.44 A 12.99 12.99 0 0 1 2.26 12.79 Z",
];

/** One ring segment from `from`° to `to`° (0° = right, clockwise), between radii r1 and r2. */
function segment(from: number, to: number, r1: number, r2: number) {
  const point = (angle: number, r: number) => {
    const rad = angle * Math.PI / 180;
    return `${(r * Math.cos(rad)).toFixed(2)} ${(r * Math.sin(rad)).toFixed(2)}`;
  };
  const large = to - from > 180 ? 1 : 0;
  return `M ${point(from, r2)} A ${r2} ${r2} 0 ${large} 1 ${point(to, r2)} L ${point(to, r1)} A ${r1} ${r1} 0 ${large} 0 ${point(from, r1)} Z`;
}

/**
 * The small heart (48 px and below, signed-off fix): the same traced 3 + 3, drawn solid and with wider
 * gaps, so the inner three stay three pieces instead of closing into a triangle. Outer pieces are
 * centred where the full mark's are (-150°, 90°, -30°), inner ones between them (-90°, 30°, 150°).
 */
export const SMALL_HEART_OUTER = [-150, 90, -30].map((centre) => segment(centre - 38, centre + 38, 22.5, 35));
export const SMALL_HEART_INNER = [-90, 30, 150].map((centre) => segment(centre - 33, centre + 33, 11.5, 20.5));

/** CORE, the wordmark's letters (core-by-eternal-horizontal.svg), in a 174 × 40 box. */
export const CORE_LETTERS = [
  "M 0 11 C 0 4.2 4.5 0 11.5 0 H 32 V 6.6 H 12.2 C 9 6.6 7.2 8.4 7.2 11.6 V 28.4 C 7.2 31.6 9 33.4 12.2 33.4 H 32 V 40 H 11.5 C 4.5 40 0 35.8 0 29 Z",
  "M 44 11 C 44 4.2 48.5 0 55.5 0 H 68.5 C 75.5 0 80 4.2 80 11 V 29 C 80 35.8 75.5 40 68.5 40 H 55.5 C 48.5 40 44 35.8 44 29 Z M 51.2 11.6 V 28.4 C 51.2 31.6 53 33.4 56.2 33.4 H 67.8 C 71 33.4 72.8 31.6 72.8 28.4 V 11.6 C 72.8 8.4 71 6.6 67.8 6.6 H 56.2 C 53 6.6 51.2 8.4 51.2 11.6 Z",
  "M 94 0 H 118 C 124.8 0 129 4.2 129 10.8 C 129 16 125.8 19.8 120.5 21.2 L 130 40 H 121.8 L 113 22.6 H 101.2 V 40 H 94 Z M 101.2 6.6 V 16.2 H 117.2 C 120.2 16.2 121.8 14.4 121.8 11.4 C 121.8 8.4 120.2 6.6 117.2 6.6 Z",
  "M 142 0 H 174 V 6.6 H 149.2 V 16.5 H 170 V 23.1 H 149.2 V 33.4 H 174 V 40 H 142 Z",
];
export const CORE_LETTERS_BOX = { width: 174, height: 40 };

/** Stem beam v7 (Vonn, 13 Dec: kept for animations): light falling straight down from the heart. */
export const BEAM_CORE = "M 119 120 L 137 120 L 152 217 L 104 217 Z";

export const CRIMSON = "#E0314A";
export const CRIMSON_HI = "#FF5C77";
export const CRIMSON_DEEP = "#4A1120";
export const CRIMSON_SEGMENT = "#6E1526";
export const PLATINUM = "#DCE4EE";
export const JARVIS_CYAN = "#3FD0E0";

// ---- The round orb (Core 1.3.0): core-orb-hero.svg as tuned for the morph (signed off 19 Dec 2026: ring tube
// 7.5 → 10, the gap round it 14 → 16.5, ball 10.5 → 12). Its heart is the keyhole's heart, scaled 1.32, at
// (128, 128). The keyhole is drawn 30 units lower in the same box, so the two hearts fall on the same spot.

/** How far the keyhole is moved down so its heart (128, 98) sits on the orb's (128, 128). */
export const KEYHOLE_SHIFT = 30;
export const ORB = {
  cx: 128, cy: 128,
  /** The platinum bezel round the heart. */
  bezel: { r: 70, width: 13.5 },
  /** The back half of the ring hides behind this disc. */
  backMask: 79.25,
  ring: { cx: 128, cy: 146, rx: 110, ry: 34, rotate: -19.5, width: 10, gap: 16.5 },
  ball: { cx: 231.69, cy: 109.28, r: 12, gap: 16.5 },
  heartScale: 1.32,
};
/** The ring's back (upper) and front (lower) halves, drawn in the ring's own rotated frame. */
export const ORB_RING_BACK = "M 18 146 A 110 34 0 0 1 238 146";
export const ORB_RING_FRONT = "M 238 146 A 110 34 0 0 1 18 146";

/** A point on the ring's centre line; 0° is the right end, 90° the front (lowest), 180° the left end. */
export function orbRingPoint(degrees: number) {
  const tilt = ORB.ring.rotate * Math.PI / 180;
  const t = degrees * Math.PI / 180;
  const { cx, cy, rx, ry } = ORB.ring;
  return {
    x: cx + rx * Math.cos(t) * Math.cos(tilt) - ry * Math.sin(t) * Math.sin(tilt),
    y: cy + rx * Math.cos(t) * Math.sin(tilt) + ry * Math.sin(t) * Math.cos(tilt),
  };
}

/** The keyhole's world, in the shared box (moved down with the keyhole). */
export const KEYHOLE_WORLD = { cx: WORLD.cx, cy: WORLD.cy + KEYHOLE_SHIFT, r: WORLD.r };

/** The beam rebuilt (1.3.0): from the heart (98 in the keyhole's own units) to the stem's tip (214). */
export const BEAM = { top: 98, tip: 214 };

/** Jarvis's ringless mark (mark-v-final jarvis-orb-alone.svg): bezel and five bars. */
export const JARVIS_ALONE = {
  bezel: { r: 83, width: 14.75 },
  scale: 1.57,
  bars: [[-27.9, -8, 16], [-15.9, -18, 36], [-3.9, -26, 52], [8.1, -18, 36], [20.1, -8, 16]] as const,
  barWidth: 7.8,
};
