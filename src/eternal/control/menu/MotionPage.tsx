// Core 4.1.0 (board M41Test, "Motion by name: Casual, Standard, Expert"): three names for the gyro settings Core Control already has.
// X opens the full settings (the Gyro stop of Buttons and sticks); anything changed there counts as Your own.
import { useEffect, useState } from "react";
import { useHints } from "../../../components/Hints";
import { t } from "../../../i18n";
import { Layer, useInput } from "../../../input";
import { toast } from "../../../store";
import { OptionsSheet, SHEET_ICONS } from "../../ui/OptionsSheet";
import { CalibrateSheet } from "../gyro/Sheets";
import { closeControlPage, goControl, type ControlPageOptions } from "../open";
import { AnimatePresence } from "motion/react";
import { MOTION_WORDS, named, nameOf, presets, type Preset } from "./motionNames";
import { Icon, MenuPage, PadPicture, useEntries, useHere, useLayout, usePads } from "./parts";

const PRIORITY = Layer.page;

export function MotionPage({ active, options }: { active: boolean; options: ControlPageOptions }) {
  const here = useHere(active);
  const entries = useEntries(usePads(here));
  const entry = entries.find((item) => item.id === options.pad) ?? entries.find((item) => item.kind === options.kind) ?? entries[0];
  const { profile, edit } = useLayout(entry?.kind, options.game);
  const [at, setAt] = useState<number | null>(null);
  const [sheet, setSheet] = useState<null | "options" | "calibrate">(null);
  const list: { id: "off" | Preset["id"]; name: string; words: string }[] = [{ id: "off", name: "Off", words: "Tilting does nothing" }, ...presets(entry?.kind ?? "generic")];
  const now = entry ? nameOf(entry.kind, profile?.gyro) : "off";
  const found = list.findIndex((item) => item.id === now);
  useEffect(() => { if (at === null && profile) setAt(found < 0 ? 2 : found); }, [profile]); // eslint-disable-line react-hooks/exhaustive-deps
  const focus = at ?? 0;
  const pick = (n: number) => {
    const item = list[n];
    if (!entry || !item) return;
    void edit((draft) => { draft.gyro = item.id === "off" ? { ...named(entry.kind, draft.gyro, "casual"), ...draft.gyro, mode: "off" } : named(entry.kind, draft.gyro, item.id); });
  };
  const full = () => { if (!entry?.pad) { toast(t("Switch this controller on first"), "info"); return; } goControl("buttons", { pad: entry.pad.key, control: "m3:gyro" }); };
  const free = here && !sheet;
  useInput((action) => {
    if (action === "home" || action === "y") return false;
    if (action === "b") { closeControlPage(); return; }
    if (action === "x" || action === "menu") { setSheet("options"); return; } // meaning: options
    if (action === "left" || action === "right") { const next = focus + (action === "left" ? -1 : 1); if (next < 0 || next >= list.length) return "edge"; setAt(next); return; }
    if (action === "up" || action === "down") return "edge";
    if (action === "a") { pick(focus); return; }
    return "silent";
  }, PRIORITY, free);
  useHints([["a", "Select"], ["x", "Options"], ["b", "Back"]], PRIORITY, free);
  return <MenuPage over={options.game ? `${options.game.name} · ${t("Core Control")}` : entry?.name ?? t("Core Control")} title={t("Motion")} className="core-cm-motion">
    <OptionsSheet open={sheet === "options" && here} title={t("Options")} context={entry?.name} onClose={() => setSheet(null)} sections={[{ rows: [
      { id: "full", label: t("Every motion setting"), sub: t("Speed, smoothing, when it's on, and your full turn"), icon: SHEET_ICONS.sliders, chevron: true, run: full },
      { id: "calibrate", label: t("Calibrate the gyro"), sub: t("Only needed if your aim drifts by itself"), icon: SHEET_ICONS.play, disabled: !entry?.pad, run: () => setSheet("calibrate") },
    ] }]} />
    <AnimatePresence>{sheet === "calibrate" && entry?.pad && here && <CalibrateSheet key="calibrate" padKey={entry.pad.key} priority={PRIORITY + 5} onClose={() => setSheet(null)} />}</AnimatePresence>
    <p className="core-cm-lead">{options.game ? t("How tilting aims in this game.") : t("How tilting aims, in every game without a layout of its own.")}</p>
    {entry && <div className="core-cm-motion-art"><PadPicture kind={entry.kind} padKey={entry.pad?.key} width={560} height={330} /></div>}
    <div className="core-cm-presets">
      {list.map((item, n) => <button key={item.id} type="button" tabIndex={-1} onClick={() => { setAt(n); pick(n); }} className={`core-cm-preset${n === focus ? " is-focused" : ""}${item.id === now ? " is-on" : ""}`}>
        <Icon name={item.id === "off" ? "pad" : "aim"} />{item.id === now && <Icon name="check" className="core-cm-tick" />}<strong>{t(item.name)}</strong><small>{t(item.words)}</small>
      </button>)}
    </div>
    <p className="core-cm-note">{now === "own" ? t("You're on {name}: settings you changed yourself. Picking one here takes their place.", { name: t(MOTION_WORDS.own) }) : t("Your own settings are under X. They count as Your own.")}</p>
  </MenuPage>;
}
