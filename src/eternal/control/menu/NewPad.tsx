// Core 4.1.0 (board M41New, drawing 99, "A new controller, ready in a minute"): three steps the first time Core sees a controller
// (watchKnown.ts decides when), and again from the menu's Options. 1: press the lit button, which also tells which way A and B sit.
// 2: pick a feel with the stick in his hand; the dot moves through Core Control's own curves. 3: press each button once; one that
// doesn't answer is named. B skips everything and the controller works as usual (in step 3 B is being checked, so there it's held).
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useHints } from "../../../components/Hints";
import { t } from "../../../i18n";
import { Layer, useInput } from "../../../input";
import { core } from "../../coreApi";
import { CONFIRM_MS } from "../../controls/map";
import { CURVE } from "../../look/motion";
import { identify } from "../../pads/identify";
import { setEternal } from "../../settings";
import { STICK_DEFAULT, type LivePad } from "../api";
import { checkKey, ticksFrom } from "../check/checkModel";
import { nameOf, padFor, SDL_INDEX } from "../controls";
import { closeControlPage, type ControlPageOptions } from "../open";
import { batteryOf, connectionOf, useBatteries, useConnections } from "../widgetModel";
import { connectionTip, feltAt, FEELS, firstPress, stepButtons } from "./newSteps";
import { Icon, MenuPage, nameOfPad, PadPicture, useHere, useLayout, usePads } from "./parts";
import { setUpDone } from "./watchKnown";

const PRIORITY = Layer.page;
const down = (pad: LivePad | undefined, id: string) => !!pad && Math.floor(pad.buttons / 2 ** (SDL_INDEX[id] ?? 40)) % 2 === 1;

