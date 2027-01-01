// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { BRAND_YELLOW, COUNTER, COUNTER_PATH, MONOGRAM_BOX, MONOGRAM_PATH } from "../brandMark";
import { Stage, type Place, type Scene } from "./stage";
import "./assistant.css";

/** Aster's mascot while somebody talks with it, and the two bubbles. It takes no focus and no click. */
export function AssistantStage({ scene, place, light = false, listen, gone, close }: {
  scene: Scene; place: () => Place;
  /** On a light page the letter is dark and the bubbles change places. Over a game the mascot is always light. */
  light?: boolean;
  /** The voices' levels, from where this window gets them. */
  listen: (level: (who: "person" | "aster", value: number) => void) => () => void;
  gone: () => void;
  /** The button that sends it away, beside its answer. */
  close: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null), stage = useRef<Stage>(null);
  const latest = useRef({ place, gone });
  latest.current = { place, gone };
  useLayoutEffect(() => {
    const made = stage.current = new Stage(root.current!, () => latest.current.place(), () => latest.current.gone());
    const stand = () => made.stand();
    window.addEventListener("resize", stand);
    return () => { window.removeEventListener("resize", stand); made.stop(); stage.current = null; };
  }, []);
  useEffect(() => listen((who, value) => stage.current?.level(who, value)), [listen]);
  useLayoutEffect(() => { stage.current?.show(scene); }, [scene]);
  const { width, height } = MONOGRAM_BOX;
  return <div ref={root} className="assistant-stage" data-light={light || undefined}>
    <div className="assistant-world">
      <div className="assistant-shade" />
      <svg data-part="mark" className="assistant-mark" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        <defs>
          <radialGradient id="assistant-glow">
            <stop offset="0" stopColor="var(--light)" stopOpacity=".85" /><stop offset=".28" stopColor="var(--light)" stopOpacity=".42" />
            <stop offset=".6" stopColor="var(--light)" stopOpacity=".12" /><stop offset="1" stopColor="var(--light)" stopOpacity="0" />
          </radialGradient>
          <clipPath id="assistant-socket"><path d={COUNTER_PATH} /></clipPath>
          <clipPath id="assistant-lids"><path d={COUNTER_PATH} transform="translate(52 56) scale(1.07) translate(-52 -56)" /></clipPath>
        </defs>
        <circle data-part="halo" r="100" fill="url(#assistant-glow)" opacity="0" />
        <path className="assistant-letter" d={MONOGRAM_PATH} />
        <g clipPath="url(#assistant-socket)"><circle data-part="inside" r="46" fill="url(#assistant-glow)" opacity="0" /><circle data-part="pupil" className="assistant-pupil" /></g>
        <g clipPath="url(#assistant-lids)" className="assistant-letter">
          <rect data-part="upper" x={COUNTER.left - 8} y={COUNTER.top - 7.9} width={COUNTER.right - COUNTER.left + 16} /><path data-part="lower" />
        </g>
      </svg>
      <svg className="assistant-sky" viewBox="0 0 1400 340" aria-hidden="true">
        <defs><radialGradient id="assistant-star">
          <stop offset="0" stopColor="#fff" /><stop offset=".16" stopColor="#FFE68A" /><stop offset=".3" stopColor={BRAND_YELLOW} stopOpacity=".55" /><stop offset="1" stopColor={BRAND_YELLOW} stopOpacity="0" />
        </radialGradient>
          <radialGradient id="assistant-bloom">
            <stop offset="0" stopColor="#fff" stopOpacity=".95" /><stop offset=".07" stopColor="#FFEFB8" stopOpacity=".8" /><stop offset=".2" stopColor={BRAND_YELLOW} stopOpacity=".42" />
            <stop offset=".45" stopColor={BRAND_YELLOW} stopOpacity=".13" /><stop offset=".72" stopColor={BRAND_YELLOW} stopOpacity=".03" /><stop offset="1" stopColor={BRAND_YELLOW} stopOpacity="0" />
          </radialGradient>
          <radialGradient id="assistant-wave">
            <stop offset=".5" stopColor={BRAND_YELLOW} stopOpacity="0" /><stop offset=".8" stopColor={BRAND_YELLOW} stopOpacity=".12" /><stop offset=".93" stopColor="#FFE27A" stopOpacity=".62" />
            <stop offset=".97" stopColor="#FFE27A" stopOpacity=".2" /><stop offset="1" stopColor={BRAND_YELLOW} stopOpacity="0" />
          </radialGradient></defs>
        <circle data-part="wave" fill="url(#assistant-wave)" opacity="0" /><circle data-part="bloom" fill="url(#assistant-bloom)" opacity="0" />
        <path data-part="tail" fill={BRAND_YELLOW} opacity="0" /><path data-part="core" fill="#fff6d6" opacity="0" />
        <path data-part="grains" fill="#ffe07a" opacity="0" /><ellipse data-part="flare" fill="url(#assistant-bloom)" opacity="0" />
        <circle data-part="star" r="26" fill="url(#assistant-star)" opacity="0" />
      </svg>
      <div className="assistant-line"><div className="assistant-bubble is-away" /><div className="assistant-close" aria-hidden="true">{close}</div></div>
    </div>
  </div>;
}
