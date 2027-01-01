// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { useId } from "react";

// Aster Vision (Andrea, 28 Dec): Tabler «app-window» with the «a» in front of it. The mask keeps a clear edge
// around the letter, its hole included, so the two never touch at any size.
const WINDOW = ["M3 7a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-10", "M6 8h.01", "M9 8h.01"];
const WINDOW_AT = "translate(-.8 -1.4) scale(.875)";
// Core 4.1.0 (NOTICE.md 4): Core's round mark, a ring with its light inside, where Aster's «a» stood.
const RING = { cx: 54, cy: 56, r: 42, width: 20 };
const LETTER_AT = "translate(10.4 10.2) scale(.125)";

/** The drawing alone, for a place that brings its own 24 × 24 svg. */
export function AsterVisionMark() {
  const mask = "aster-vision-" + useId().replace(/:/g, "");
  return <>
    <mask id={mask} maskUnits="userSpaceOnUse" x="-4" y="-4" width="32" height="32">
      <rect x="-4" y="-4" width="32" height="32" fill="#fff" stroke="none" />
      <g transform={LETTER_AT} fill="#000">
        <circle cx={RING.cx} cy={RING.cy} r={RING.r + RING.width / 2 + 13.6} stroke="none" />
      </g>
    </mask>
    <g mask={`url(#${mask})`}>
      <g transform={WINDOW_AT} fill="none" stroke="currentColor" strokeWidth={1.77} strokeLinecap="round" strokeLinejoin="round">
        {WINDOW.map((d) => <path key={d} d={d} />)}
      </g>
    </g>
    <g transform={LETTER_AT} stroke="none">
      <circle cx={RING.cx} cy={RING.cy} r={RING.r} fill="none" stroke="currentColor" strokeWidth={RING.width} />
      <circle cx={RING.cx} cy={RING.cy} r={15} style={{ fill: "var(--accent)" }} />
    </g>
  </>;
}

export function AsterVisionIcon() {
  return <svg className="aster-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><AsterVisionMark /></svg>;
}
