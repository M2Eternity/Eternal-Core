// Core 1.4.0: the new boot (T13Boot, signed off 20 Dec). The stars warp in from beyond the edges and settle, the
// keyhole comes up and its beam lands, then the keyhole turns into the orb (the 1.3.0 morph round the fixed heart)
// and flies to its place in the top bar, where the real orb takes over as the startup screen fades.
//
// Used for Core's start (AsterIntro's stand-in, while the welcome screen waits for Home) and for waking from sleep
// (shell/CoreBrand.tsx). At start the flight waits for the welcome screen to leave, so a slow start holds the orb
// in the middle instead of flying to an empty bar; any press leaves early, as Aster's welcome does. Reduce Motion:
// the keyhole as a still, then the usual fade.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { CoreOrb } from "../shell/CoreOrb";
import { useReducedMotionSetting } from "../shell/marks";
import { topBarOrbRect } from "./common";
import { WarpField } from "./WarpField";
import "./motion.css";

/** How long the start waits before the welcome may leave (App adds Aster's 500 ms): the beam has landed and the
 *  keyhole has become the orb by then. */
export const CORE_BOOT_MS = 3300;
const KEY_AT = 600;
const ORB_AT = 2750;
const READY_AT = 3350;
export const BOOT_FLY_MS = 820;

type Stage = "stars" | "key" | "orb" | "fly";

export function CoreBoot({ label, wake = false }: { label?: string; wake?: boolean }) {
  const reduced = useReducedMotionSetting();
  const root = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage>(reduced ? "key" : "stars");
  const [flight, setFlight] = useState<CSSProperties | undefined>();

  useEffect(() => {
    if (reduced) return;
    const timers = [
      window.setTimeout(() => setStage((now) => now === "stars" ? "key" : now), KEY_AT),
      window.setTimeout(() => setStage((now) => now === "key" ? "orb" : now), ORB_AT),
    ];
    if (wake) timers.push(window.setTimeout(() => setStage("fly"), READY_AT));
    return () => timers.forEach(window.clearTimeout);
  }, [reduced, wake]);

  // At start: the welcome screen leaving (its data-leaving) is the cue to fly.
  useEffect(() => {
    if (wake || reduced) return;
    const welcome = root.current?.closest(".startup-welcome");
    if (!welcome) return;
    const check = () => { if (welcome.hasAttribute("data-leaving")) setStage("fly"); };
    check();
    const observer = new MutationObserver(check);
    observer.observe(welcome, { attributes: true, attributeFilter: ["data-leaving"] });
    return () => observer.disconnect();
  }, [wake, reduced]);

  // The flight: from the middle to the top bar's orb (both are drawn in the same 256 box, so one transform lands it).
  useLayoutEffect(() => {
    if (stage !== "fly" || !mark.current) return;
    const from = mark.current.getBoundingClientRect();
    const to = topBarOrbRect();
    if (!to || !from.width) { setFlight({ opacity: 0, transition: "opacity .5s ease" }); return; }
    const scale = to.width / from.width;
    const x = to.left + to.width / 2 - (from.left + from.width / 2);
    const y = to.top + to.height / 2 - (from.top + from.height / 2);
    setFlight({ transform: `translate(${x}px, ${y}px) scale(${scale})` });
  }, [stage]);

  const keyhole = stage === "key" || stage === "stars";
  return <div ref={root} className="core-boot" data-stage={stage} data-wake={wake || undefined} role="img" aria-label={label ?? "Core"}>
    <WarpField mode={reduced ? "rest" : "in"} duration={1500} crimson={14} originY={.5} />
    <div ref={mark} className="core-boot-mark" style={flight}>
      {stage !== "stars" && <CoreOrb mood={keyhole ? "boot" : "rest"} form={keyhole ? "keyhole" : "orb"} box="full"
        className="core-boot-orb" still={reduced} />}
    </div>
  </div>;
}
