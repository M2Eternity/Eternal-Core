// Core 4.1.0 (board M41Copy, drawing 102, "One layout, moved to another controller"): from any of his controllers to any other, for
// every game or the one it was opened for. Buttons match by what they do and where the fingers are (copyModel.ts); only the ones
// without a twin are asked about. The first layout stays as it was, B leaves without changing anything, and each button travels to
// its new place as it's copied (M41Motion).
import { useReducedMotion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { useHints } from "../../../components/Hints";
import { errorText, t } from "../../../i18n";
import { Layer, useInput } from "../../../input";
import { toast } from "../../../store";
import { OptionsSheet, SHEET_ICONS, type SheetRow } from "../../ui/OptionsSheet";
import { chooseProfile, controlProfile, gameProfile, saveProfile, type Kind } from "../api";
import { bindingLabel } from "../bindings";
import { nameOf, padFor } from "../controls";
import type { ProfileM3 } from "../gyro/api";
import { closeControlPage, type ControlPageOptions } from "../open";
import { copied, match, type Match } from "./copyModel";
import { keepUndo, useUndo } from "./copyUndo";
import { ChoiceLayer, Icon, MenuPage, nameOfPad, PadPicture, useEntries, useHere, useLayout, usePads, type Choosing } from "./parts";

const PRIORITY = Layer.page;
const LEFT: Record<Match["left"][number], string> = { motion: "Motion stays behind: this one has none", trackpads: "The trackpads' jobs stay behind", touchpad: "The touchpad's job stays behind", sticks: "The sticks' settings stay behind: this one has none" };
type Stop = "from" | "to" | "copy" | `need:${string}`;

export function CopyPage({ active, options }: { active: boolean; options: ControlPageOptions }) {
  const here = useHere(active);
  const reduced = !!useReducedMotion();
  const entries = useEntries(usePads(here), true);
  /** One per kind: a layout belongs to the kind of controller. */
  const kinds = useMemo(() => [...new Set(entries.map((entry) => entry.kind))].filter((kind) => !padFor(kind).noTuning && kind !== "guitar"), [entries]);
  const label = (kind: Kind) => entries.find((entry) => entry.kind === kind)?.name ?? nameOfPad(kind, "");
  const [to, setTo] = useState<Kind>(options.kind ?? entries.find((entry) => entry.id === options.pad)?.kind ?? "steam2026");
  const [from, setFrom] = useState<Kind | null>(null);
  const source = from && from !== to ? from : kinds.find((kind) => kind !== to) ?? null;
  const [game, setGame] = useState(options.game ?? null);
  const { profile } = useLayout(source ?? undefined, game);
  const a = padFor(source ?? undefined), b = padFor(to);
  const found = useMemo(() => profile && source ? match(a, b, profile) : null, [profile, a, b, source]);
  const [places, setPlaces] = useState<Record<string, string>>({});
  useEffect(() => { setPlaces(found?.places ?? {}); setDone(0); }, [found]);
  const [stop, setStop] = useState<Stop>("copy");
  const [list, setList] = useState<Choosing | null>(null);
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const undo = useUndo();
  const stops: Stop[] = ["from", "to", ...(found?.missing ?? []).map(({ control }) => `need:${control}` as const), "copy"];
  const at = Math.max(0, stops.indexOf(stop));

  const copy = async () => {
    if (!profile || !source || !found || busy) return;
    setBusy(true);
    try {
      const before = await controlProfile(game?.id ?? null, to) as ProfileM3;
      const followed = !!game && before.id.startsWith("default.");
      const into = followed && game ? await gameProfile(game.id, game.name, to) as ProfileM3 : before;
      await saveProfile(copied(a, b, profile, places, into));
      if (game) await chooseProfile(game.id, to, into.id);
      keepUndo({ at: Date.now(), kind: to, game: game?.id ?? null, label: label(to), before: into, followed });
      setDone(found.twins.length + Object.values(places).filter(Boolean).length);
    } catch (error) { toast(errorText(error), "warn"); } finally { setBusy(false); }
  };
  const pickPad = (which: "from" | "to") => setList({ title: which === "from" ? t("From") : t("To"), selected: which === "from" ? source ?? undefined : to,
    items: kinds.filter((kind) => which === "from" ? kind !== to : true).map((kind) => ({ value: kind, label: label(kind) })),
    pick: (value) => { setList(null); if (which === "from") setFrom(value as Kind); else { if (value === source) setFrom(to); setTo(value as Kind); } } });
  const pickPlace = (control: string) => found && setList({ title: t("{button} goes to", { button: t(nameOf(a, control)) }), selected: places[control],
    items: [...found.free.map((id) => ({ value: id, label: t(nameOf(b, id)), detail: Object.entries(places).some(([other, place]) => other !== control && place === id) ? t("Taken") : undefined })), { value: "", label: t("Leave it out") }],
    pick: (value) => { setList(null); setPlaces((all) => ({ ...Object.fromEntries(Object.entries(all).map(([other, place]) => [other, value && place === value ? "" : place])), [control]: value })); } });
  const press = (where: Stop) => {
    if (where === "from" || where === "to") pickPad(where);
    else if (where === "copy") { if (done) closeControlPage(); else void copy(); }
    else pickPlace(where.slice(5));
  };
  const free = here && !list && !sheet;
  useInput((action) => {
    if (action === "home" || action === "y") return false;
    if (action === "b") { closeControlPage(); return; }
    if (action === "x" || action === "menu") { setSheet(true); return; } // meaning: options
    if (action === "left" || action === "right") {
      if (stop === "from" && action === "right") { setStop("to"); return; }
      if (stop === "to" && action === "left") { setStop("from"); return; }
      if (stop !== "copy" && action === "right") { setStop("copy"); return; }
      if (stop === "copy" && action === "left") { setStop(stops[stops.length - 2]); return; }
      return "edge";
    }
    if (action === "up" || action === "down") {
      if (action === "down" && stop === "from") { setStop(stops[2]); return; }
      const next = stops[at + (action === "up" ? -1 : 1)];
      if (!next || (action === "up" && stop === "to")) return "edge";
      setStop(next); return;
    }
    if (action === "a") { press(stop); return; }
    return "silent";
  }, PRIORITY, free);
  useHints([["a", stop === "copy" ? done ? "Done" : "Copy" : "Change"], ["x", "Options"], ["b", "Back"]], PRIORITY, free);

  const rows: SheetRow[] = [
    ...(options.game ? [{ id: "scope", label: t("Copies the layout of"), sub: t("A changes it"), icon: SHEET_ICONS.list, value: game ? options.game.name : t("Every game"), run: () => { setGame(game ? null : options.game!); return "stay" as const; } }] : []),
    ...(undo.row ? [undo.row] : []),
  ];
  const free2 = (found?.free ?? []).filter((id) => !Object.values(places).includes(id));
  const travel = (found?.twins ?? []).filter((id) => !["up", "down", "left", "right"].includes(id)).slice(0, 6);
  const number = (n: number, words: string, tone = "") => <div className={`core-cm-number ${tone}`}><b>{n}</b><span>{words}</span></div>;
  return <MenuPage over={game ? `${game.name} · ${t("Core Control")}` : t("Core Control")} title={t("Copy a layout")} className="core-cm-copy">
    <OptionsSheet open={sheet && here} title={t("Options")} sections={[{ rows: rows.length ? rows : [{ id: "none", label: t("Nothing to undo"), sub: t("A copy can be undone for the rest of the evening"), icon: SHEET_ICONS.undo, disabled: true, run: () => {} }] }]} onClose={() => setSheet(false)} />
    {source ? <>
      {([["from", source], ["to", to]] as const).map(([which, kind]) => <button key={which} type="button" tabIndex={-1} onClick={() => { setStop(which); pickPad(which); }} className={`core-cm-pane is-${which}${stop === which ? " is-focused" : ""}`}>
        <small>{which === "from" ? t("From") : t("To")}</small><h2>{label(kind)}</h2><span className="core-cm-pane-art" key={kind}><PadPicture kind={kind} width={440} height={280} lit={which === "to" && done ? new Set(found?.twins) : undefined} /></span></button>)}
      <Icon name="arrow" className="core-cm-across" />
      {done > 0 && !reduced && <div className="core-cm-travel" aria-hidden="true">{travel.map((id, n) => <i key={id} style={{ ["--n" as string]: n }}>{t(nameOf(a, id))}</i>)}</div>}
      <div className="core-cm-numbers" key={done ? "done" : "plan"}>
        {done ? number(done, done === 1 ? t("button copied") : t("buttons copied"), "is-good") : found && <>
          {number(found.twins.length, found.twins.length === 1 ? t("button comes across as it is") : t("buttons come across as they are"))}
          {found.missing.length > 0 && number(found.missing.length, found.missing.length === 1 ? t("has no twin here") : t("have no twin here"), "is-amber")}
          {free2.length > 0 && number(free2.length, t("more you could use"))}</>}
      </div>
      <button type="button" tabIndex={-1} disabled={!found || busy} onClick={() => { setStop("copy"); press("copy"); }} className={`core-cm-do${stop === "copy" ? " is-focused" : ""}`}><Icon name="check" />{done ? t("Done") : t("Copy it")}</button>
      <div className="core-cm-needs">
        {!!found?.missing.length && <><h3 className="core-cm-label">{t("Needs a place")}</h3>
          <div className="core-cm-needlist">{found.missing.map(({ control, binding }) => <button key={control} type="button" tabIndex={-1} onClick={() => { setStop(`need:${control}`); pickPlace(control); }} className={`core-cm-row${stop === `need:${control}` ? " is-focused" : ""}`}>
            <Icon name="pad" /><span><strong>{t(nameOf(a, control))}</strong><small>{binding === "none" ? t("It has a job of its own in this layout") : t("It does {job}", { job: bindingLabel(binding) })}</small></span>
            <em>{places[control] ? t(nameOf(b, places[control])) : t("Left out")}</em><Icon name="chevron" className="core-cm-go" /></button>)}</div></>}
        {free2.length > 0 && <><h3 className="core-cm-label">{t("Free on this one")}</h3><div className="core-cm-free">{free2.map((id) => <span key={id}>{t(nameOf(b, id))}</span>)}</div></>}
        {(found?.left ?? []).map((what) => <p key={what} className="core-cm-behind">{t(LEFT[what])}</p>)}
        {!found?.missing.length && <p className="core-cm-behind">{t("The first layout stays as it is.")}</p>}
      </div>
    </> : <p className="core-cm-none">{t("Core needs to know two controllers of yours for this.")}</p>}
    <ChoiceLayer list={list} active={here} priority={PRIORITY + 5} onClose={() => setList(null)} />
  </MenuPage>;
}
