// Jarvis's mark: the Mark V ringless Jarvis orb (mark-v-final/svg/jarvis-orb-alone.svg): the platinum bezel and
// the five-bar heart, the bars in Jarvis's cyan (the only cyan in Core). Since 1.3.0 it lives in the living
// orb's style, with three expressions (expression.css): Rest breathes slowly, Listening keeps a quiet watch while
// you choose, Speaking pulses while his words come in. Inline, so it takes no file and follows the size it's
// given. The bezel and the bars are paths: Orbit measures an icon's paths to fit it (SectionNavigation.tsx).
// 1.4.0: the bars are drawn in the mark's own 256 grid (no scaled group). getBBox() leaves out a parent's
// transform, so Orbit used to measure the bars round 0,0 and sized the mark small and off-centre.
import type { CSSProperties } from "react";
import { JARVIS_ALONE } from "../shell/geometry";
import { useJarvisState, type JarvisExpression } from "./state";
import "./expression.css";

export const JARVIS_CYAN = "#3FD0E0";

const { bezel, scale, bars, barWidth } = JARVIS_ALONE;
const ring = `M 128 ${128 - bezel.r} a ${bezel.r} ${bezel.r} 0 1 1 0 ${2 * bezel.r} a ${bezel.r} ${bezel.r} 0 1 1 0 ${-2 * bezel.r}`;
/** One bar as a rounded rectangle path, from the heart's own units (x, y, height round its centre) into the
 *  256 grid the bezel is drawn in. */
const bar = ([x, y, height]: readonly [number, number, number]) => {
  const width = barWidth * scale;
  const r = width / 2;
  const left = 128 + x * scale, top = 128 + y * scale, tall = height * scale;
  const n = (value: number) => Number(value.toFixed(3));
  return `M ${n(left)} ${n(top + r)} a ${n(r)} ${n(r)} 0 0 1 ${n(width)} 0 v ${n(tall - width)} a ${n(r)} ${n(r)} 0 0 1 ${n(-width)} 0 z`;
};

export function JarvisCore({ size, expression, className = "", title, style }: {
  /** CSS width and height; left out, the stylesheet sizes it (Orbit's icons). */
  size?: string;
  /** Rest, listening or speaking; by default what Jarvis is doing now (state.ts). */
  expression?: JarvisExpression;
  className?: string;
  title?: string;
  style?: CSSProperties;
}) {
  const live = useJarvisState((state) => state.expression);
  const moment = useJarvisState((state) => state.moment);
  const shown = expression ?? live;
  return <svg className={`core-jarvis-core${className ? " " + className : ""}`} viewBox="0 0 256 256" data-expression={shown}
    data-moment={expression ? undefined : moment ?? undefined}
    style={size ? { width: size, height: size, ...style } : style} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
    <circle className="cj-glow" cx="128" cy="128" r="64" />
    <g className="cj-body">
      <path className="cj-bezel" d={ring} fill="none" stroke="#DCE4EE" strokeWidth={bezel.width} />
      {bars.map((spec, index) => <g key={index} className="cj-bar" style={{ "--i": index } as CSSProperties}>
        <path d={bar(spec)} fill="var(--core-jarvis-cyan, #3FD0E0)" />
      </g>)}
    </g>
    {/* 1.4.0's looks (expression.css). Circles and a polygon, not paths, so Orbit's measure ignores them. */}
    <circle className="cj-think" cx="128" cy="128" r={bezel.r} pathLength={100} />
    <circle className="cj-pop" cx="128" cy="128" r={bezel.r + 10} />
    <polygon className="cj-spark" points="214,22 218.4,38.4 234,42 218.4,45.6 214,62 209.6,45.6 194,42 209.6,38.4" />
  </svg>;
}