export function NewPad({ active, options }: { active: boolean; options: ControlPageOptions }) {
  const here = useHere(active);
  const reduced = !!useReducedMotion();
  const pads = usePads(here, 33);
  const kept = useRef<LivePad | undefined>(undefined);
  const found = pads.find((item) => item.key === options.pad);
  if (found) kept.current = found;
  const pad = found ?? kept.current;
  const def = padFor(pad?.kind);
  const nintendo = !!pad && identify(pad.vendor, pad.product, pad.name).family === "nintendo";
  const connections = useConnections(here);
  const battery = batteryOf(pad, useBatteries());
  const connection = pad ? connectionOf(pad, connections) : null;
  const { profile, edit } = useLayout(pad?.kind, null);
  const [step, setStep] = useState(0);
  const [feel, setFeel] = useState(0);
  const [held, setHeld] = useState(0);
  const wanted = useMemo(() => stepButtons(def.names), [def]);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  /** A button still down from the step before doesn't count in this one. */
  const settled = useRef(false);
  const all = wanted.length > 0 && wanted.every((id) => ticked.has(id));
  /** The last button checked may be A or B itself: it finishes nothing until it's let go. */
  const letGo = useRef(false);

  const leave = () => { if (pad) setUpDone(pad); closeControlPage(); };
  const go = (next: number) => { settled.current = false; setHeld(0); setStep(next === 1 && !def.sticks.length ? 2 : next); };
  const choose = (n: number) => {
    const curve = FEELS[n].curve;
    void edit((draft) => { for (const stick of def.sticks) draft.sticks[stick] = { ...STICK_DEFAULT, ...draft.sticks[stick], curve }; });
    go(2);
  };
  useEffect(() => { const now = FEELS.findIndex((item) => item.curve === profile?.sticks.ls?.curve); if (now > 0) setFeel(now); }, [profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const found1 = pad ? ticksFrom({ buttons: pad.buttons, axes: pad.axes }, SDL_INDEX) : new Set<string>();
  const nothing = !!pad && pad.buttons === 0;
  useEffect(() => { letGo.current ||= all && nothing; }, [all, nothing]);
  useEffect(() => {
    if (!here || !pad) return;
    if (!settled.current) { if (nothing) settled.current = true; return; }
    if (step === 0) {
      const press = firstPress(found1, nintendo);
      if (press === "leave") leave();
      if (press === "swap") void setEternal({ nintendoSwap: true });
      if (press === "swap" || press === "as-read") go(1);
    } else if (step === 2) {
      const next = new Set(ticked);
      for (const id of found1) { const control = id.replace(/:full$/, ""); if (wanted.includes(control)) next.add(control); }
      if (next.size !== ticked.size) setTicked(next);
    }
  }, [pad?.buttons, pad?.axes, here, step]); // eslint-disable-line react-hooks/exhaustive-deps
  // Saved like a check of Core Control's, so the menu says "Fine on" its date; only once every button answered.
  useEffect(() => {
    if (!all || !pad) return;
    const entry = { key: checkKey(pad.kind, pad.vendor, pad.product, connection), name: pad.name || t(def.label), kind: pad.kind, connection: connection ?? "Unknown", savedAt: 0, version: "",
      parts: [{ id: "buttons", label: "Buttons", state: "ok", note: `${wanted.length} of ${wanted.length}` }, { id: "battery", label: "Battery", state: battery.text ? "ok" : "info", note: battery.text ?? "" }] };
    void core("pad_check_save", { entry }).catch(() => {});
  }, [all]); // eslint-disable-line react-hooks/exhaustive-deps

  // B held leaves step 3 (a tap there is the button being checked), and Nintendo's step 1, where B may be the answer.
  const holds = (step === 2 && !all) || (step === 0 && nintendo);
  const bDown = here && holds && down(pad, "b");
  const leaveNow = useRef(leave);
  leaveNow.current = leave;
  useEffect(() => {
    if (!bDown) { setHeld(0); return; }
    const from = performance.now();
    const timer = window.setInterval(() => {
      const amount = (performance.now() - from) / CONFIRM_MS;
      setHeld(amount < .15 ? 0 : Math.min(1, amount));
      if (amount >= 1) { window.clearInterval(timer); leaveNow.current(); }
    }, 40);
    return () => window.clearInterval(timer);
  }, [bDown]);

  // The left stick moves the dot in step 2, so only the D-pad and A choose there; another controller's B leaves as well.
  const stick = pad ? Math.hypot(pad.axes[0] ?? 0, pad.axes[1] ?? 0) / 32767 > .2 : false;
  useInput((action, _repeat, _phase, origin) => {
    if (action === "home") return false;
    if (step === 2 && all && !letGo.current && origin !== "interface") return "silent";
    if (action === "b") { if (origin === "interface" || !holds) leave(); return "silent"; }
    if (step === 1) {
      if ((action === "up" || action === "down") && !stick) { const next = feel + (action === "up" ? -1 : 1); if (next < 0 || next >= FEELS.length) return "edge"; setFeel(next); return; }
      if (action === "a" && settled.current) { choose(feel); return; }
    }
    if (step === 2 && all && action === "a") { leave(); return; }
    return "silent";
  }, PRIORITY, here);
  useHints(step === 1 ? [["a", "Select"], ["b", "Skip"]] : [["b", holds ? "Hold to skip" : all ? "Done" : "Skip"]], PRIORITY, here);

  const name = pad ? nameOfPad(pad.kind, pad.name) : "";
  const missing = wanted.filter((id) => !ticked.has(id));
  const tip = pad ? connectionTip(pad.kind, pad.vendor, connection) : null;
  const x = (pad?.axes[0] ?? 0) / 32767, y = (pad?.axes[1] ?? 0) / 32767;
  const move = { initial: { opacity: 0, y: reduced ? 0 : "3.4rem" }, animate: { opacity: 1, y: 0, transition: { duration: .32, ease: CURVE.out } }, exit: { opacity: 0, y: reduced ? 0 : "-3.4rem", transition: { duration: .18, ease: CURVE.in } } };
  const lit = new Set(found1);
  return <MenuPage over={t("New controller")} title={name} className="core-cm-new">
    <div className="core-cm-steps" aria-label={t("Step {n} of 3", { n: step + 1 })}>{[0, 1, 2].map((n) => <i key={n} className={n === step ? "is-now" : n < step ? "is-done" : undefined} />)}</div>
    {pad && <div className="core-cm-left"><PadPicture kind={pad.kind} padKey={pad.key} width={720} height={520} focused={step === 0 ? "a" : null} lit={step === 1 ? new Set(Math.hypot(x, y) > .1 ? ["ls"] : []) : lit} ok={step === 2 ? new Set(ticked) : undefined} /></div>}
    {step === 2 && all && <span className="core-cm-sweep" aria-hidden="true" />}
    <div className="core-cm-side"><AnimatePresence mode="wait" initial={false}>
      {step === 0 && <motion.div key="hello" {...move}>
        <h2>{t("Hello, {name}", { name })}</h2><p>{t("Press the lit button to begin.")}</p><p className="core-cm-quiet">{nintendo ? t("Hold B to leave it for later") : t("B leaves it for later")}</p>
      </motion.div>}
      {step === 1 && <motion.div key="feel" {...move}>
        <h2>{t("How should the sticks feel?")}</h2><p>{t("Move the left stick and see.")}</p>
        {FEELS.map((item, n) => { const [fx, fy] = feltAt(x, y, item.power); return <button key={item.id} type="button" tabIndex={-1} onClick={() => choose(n)} className={`core-cm-feel${n === feel ? " is-focused" : ""}`}>
          <span className="core-cm-dial"><i style={{ transform: `translate(${(fx * 1.9).toFixed(3)}rem, ${(fy * 1.9).toFixed(3)}rem)` }} /></span><span><strong>{t(item.name)}</strong><small>{t(item.words)}</small></span></button>; })}
        <p className="core-cm-quiet">{t("You can change this any time in Core Control.")}</p>
      </motion.div>}
      {step === 2 && <motion.div key={all ? "good" : "press"} {...move}>
        <h2 className={all ? "is-good" : undefined}>{all ? t("All good") : t("Press each button once")}</h2>
        <ul className="core-cm-facts">
          <li className={all ? "is-good" : undefined}><Icon name={all ? "check" : "pad"} />{t("{n} of {all} buttons", { n: wanted.length - missing.length, all: wanted.length })}</li>
          {battery.text && <li className="is-good"><Icon name="check" />{battery.percent != null ? t("Battery {n}%", { n: battery.percent }) : `${t("Battery")}: ${battery.text}`}</li>}
          {connection && <li className="is-good"><Icon name="check" />{connection}</li>}
          {tip && <li className={tip.warn ? "is-warn" : undefined}><Icon name={tip.warn ? "warn" : "link"} />{t(tip.text)}</li>}
        </ul>
        {!all && missing.length <= Math.max(6, wanted.length / 2) && <p className="core-cm-missing">{t("No answer yet: {names}", { names: missing.map((id) => t(nameOf(def, id))).join(", ") })}</p>}
        <p className="core-cm-quiet">{all ? t("A finishes") : t("Hold B to finish without the rest")}</p>
      </motion.div>}
    </AnimatePresence></div>
    <span className="core-cm-hold" aria-hidden="true" style={{ opacity: held ? 1 : 0 }}><i style={{ transform: `scaleX(${held})` }} /></span>
  </MenuPage>;
}
