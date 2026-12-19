// Jarvis's mark: the Mark V ringless Jarvis orb (mark-v-final/svg/jarvis-orb-alone.svg): the platinum bezel and
// the five-bar heart, the bars in Jarvis's cyan (the only cyan in Core). Since 1.3.0 it lives in the living
// orb's style, with three expressions (expression.css): Rest breathes slowly, Listening keeps a quiet watch while
// you choose, Speaking pulses while his words come in. Inline, so it takes no file and follows the size it's
// given. The bezel and the bars are paths: Orbit measures an icon's paths to fit it (SectionNavigation.tsx).
import type { CSSProperties } from "react";
import { JARVIS_ALONE } from "../shell/geometry";
import { useJarvisState, type JarvisExpression } from "./state";
import "./expression.css";

export const JARVIS_CYAN = "#3FD0E0";

const { bezel, scale, bars, barWidth } = JARVIS_ALONE;
const ring = `M 128 ${128 - bezel.r} a ${bezel.r} ${bezel.r} 0 1 1 0 ${2 * bezel.r} a ${bezel.r} ${bezel.r} 0 1 1 0 ${-2 * bezel.r}`;
/** One bar as a rounded rectangle path (x, y, height in the heart's own units). */
const bar = ([x, y, height]: readonly [number, number, number]) => {
  const r = barWidth / 2;
  return `M ${x} ${y + r} a ${r} ${r} 0 0 1 ${barWidth} 0 v ${height - barWidth} a ${r} ${r} 0 0 1 ${-barWidth} 0 z`;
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
  const shown = expression ?? live;
  return <svg className={`core-jarvis-core${className ? " " + className : ""}`} viewBox="0 0 256 256" data-expression={shown}
    style={size ? { width: size, height: size, ...style } : style} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
    <circle className="cj-glow" cx="128" cy="128" r="64" />
    <path className="cj-bezel" d={ring} fill="none" stroke="#DCE4EE" strokeWidth={bezel.width} />
    <g transform={`translate(128 128) scale(${scale})`}>
      {bars.map((spec, index) => <g key={index} className="cj-bar" style={{ "--i": index } as CSSProperties}>
        <path d={bar(spec)} fill="var(--core-jarvis-cyan, #3FD0E0)" />
      </g>)}
    </g>
  </svg>;
}
