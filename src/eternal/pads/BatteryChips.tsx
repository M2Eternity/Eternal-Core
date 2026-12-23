// Core 3.1.0 (review A3, board Tour30Battery): Core's battery chip, one per controller: the pad's own small outline, its
// player number, the percent and a slim bar, a bolt while it charges, amber under 20%; a wired pad says Wired with a plug.
// In the Control Center's top row (in place of Aster's tiny bar) and under the clock in the Activities drop. Aster mode keeps
// Aster's own (components/ControllerBatteries.tsx).
import type { ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useControllerBatteries } from "../../controllerBatteryState";
import { ControllerBatteries } from "../../components/ControllerBatteries";
import { t } from "../../i18n";
import { useCoreMarks } from "../shell/marks";
import { padButtons } from "../controls/padButtons";
import { CURVE, SEC } from "../look/motion";
import { chipFor } from "./battery";
import { usePadKinds } from "./batteryWatch";
import "./battery-chips.css";

const OUTLINES: Record<string, ReactNode> = {
  dualsense: <><path d="M9 7h14c3 0 5 2 5.6 5l1.6 8c.5 2.6-2.3 4.3-4.2 2.4L22.5 19h-13l-3.5 3.4c-1.9 1.9-4.7.2-4.2-2.4l1.6-8C4 9 6 7 9 7z" /><circle cx="11" cy="15" r="1.6" /><circle cx="21" cy="15" r="1.6" /><path d="M13 10.5h6" /></>,
  steam: <><path d="M7 8h18c2.7 0 4.6 2.2 4.3 4.9l-.8 7c-.3 2.6-3.4 3.6-5.2 1.7L21 19H11l-2.3 2.6c-1.8 1.9-4.9.9-5.2-1.7l-.8-7C2.4 10.2 4.3 8 7 8z" /><rect x="7" y="11" width="5.5" height="5.5" rx="1.5" /><rect x="19.5" y="11" width="5.5" height="5.5" rx="1.5" /></>,
  xbox: <><path d="M8 8h16c3 0 5 2.4 5.4 5.4l.9 6.4c.4 2.6-2.4 4-4.2 2.2L23 19H9l-3.1 3c-1.8 1.8-4.6.4-4.2-2.2l.9-6.4C3 10.4 5 8 8 8z" /><circle cx="10" cy="13" r="1.3" /><circle cx="20" cy="17" r="1.3" /><path d="M12 17h-3M10.5 15.5v3" /></>,
  retro: <><path d="M9 8h14c3.2 0 5.3 2.6 5.8 5.6l1.1 6.4c.4 2.6-2.5 4.2-4.4 2.3L22 19H10l-3.5 3.3c-1.9 1.9-4.8.3-4.4-2.3l1.1-6.4C3.7 10.6 5.8 8 9 8z" /><circle cx="16" cy="11.5" r="1.8" /><circle cx="10.5" cy="13.5" r="1.4" /><circle cx="21.5" cy="16.5" r="1.4" /></>,
  arcade: <><rect x="3" y="9" width="26" height="12" rx="3" /><circle cx="9" cy="15" r="2" /><circle cx="17" cy="13" r="1.3" /><circle cx="21" cy="13" r="1.3" /><circle cx="25" cy="13" r="1.3" /><circle cx="17" cy="17" r="1.3" /><circle cx="21" cy="17" r="1.3" /></>,
  wiimote: <><rect x="11" y="3" width="10" height="22" rx="3" /><path d="M16 7v4M14 9h4" /><circle cx="16" cy="16" r="1.4" /></>,
};
const OUTLINE_OF: Record<string, keyof typeof OUTLINES> = {
  dualsense: "dualsense", steam: "steam", steam2026: "steam", xbox: "xbox", pro3: "xbox", generic: "xbox",
  n64: "retro", gamecube: "retro", arcade: "arcade", wiimote: "wiimote",
};

function Outline({ kind }: { kind: string | undefined }) {
  return <svg className="core-bat-pad" viewBox="0 0 32 28" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"
    strokeLinecap="round" aria-hidden="true">{OUTLINES[OUTLINE_OF[kind ?? "generic"] ?? "xbox"]}</svg>;
}
const Bolt = () => <svg className="core-bat-bolt" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
  strokeLinejoin="round" aria-hidden="true"><path d="M13 3L5 14h6l-1 7 8-11h-6z" /></svg>;
const Plug = () => <svg className="core-bat-plug" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
  aria-hidden="true"><path d="M9 3v5M15 3v5M7 8h10v4a5 5 0 0 1-10 0zM12 17v4" /></svg>;

/** Core's chips (or Aster's own bar in Aster mode). `where` only names the place for its CSS. */
export function BatteryChips({ where }: { where: "cc" | "drop" }) {
  const core = useCoreMarks();
  const pads = useControllerBatteries();
  const kinds = usePadKinds((state) => state.kinds);
  const reduced = useReducedMotion();
  if (!core) return where === "cc" ? <ControllerBatteries /> : null;
  const shown = pads.filter((pad) => pad.battery.kind !== "unknown" || !!kinds[pad.id]);
  const transition = { duration: reduced ? SEC.fast : SEC.base, ease: CURVE.out };
  return <span className={`core-bat-row is-${where}`}>
    <AnimatePresence initial={false}>
      {shown.map((pad) => {
        const chip = chipFor(pad.battery);
        const kind = kinds[pad.id];
        const name = padButtons(kind).label === "Controller" ? pad.name ?? t("Controller") : padButtons(kind).label;
        const said = t("Player {n}, {pad}: {state}", { n: pad.player, pad: name, state: chip.text ? t(chip.text) : t("charge not known") });
        return <motion.span key={pad.id} className={`core-bat${chip.low ? " is-low" : ""}${chip.wired ? " is-wired" : ""}`} role="img"
          aria-label={said} title={said} data-controller-id={pad.id}
          initial={reduced ? { opacity: 0 } : { opacity: 0, scale: .92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={transition}>
          <Outline kind={kind} />
          <span className="core-bat-player">P{pad.player}</span>
          {chip.wired ? <span className="core-bat-wired"><Plug />{t("Wired")}</span> : chip.text && <span className="core-bat-text">{t(chip.text)}</span>}
          {chip.fill !== null && <span className="core-bat-bar"><b style={{ transform: `scaleX(${chip.fill / 100})` }} /></span>}
          {chip.charging && <Bolt />}
        </motion.span>;
      })}
    </AnimatePresence>
  </span>;
}
