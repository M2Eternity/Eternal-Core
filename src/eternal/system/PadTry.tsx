// Core 4.1.0 (drawing 118): "Try both" on the Microphones page. Three seconds of him from the DualSense's microphone, then back from
// its speaker, and only then the question whether to keep them on. Nothing of it is kept.
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n";
import { Layer, useInput } from "../../input";
import { CURVE, fillStyle, SEC } from "../look/motion";
import { setEternal } from "../settings";
import { tryPad, tryTrouble, type TryEnd } from "./padTalk";

export function PadTry({ open, onClose, levels }: { open: boolean; onClose: () => void; levels: number[] }) {
  return <AnimatePresence>{open && <Card key="try" onClose={onClose} levels={levels} />}</AnimatePresence>;
}

function Card({ onClose, levels }: { onClose: () => void; levels: number[] }) {
  const [stage, setStage] = useState<"saying" | "back" | "end">("saying");
  const [clear, setClear] = useState(false);
  const [end, setEnd] = useState<TryEnd | null>(null);
  const [focus, setFocus] = useState(0);
  const run = useRef(0);
  const start = () => {
    const mine = ++run.current;
    setStage("saying"); setEnd(null); setFocus(0);
    void tryPad((heard) => { if (mine === run.current) { setClear(heard); setStage("back"); } }).then((result) => { if (mine === run.current) { setEnd(result); setStage("end"); } });
  };
  useEffect(() => { start(); return () => { run.current++; }; }, []);
  const trouble = end && "trouble" in end ? end.trouble : null;
  const keep = (padMic: boolean, padSpeaker: boolean) => { void setEternal({ padMic, padSpeaker }); onClose(); };
  const choices = trouble ? [{ label: t("Try again"), run: start }, { label: t("Leave it"), run: onClose }]
    : [{ label: t("Keep both on"), run: () => keep(true, true) }, { label: t("Only the mic"), run: () => keep(true, false) }, { label: t("Try again"), run: start }, { label: t("Keep both off"), run: () => keep(false, false) }];
  useInput((action) => {
    if (action === "b") { onClose(); return; }
    if (stage !== "end") return "silent";
    if (action === "left" || action === "right") { const next = focus + (action === "right" ? 1 : -1); if (next < 0 || next >= choices.length) return "edge"; setFocus(next); return; }
    if (action === "a") { choices[focus].run(); return; }
    return "silent";
  }, Layer.modal + 6);
  const bars = levels.slice(-28);
  while (bars.length < 28) bars.unshift(0);
  return <motion.div className="core-padtry" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: SEC.base }}>
    <motion.section initial={{ y: 16 }} animate={{ y: 0 }} transition={{ duration: SEC.move, ease: CURVE.out }} role="dialog" aria-modal="true" aria-label={t("Try both")}>
      <h2>{t("Try both")}</h2>
      <div className="core-padtry-row">
        <span className="core-mics-bars" aria-hidden="true">{bars.map((level, index) => <i key={index} style={fillStyle(stage === "saying" ? 0.1 + 0.9 * level : 0.1)} />)}</span>
        <p><b className={trouble ? "is-warn" : stage !== "saying" && clear ? "is-good" : ""}>{trouble ? t("That didn't work") : stage === "saying" ? t("Say a few words") : clear ? t("You sound clear") : t("That was very quiet")}</b>
          <span>{trouble ? t(tryTrouble(trouble)) : stage === "saying" ? t("Three seconds, into the controller") : stage === "back" ? t("Now playing it back") : end && "played" in end && !end.played ? t("The speaker didn't play it to the end") : t("Did you hear it from the controller?")}</span></p>
      </div>
      <div className={`core-padtry-choices${stage === "end" ? " is-shown" : ""}`}>{choices.map((choice, index) => <button key={choice.label} type="button" tabIndex={-1} className={`${index === 0 ? "is-first" : ""}${stage === "end" && index === focus ? " is-focused" : ""}`}
        onMouseEnter={() => setFocus(index)} onClick={() => stage === "end" && choice.run()}>{choice.label}</button>)}</div>
    </motion.section>
  </motion.div>;
}
