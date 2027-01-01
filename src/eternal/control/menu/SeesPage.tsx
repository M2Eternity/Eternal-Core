// Core 4.1.0 (board M41Sees, drawing 98, "The game sees the right controller"): what he holds, what this game gets, and his choice
// for it (src-tauri/src/eternal/control/shown.rs). Only the choices Rust offers are in the bar; a game with anti-cheat says why and
// has nothing to choose. The line fills, then the shape changes to his (M41Motion, "The game sees the real one").
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { useHints } from "../../../components/Hints";
import { errorText, t } from "../../../i18n";
import { Layer, useInput } from "../../../input";
import { toast, useStore } from "../../../store";
import { core } from "../../coreApi";
import { buttonLabel } from "../../achievements/controllerMap";
import { CURVE } from "../../look/motion";
import { useControl, type Kind } from "../api";
import { closeControlPage, type ControlPageOptions } from "../open";
import { Icon, MenuPage, PadPicture, useHere, usePads, isShells } from "./parts";

const PRIORITY = Layer.page;
export type ShownAs = { inHands: { kind: string; label: string } | null; inGame: { kind: string; label: string } | null; choices: string[]; choice: string; reason: string | null; gains: string[] };
const CHOICES: Record<string, string> = { auto: "Automatic", dualsense: "DualSense", switch: "Switch controller", xbox: "Xbox controller" };
const GAINS: Record<string, string> = { motion: "Motion", touchpad: "Touchpad", shape: "Its own shape", triggers: "Its own triggers" };
/** A controller's name as it is: Aster's own texts spell "Xbox controller" in capitals. */
const named = (label: string) => label.startsWith("Xbox") ? label : t(label);
/** Core's own stand-in, by the label Rust gives it. */
export const isStandIn = (shape: { label: string } | null) => shape?.label === "Xbox controller";

export function SeesPage({ active, options }: { active: boolean; options: ControlPageOptions }) {
  const here = useHere(active);
  const reduced = !!useReducedMotion();
  usePads(here);
  const lead = useControl((s) => s.state?.pads.find((pad) => pad.player === 1)?.key);
  const game = useStore((s) => options.game ? s.games.find((item) => item.id === options.game!.id) : undefined);
  const [shown, setShown] = useState<ShownAs | null>(null);
  const [asked, setAsked] = useState(false);
  const [at, setAt] = useState(0);
  const ref = game && { id: game.id, name: game.name, source: game.source, sourceId: game.sourceId, emulationPlatform: game.emulationPlatform ?? null };
  useEffect(() => {
    if (!ref) { setAsked(true); return; }
    let live = true;
    core<ShownAs | null>("control_shown_as", { game: ref }).then((next) => { if (live) { setShown(next); setAt(Math.max(0, next?.choices.indexOf(next.choice) ?? 0)); } }).catch(() => {}).finally(() => { if (live) setAsked(true); });
    return () => { live = false; };
  }, [ref?.id, lead]); // eslint-disable-line react-hooks/exhaustive-deps
  const choices = shown?.choices ?? [];
  const choose = (n: number) => {
    const choice = choices[n];
    if (!ref || !choice || choice === shown?.choice) return;
    core<ShownAs | null>("control_shown_as_set", { game: ref, choice }).then((next) => { setShown(next); toast(t("It counts from this game's next start"), "info"); }).catch((error) => toast(errorText(error), "warn"));
  };
  useInput((action) => {
    if (isShells(action)) return false;
    if (action === "b") { closeControlPage(); return; }
    if (action === "left" || action === "right") { const next = at + (action === "left" ? -1 : 1); if (next < 0 || next >= choices.length) return "edge"; setAt(next); return; }
    if (action === "up" || action === "down") return "edge";
    if (action === "a") { if (!choices.length) return "edge"; choose(at); return; }
    return "silent";
  }, PRIORITY, here);
  useHints([...(choices.length ? [["a", "Select"] as ["a", string]] : []), ["b", "Back"]], PRIORITY, here);

  const { inHands, inGame } = shown ?? {};
  const standIn = isStandIn(inGame ?? null);
  const printed = inHands ? buttonLabel(inHands.kind, "a") : "A";
  const ticks: { text: string; warn?: boolean }[] = !shown || !inHands ? [] : [
    ...(standIn ? [{ text: "Every button works" }] : [{ text: "Your real controller" }]),
    ...shown.gains.map((gain) => ({ text: GAINS[gain] ?? gain })),
    ...(standIn && printed !== "A" ? [{ text: t("It says A where you have {button}", { button: printed }).replace(` ${printed}`, `\u00a0${printed}`), warn: true }] : []),
  ];
  const words = !shown ? "" : shown.choice === "xbox" ? t("Every controller reaches this game as an Xbox controller.").replace("XBOX", "Xbox")
    : t("Automatic picks the best one this game knows. Today: {name}.", { name: inGame ? named(inGame.label) : t("no controller") });
  const grow = (delay: number) => ({ initial: { opacity: 0, scale: reduced ? 1 : .9 }, animate: { opacity: 1, scale: 1, transition: { duration: .45, delay, ease: CURVE.out } } });
  return <MenuPage over={`${options.game?.name ?? ""} · ${t("Core Control")}`} title={t("What the game sees")} className="core-cm-sees">
    {shown && inHands ? <>
      <div className="core-cm-pane is-hands"><small>{t("In your hands")}</small><h2>{named(inHands.label)}</h2>
        <motion.div key={inHands.kind} className="core-cm-pane-art" {...grow(0)}><PadPicture kind={inHands.kind as Kind} width={500} height={300} /></motion.div></div>
      <div className="core-cm-wire" key={`${inGame?.label}-${shown.choice}`} aria-hidden="true"><i /><Icon name="arrow" /></div>
      <div className="core-cm-pane is-game"><small>{t("In the game")}</small><h2>{inGame ? named(inGame.label) : ""}</h2>
        {inGame && <motion.div key={`${inGame.label}-${shown.choice}`} className="core-cm-pane-art" {...grow(reduced ? 0 : .55)}><PadPicture kind={inGame.kind as Kind} width={400} height={270} /></motion.div>}
        <ul key={`t-${inGame?.label}-${shown.choice}`}>{ticks.map((tick, n) => <li key={tick.text} className={tick.warn ? "is-warn" : undefined} style={{ ["--n" as string]: n }}><Icon name={tick.warn ? "warn" : "check"} />{t(tick.text)}</li>)}
          {ticks.some((tick) => tick.warn) && <li className="is-note" style={{ ["--n" as string]: ticks.length }}>{t("The monitor can show which is which.")}</li>}</ul></div>
      {choices.length ? <>
        <h3 className="core-cm-label">{t("Shown to the game as")}</h3>
        <div className="core-cm-bar" role="radiogroup">{choices.map((choice, n) => <button key={choice} type="button" role="radio" tabIndex={-1} aria-checked={choice === shown.choice} onClick={() => { setAt(n); choose(n); }}
          className={`${choice === shown.choice ? "is-on" : ""}${n === at ? " is-focused" : ""}`}>{named(CHOICES[choice] ?? choice)}</button>)}</div>
        <p className="core-cm-under">{shown.reason ? t(shown.reason) : words}</p>
      </> : <div className="core-cm-shield"><Icon name="shield" /><div><strong>{options.game?.name}</strong><p>{shown.reason ? t(shown.reason) : ""}</p><small>{t("Nothing to choose here")}</small></div></div>}
    </> : asked && <p className="core-cm-none">{game ? t("Switch a controller on. What this game gets shows here.") : t("This game isn't in your library any more.")}</p>}
  </MenuPage>;
}
