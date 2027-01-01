// Core 4.1.0 (board M41Sort): the letters L2 and R2 run through, the one he's on large. Sorted another way it's the years, the
// groups of hours or the sizes, the one he's on in the middle. Transform and opacity only.
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { createPortal } from "react-dom";
import { t } from "../../i18n";
import { CURVE, SEC } from "../look/motion";
import { LETTERS } from "./jumpRules";
import { useRail, type Rail } from "./useSorting";

/** How far apart the groups' names sit, in rem, and how many show on each side. */
const SLOT = 19, SIDES = 2;

function Letters({ rail }: { rail: Rail }) {
  const now = rail.groups[rail.at]?.label;
  const here = new Set(rail.groups.map((group) => group.label));
  const down = rail.groups.length > 1 && LETTERS.indexOf(rail.groups[0].label) > LETTERS.indexOf(rail.groups[1].label);
  const list = down ? [...LETTERS].reverse() : LETTERS;
  const at = list.indexOf(now);
  return <div className="core-jump-letters">{list.map((letter, index) => {
    const off = index - at, near = Math.abs(off);
    return <span key={letter} data-now={off === 0 || undefined} data-near={near > 0 && near < 3 || undefined} data-none={!here.has(letter) || undefined}
      style={{ transform: `translateX(${off === 0 ? 0 : Math.sign(off) * (near === 1 ? 2.1 : 2.4)}rem) scale(${off === 0 ? 1 : near === 1 ? .29 : .227})` }}>{letter}</span>;
  })}</div>;
}

function Groups({ rail }: { rail: Rail }) {
  return <div className="core-jump-groups">{rail.groups.map((group, index) => {
    const off = index - rail.at;
    if (Math.abs(off) > SIDES + 1) return null;
    return <span key={group.start} data-now={off === 0 || undefined}
      style={{ transform: `translate(calc(-50% + ${off * SLOT}rem), -50%) scale(${off === 0 ? 1 : .52})`, opacity: Math.abs(off) > SIDES ? 0 : off === 0 ? 1 : .62 }}>{t(group.label)}</span>;
  })}</div>;
}

export function JumpRail({ active }: { active: boolean }) {
  const rail = useRail((state) => state.rail);
  const reduced = useReducedMotion();
  const host = document.querySelector(".app");
  if (!host) return null;
  return createPortal(<AnimatePresence>{active && rail && <motion.div key="rail" className="core-jump" role="status"
    aria-label={t(rail.groups[rail.at]?.label ?? "")}
    initial={{ opacity: 0, y: reduced ? 0 : 24 }} animate={{ opacity: 1, y: 0, transition: { duration: SEC.base, ease: CURVE.out } }}
    exit={{ opacity: 0, y: reduced ? 0 : 12, transition: { duration: SEC.base, ease: CURVE.in } }}>
    <kbd>L2</kbd>{rail.kind === "letters" ? <Letters rail={rail} /> : <Groups rail={rail} />}<kbd>R2</kbd>
  </motion.div>}</AnimatePresence>, host);
}
