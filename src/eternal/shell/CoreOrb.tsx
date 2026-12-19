// The living Core orb: the final Mark V keyhole mark (heart, keyhole, orbit, world), alive. Built from
// Gemini's storyboard v2 (signed off 18 Dec 2026) with its four fixes: Rest never goes grey, the heart stays
// a traced 3 + 3 at 48 px and below, Loading and Searching keep a static arc and beam when motion is
// reduced, and the twelve moods share six builds. SVG and CSS only (core-orb.css); nothing animates layout.
//
//   build      moods
//   breath     1 Rest, 7 Empty (static), 12 Boot & wake (ends in Rest)
//   sweep      2 Loading
//   beam       3 Searching, 12 Boot & wake (the v7 beam, down from the heart)
//   pulse      4 Listening, 5 Jarvis speaking, 11 Music
//   flare      8 Success, 10 Confirm
//   error      6 Error
//   (+ lean)   9 Focus lean: the glow shifts toward the move and a short white line shows on that side
import { useEffect, useId, useRef, useState, type CSSProperties, type RefObject } from "react";
import {
  BEAM_CORE, CORE_LETTERS, CORE_LETTERS_BOX, CRIMSON, CRIMSON_DEEP, CRIMSON_HI, CRIMSON_SEGMENT, FRAME, FRAME_FACE,
  FRAME_INNER, FRAME_OUTER, FRAME_PLINTH, HEART_CENTER, HEART_INNER, HEART_OUTER, ORBIT_BACK, ORBIT_CENTER, ORBIT_FRONT,
  PLATINUM, SMALL_HEART_INNER, SMALL_HEART_OUTER, WORLD,
} from "./geometry";
import { useReducedMotionSetting } from "./marks";
import "./core-orb.css";

export type CoreMood = "rest" | "loading" | "searching" | "listening" | "speaking" | "error" | "empty"
  | "success" | "focus" | "confirm" | "music" | "boot";

/** At and below this height (CSS px) the heart switches to its simplified 3 + 3 drawing. */
const SMALL_PX = 48;
/** The mark's own bounds inside the 256 box (orbit and world included), with room for the focus line. */
export const ORB_VIEWBOX = "24 34 218 204";

function useSmall(ref: RefObject<SVGSVGElement | null>, enabled: boolean) {
  const [small, setSmall] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || !enabled) return;
    const measure = () => {
      const height = node.getBoundingClientRect().height;
      if (height > 0) setSmall(height <= SMALL_PX);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref, enabled]);
  return small;
}

