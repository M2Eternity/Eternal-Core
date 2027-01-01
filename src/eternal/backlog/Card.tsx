// Core 4.1.0: a small card in the middle of the screen (the goal, the finish moment, a question), in Core's look: black,
// a hairline, the page dimmed behind. B closes it; Orbit, Activities, search and Home still answer.
import { motion, useReducedMotion } from "motion/react";
import type { ReactNode, RefObject } from "react";
import { Layer, useInput } from "../../input";
import { CURVE, SEC, SPRING_POP } from "../look/motion";
import { SHELL_PASS } from "../ui/OptionsSheet";

export function CoreCard({ label, box, onBack, active = true, className = "", children, priority = Layer.modal }: {
  label: string; box: RefObject<HTMLDivElement | null>; onBack: () => void; active?: boolean; className?: string; children: ReactNode; priority?: number }) {
  const reduced = useReducedMotion();
  useInput((action) => {
    if (action === "b") { onBack(); return; }
    return SHELL_PASS.has(action) ? false : "silent";
  }, priority, active);
  return <motion.div className="core-bl-layer" onClick={(event) => { if (event.target === event.currentTarget) onBack(); }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: SEC.base, ease: CURVE.out }}>
    <motion.div ref={box} role="dialog" aria-label={label} className={`core-bl-card ${className}`}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 40, scale: .96 }} animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: 20, scale: .98 }} transition={reduced ? { duration: SEC.fast } : SPRING_POP}>
      {children}
    </motion.div>
  </motion.div>;
}

const ICONS: Record<string, ReactNode> = {
  play: <path d="M8 5.5v13l10.5-6.5z" />, check: <path d="m5 12.5 4.5 4.5L19 7.5" />, close: <path d="M6 6l12 12M18 6 6 18" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>, back: <path d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" />,
  pen: <path d="M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L8 18.5zM14.5 6l3.5 3.5" />, mic: <path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3ZM5 11a7 7 0 0 0 14 0M12 18v3" />,
  warn: <path d="M12 4 2.8 20h18.4zM12 10v4.5M12 17.2v.3" />, download: <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />,
};
export const Ico = ({ name, className = "" }: { name: keyof typeof ICONS | string; className?: string }) =>
  <svg viewBox="0 0 24 24" className={`core-bl-ico ${className}`} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>;

/** One of the boards' buttons: the first one white, the rest glass; focus is the ring with the short line. */
export function CardButton({ id, focused, primary, icon, children, onClick }: { id: string; focused: boolean; primary?: boolean; icon?: string; children: ReactNode; onClick?: () => void }) {
  return <button type="button" data-hub-item={id} className={`core-bl-btn${primary ? " is-primary" : ""}${focused ? " is-focused" : ""}`} onClick={onClick}>
    {icon && <Ico name={icon} />}{children}</button>;
}
