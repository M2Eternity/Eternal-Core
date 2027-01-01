// Core 4.1.0 (board M41Double): the card before a game starts. The controller's one press reaching two readers, Core's line solid
// and the other one's dotted red; one button fixes it. Steam's own layout, a program that comes back and a pinned controller
// that is off use the small card. B is "Not now": nothing starts.
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { t } from "../../../i18n";
import { Layer, useInput, type Action } from "../../../input";
import { CURVE, SEC } from "../../look/motion";
import { ControllerDrawing } from "../Drawing";
import { padFor } from "../controls";
import { useControl, watchControl } from "../api";
import { useDouble } from "./beforePlay";
import { pressWord } from "./doubleWords.ts";
import "./double.css";

const PRIORITY = Layer.modal + 4;
const LIT = new Set(["a"]);

export function DoubleCard() {
  const asked = useDouble((state) => state.asked);
  return <AnimatePresence>{asked && <Card key="card" asked={asked} />}</AnimatePresence>;
}

function Card({ asked }: { asked: NonNullable<ReturnType<typeof useDouble.getState>["asked"]> }) {
  const { model, busy } = asked;
  const [focus, setFocus] = useState(0);
  useEffect(() => setFocus(0), [model]);
  useEffect(() => watchControl(), []);
  const pads = useControl((state) => state.state?.pads);
  const held = pads?.find((pad) => padFor(pad.kind).label === asked.pad) ?? pads?.[0];
  const last = model.choices.length - 1;
  const pick = (index: number) => { if (!busy) asked.answer(model.choices[index].pick); };
  useInput((action: Action, repeat, phase) => {
    if (phase === "release" || busy) return "silent";
    if (action === "left" || action === "right") {
      const next = Math.max(0, Math.min(last, focus + (action === "right" ? 1 : -1)));
      if (next === focus) return "edge";
      setFocus(next);
      return;
    }
    if (action === "a") { if (repeat) return "silent"; pick(focus); return; } // the key that started the game, still held, never answers
    if (action === "b") { asked.answer("not-now"); return; }
    return "silent";
  }, PRIORITY);
  const big = model.kind === "program";
  return <motion.div className="core-double-scrim" role="dialog" aria-modal="true" aria-label={model.title}
    initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: SEC.base }}>
    <motion.section key={model.kind} className={`core-double-card${big ? "" : " is-small"}`}
      initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: SEC.move, ease: CURVE.out }}>
      <h2>{!big && <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17v.01" /></svg>}{model.title}</h2>
      <p>{model.body}</p>
      {big && <div className="core-double-art" aria-hidden="true">
        <div className="core-double-pad"><ControllerDrawing pad={padFor(held?.kind)} width={318} height={230} lit={LIT} /></div>
        <svg className="core-double-lines" viewBox="0 0 220 230"><path d="M0 115C90 115 80 50 190 50" /><path className="is-twice" d="M0 115C90 115 80 180 190 180" /></svg>
        <div className="core-double-readers">
          <div><b>Core</b><span>{t("{button} pressed", { button: pressWord(asked.pad) })}</span></div>
          <div className="is-twice"><b>{model.program}</b><span>{t("{button} pressed", { button: pressWord(asked.pad) })}</span></div>
        </div>
      </div>}
      <div className={`core-double-choices${busy ? " is-busy" : ""}`}>{model.choices.map((choice, index) =>
        <button key={choice.pick} type="button" tabIndex={-1} data-ui-click="" className={`core-double-choice${index === focus ? " is-focused" : ""}${index === 0 ? " is-first" : ""}`}
          onMouseEnter={() => setFocus(index)} onClick={() => pick(index)}>{choice.pick === "close" && <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}{busy && index === focus ? t("One moment…") : choice.label}</button>)}
      </div>
    </motion.section>
  </motion.div>;
}