export function CoreOrb({ mood = "rest", lean, size, label, className = "", still = false, small, style: extra }: {
  mood?: CoreMood;
  /** Focus lean: the side the focus is moving to. */
  lean?: "left" | "right";
  /** CSS height of the mark. */
  size?: string;
  label?: string;
  className?: string;
  /** Always the mood's still, as with reduced motion (Windows' animation setting gives the same). */
  still?: boolean;
  /** Force the small heart (otherwise measured: 48 px and below). */
  small?: boolean;
  style?: CSSProperties;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const reduced = useReducedMotionSetting();
  const measured = useSmall(ref, small === undefined);
  const id = "core-orb-" + useId().replace(/:/g, "");
  const style = size ? { ...extra, "--core-orb-size": size } as CSSProperties : extra;
  const isSmall = small ?? measured;
  const ellipse = ORBIT_CENTER;
  const ring = <ellipse className="co-sweep" cx={ellipse.cx} cy={ellipse.cy} rx={ellipse.rx} ry={ellipse.ry} pathLength={100}
    transform={`rotate(${ellipse.rotate} ${ellipse.cx} ${ellipse.cy})`} />;
  return <svg ref={ref} className={`core-orb ${className}`.trim()} viewBox={ORB_VIEWBOX} style={style}
    data-mood={mood} data-lean={mood === "focus" || lean ? lean ?? "right" : undefined} data-small={isSmall || undefined}
    data-still={still || reduced || undefined} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    <defs>
      <linearGradient id={`${id}-outer`} gradientUnits="userSpaceOnUse" x1="36" y1="24" x2="216" y2="236">
        <stop offset="0" stopColor="#FFFFFF" /><stop offset=".28" stopColor="#F2F7FC" /><stop offset=".62" stopColor="#C4CFD9" />
        <stop offset=".85" stopColor="#808E9F" /><stop offset="1" stopColor="#535F6F" />
      </linearGradient>
      <linearGradient id={`${id}-face`} gradientUnits="userSpaceOnUse" x1="42" y1="30" x2="210" y2="228">
        <stop offset="0" stopColor="#ECF2F8" /><stop offset=".35" stopColor="#DCE4EE" /><stop offset=".68" stopColor="#C5D0DC" />
        <stop offset=".88" stopColor="#A5B1C0" /><stop offset="1" stopColor="#8B98A9" />
      </linearGradient>
      <radialGradient id={`${id}-tube`} cx="0" cy="0" r="115" gradientUnits="userSpaceOnUse"
        gradientTransform="translate(128.32 142.47) rotate(-26.76) scale(1 0.3754)">
        <stop offset=".80" stopColor="#5A6676" /><stop offset=".88" stopColor="#C5D0DC" /><stop offset=".93" stopColor="#FFFFFF" />
        <stop offset=".97" stopColor="#A8B5C4" /><stop offset="1" stopColor="#4E5A69" />
      </radialGradient>
      <radialGradient id={`${id}-world`} cx="50%" cy="50%" r="54%" fx="30%" fy="26%">
        <stop offset="0" stopColor="#FFFFFF" /><stop offset=".22" stopColor="#FF7A8E" /><stop offset=".65" stopColor={CRIMSON} />
        <stop offset="1" stopColor="#6E1021" />
      </radialGradient>
      <radialGradient id={`${id}-aura`} cx="50%" cy="50%" r="50%">
        <stop offset="0" stopColor={CRIMSON} stopOpacity=".55" /><stop offset=".55" stopColor={CRIMSON} stopOpacity=".22" />
        <stop offset="1" stopColor={CRIMSON_DEEP} stopOpacity="0" />
      </radialGradient>
      <linearGradient id={`${id}-segment`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#A81830" /><stop offset="1" stopColor="#4A0B18" />
      </linearGradient>
      <radialGradient id={`${id}-core`} cx="50%" cy="50%" r="54%" fx="38%" fy="34%">
        <stop offset="0" stopColor="#FFFFFF" /><stop offset=".65" stopColor="#FFD4DC" /><stop offset="1" stopColor={CRIMSON_HI} />
      </radialGradient>
      {/* Stem beam v7: straight down from the heart to the base, fading as it falls. */}
      <linearGradient id={`${id}-fall`} gradientUnits="userSpaceOnUse" x1="0" y1="118" x2="0" y2="217">
        <stop offset="0" stopColor={CRIMSON} stopOpacity=".42" /><stop offset=".4" stopColor={CRIMSON} stopOpacity=".13" />
        <stop offset="1" stopColor={CRIMSON} stopOpacity="0" />
      </linearGradient>
      <linearGradient id={`${id}-core-beam`} gradientUnits="userSpaceOnUse" x1="104" y1="0" x2="152" y2="0">
        <stop offset="0" stopColor={CRIMSON_HI} stopOpacity="0" /><stop offset=".5" stopColor={CRIMSON_HI} stopOpacity=".85" />
        <stop offset="1" stopColor={CRIMSON_HI} stopOpacity="0" />
      </linearGradient>
      <linearGradient id={`${id}-core-fade`} gradientUnits="userSpaceOnUse" x1="0" y1="112" x2="0" y2="217">
        <stop offset="0" stopColor="#FFFFFF" stopOpacity="0" /><stop offset=".08" stopColor="#FFFFFF" stopOpacity="1" />
        <stop offset=".55" stopColor="#FFFFFF" stopOpacity=".45" /><stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
      </linearGradient>
      <mask id={`${id}-beam-mask`} maskUnits="userSpaceOnUse" x="0" y="0" width="256" height="256">
        <rect width="256" height="256" fill={`url(#${id}-core-fade)`} />
      </mask>
      {/* The back half of the ring passes behind the keyhole; both halves leave a gap round the world. */}
      <mask id={`${id}-back`} maskUnits="userSpaceOnUse" x="0" y="0" width="256" height="256">
        <rect width="256" height="256" fill="white" /><path d={FRAME_OUTER} fill="black" />
        <circle cx={WORLD.cx} cy={WORLD.cy} r={WORLD.gap} fill="black" />
      </mask>
      <mask id={`${id}-front`} maskUnits="userSpaceOnUse" x="0" y="0" width="256" height="256">
        <rect width="256" height="256" fill="white" /><circle cx={WORLD.cx} cy={WORLD.cy} r={WORLD.gap} fill="black" />
      </mask>
      <clipPath id={`${id}-tube-back`}><path d={ORBIT_BACK} /></clipPath>
      <clipPath id={`${id}-tube-front`}><path d={ORBIT_FRONT} /></clipPath>
    </defs>

    <g mask={`url(#${id}-back)`}>
      <path className="co-orbit" d={ORBIT_BACK} fill={`url(#${id}-tube)`} opacity=".88" />
      <path className="co-ring-glow" d={ORBIT_BACK} />
      <g clipPath={`url(#${id}-tube-back)`}>{ring}</g>
    </g>

    {/* The stem: dark inside, where the beam falls. */}
    <g className="co-stem">
      <path d={FRAME_INNER} className="co-beam-fall" fill={`url(#${id}-fall)`} />
      <path d={BEAM_CORE} className="co-beam-core" fill={`url(#${id}-core-beam)`} mask={`url(#${id}-beam-mask)`} />
    </g>

    <g className="co-frame">
      <path d={FRAME} fill={`url(#${id}-outer)`} fillRule="evenodd" />
      <path d={FRAME_FACE} fill={`url(#${id}-face)`} fillRule="evenodd" className="co-frame-face" />
      <path d={FRAME_PLINTH} fill="#3A4452" />
    </g>

    <g transform={`translate(${HEART_CENTER.x} ${HEART_CENTER.y})`}>
      <g className="co-glow"><circle className="co-aura" r="44" fill={`url(#${id}-aura)`} /></g>
      <circle className="co-halo" r="36" />
      <g className="co-heart">
        <g className="co-heart-full">
          <circle r="26.61" fill={CRIMSON_DEEP} />
          {HEART_OUTER.map((d) => <path key={d} d={d} fill={`url(#${id}-segment)`} stroke={CRIMSON_HI} strokeWidth="1.78" />)}
          {HEART_INNER.map((d) => <path key={d} className="co-inner" d={d} fill={CRIMSON} />)}
          <circle r="9.53" fill="none" stroke={CRIMSON_HI} strokeWidth="2.93" />
          <circle className="co-core" r="8.07" fill={`url(#${id}-core)`} />
        </g>
        <g className="co-heart-small">
          <circle r="34" fill="#1A0408" />
          {SMALL_HEART_OUTER.map((d) => <path key={d} d={d} fill={CRIMSON_SEGMENT} stroke={CRIMSON} strokeWidth="2" />)}
          {SMALL_HEART_INNER.map((d) => <path key={d} className="co-inner" d={d} fill={CRIMSON} />)}
          <circle className="co-core" r="7.5" fill="#FFFFFF" />
        </g>
      </g>
    </g>

    <g mask={`url(#${id}-front)`}>
      <path className="co-orbit" d={ORBIT_FRONT} fill={`url(#${id}-tube)`} />
      <path className="co-ring-glow" d={ORBIT_FRONT} />
      <g clipPath={`url(#${id}-tube-front)`}>{ring}</g>
    </g>

    {/* The ring's gap round the world is cut by the masks, so the mark sits on any background. */}
    <g className="co-world">
      <circle cx={WORLD.cx} cy={WORLD.cy} r={WORLD.r} fill={`url(#${id}-world)`} />
    </g>
    <rect className="co-lean-line" x="108" y="241" width="40" height="5" rx="2.5" />
  </svg>;
}

/** CORE beside the orb: the animated wordmark, where Aster drew «aster». */
export function CoreWordmark({ mood = "rest", size, label, className = "", lettersClassName = "" }: {
  mood?: CoreMood; size?: string; label?: string; className?: string; lettersClassName?: string;
}) {
  const style = size ? { "--core-orb-size": size } as CSSProperties : undefined;
  return <span className={`core-wordmark ${className}`.trim()} style={style} role={label ? "img" : undefined} aria-label={label}
    aria-hidden={label ? undefined : true}>
    <CoreOrb mood={mood} className="core-wordmark-orb" />
    <CoreLetters className={lettersClassName} />
  </span>;
}

export function CoreLetters({ className = "" }: { className?: string }) {
  return <svg className={`core-letters ${className}`.trim()} viewBox={`0 0 ${CORE_LETTERS_BOX.width} ${CORE_LETTERS_BOX.height}`}
    aria-hidden="true">
    {CORE_LETTERS.map((d) => <path key={d} d={d} fillRule="evenodd" />)}
  </svg>;
}

/**
 * The orb for 16 to 24 px (inline loaders, next to a line of text): the micro mark (bezel and heart, no
 * keyhole) with Loading's light running round the bezel. No hooks and no gradients, so one per cover is free.
 */
export function CoreMicro({ mood = "loading", className = "" }: { mood?: "loading" | "rest"; className?: string }) {
  return <svg className={`core-orb core-micro ${className}`.trim()} viewBox="28 28 200 200" data-mood={mood} aria-hidden="true">
    <circle cx="128" cy="128" r="83" fill="none" stroke={PLATINUM} strokeWidth="20" />
    {mood === "loading" && <circle className="co-micro-sweep" cx="128" cy="128" r="83" pathLength={100} />}
    <g transform="translate(128 128) scale(1.55)">
      {SMALL_HEART_OUTER.map((d) => <path key={d} d={d} fill={CRIMSON} />)}
      {SMALL_HEART_INNER.map((d) => <path key={d} d={d} fill={CRIMSON} />)}
      <circle r="7.5" fill="#FFFFFF" />
    </g>
  </svg>;
}
