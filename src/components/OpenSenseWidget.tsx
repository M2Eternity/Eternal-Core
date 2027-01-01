// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { useEffect, useRef, useState } from "react";
import { useGridColumns } from "../hooks";
import { t } from "../i18n";
import { useInput } from "../input";
import { fanModeName, openSenseControls, openSenseReadings, useOpenSense, type OpenSenseGroup, type OpenSenseStatus } from "../opensense";
import { FilterRibbon } from "./FilterRibbon";
import { useHints, type Hint } from "./Hints";
import { adjustLevel, Tile, useQuickChoice, type Control } from "./QuickSettingsControls";
import { settingHelpText } from "./SettingsContext";
import "./opensense-widget.css";

function Readings({ now }: { now: OpenSenseStatus }) {
  return <div className="cc-sense-readings">
    {openSenseReadings(now).map(({ id, label, value, detail }) => <div key={id} className="cc-sense-reading">
      <span>{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}
    </div>)}
  </div>;
}

/** The OpenSense card: how hot the laptop is and what its fans do. */
export function OpenSensePreview() {
  const host = useRef<HTMLDivElement>(null);
  const now = useOpenSense(host);
  if (!now) return null;
  if (!now.ready) return <div className="cc-widget-state" ref={host}><p>{t(now.problem ?? "OpenSense is not ready")}</p></div>;
  const mode = fanModeName(now);
  return <div className="cc-sense" ref={host}>
    <Readings now={now} />
    {mode && <p className="cc-sense-mode"><span>{t("Fan mode")}</span><strong>{mode}</strong></p>}
  </div>;
}

/** The page of the same widget: every setting OpenSense offers on this laptop. */
export function OpenSenseWidget({ back, priority }: { back: () => void; priority: number }) {
  const host = useRef<HTMLElement>(null);
  const now = useOpenSense(host);
  const own = openSenseControls(now);
  const [group, setGroup] = useState<OpenSenseGroup>("fans");
  const [focus, setFocus] = useState("");
  const [edit, setEdit] = useState<string | null>(null);
  const [armed, setArmed] = useState("");
  const board = useRef<HTMLDivElement>(null);
  const groups = ([{ id: "fans", label: t("Cooling") }, { id: "lights", label: t("Lights") }, { id: "power", label: t("Power and keys") }] as const)
    .filter(({ id }) => own.some((control) => control.group === id));
  const shown = groups.some(({ id }) => id === group) ? group : groups[0]?.id ?? "fans";
  const listed = own.filter((control) => control.group === shown);
  const controls = listed.map((control): Control => control.kind === "toggle"
    ? { ...control, icon: "settings", run: () => control.set(!control.checked) }
    : control.kind === "choice" ? { ...control, icon: "settings", detail: control.options.find(({ id }) => id === control.value)?.label }
      : { ...control, icon: "settings" });
  const choices = useQuickChoice(controls, board, priority, true);
  const columns = useGridColumns(board, shown);
  const index = Math.max(0, controls.findIndex(({ id }) => id === focus));
  const selected = controls[index];
  const editing = selected?.kind === "level" && edit === selected.id;
  useEffect(() => { setArmed(""); }, [selected?.id, shown]);
  // The laptop can take away the setting being changed, as the fans' boost with another mode.
  useEffect(() => { if (edit && !controls.some(({ id }) => id === edit)) setEdit(null); });
  const choose = (id: OpenSenseGroup) => { setGroup(id); setFocus(""); setEdit(null); };
  const activate = (control: Control) => {
    const confirm = listed.find(({ id }) => id === control.id)?.confirm;
    if (confirm && armed !== control.id) return setArmed(control.id);
    setArmed("");
    if (control.kind === "level") setEdit(edit === control.id ? null : control.id);
    else if (control.kind === "choice") return choices.open(control);
    else control.run();
  };
  useInput((action) => {
    if (action === "home") return false;
    if (action === "b") return editing ? setEdit(null) : armed ? setArmed("") : back();
    if (action === "a") return selected ? activate(selected) : "silent";
    if (editing) return adjustLevel(selected, action) || "silent";
    if (action === "lb" || action === "rb") {
      if (groups.length < 2) return "edge";
      const at = groups.findIndex(({ id }) => id === shown);
      return choose(groups[(at + (action === "lb" ? groups.length - 1 : 1)) % groups.length].id);
    }
    if (action !== "up" && action !== "down" && action !== "left" && action !== "right") return "silent";
    const column = index % columns;
    const next = controls[action === "up" ? index - columns : action === "down" ? index + columns
      : action === "left" ? column > 0 ? index - 1 : -1 : column + 1 < columns ? index + 1 : -1];
    if (!next) return "edge";
    setFocus(next.id);
    const tile = board.current?.querySelector<HTMLButtonElement>(`[data-quick-option="${CSS.escape(next.id)}"]`);
    tile?.focus({ preventScroll: true });
    tile?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, priority);
  const hints: Hint[] = editing ? [["dpad", "Adjust", true], ["b", "Done"], ["home", "Close"]]
    : [["a", selected?.kind === "level" ? "Edit" : "Select"], ["b", "Back"], ["home", "Close"]];
  if (!editing && groups.length > 1) hints.unshift([["lb", "rb"], "Categories"]);
  useHints(hints, priority);
  const note = armed ? listed.find(({ id }) => id === armed)?.confirm : selected ? settingHelpText(selected.id.split(":").slice(0, 2).join(":")) : "";
  return <div className="cc-quick-screen"><section className="cc-quick-settings" aria-label="OpenSense" ref={host}>
    <div className="cc-widget-heading cc-sense-heading"><h2>OpenSense</h2>{now?.ready && <Readings now={now} />}</div>
    {now && !now.ready ? <div className="cc-widget-state"><p>{t(now.problem ?? "OpenSense is not ready")}</p></div> : <>
      <FilterRibbon items={groups} value={shown} label="OpenSense" onSelect={choose} buttons={["lb", "rb"]} showAll />
      <div className="cc-quick-settings-grid" ref={board} data-quick-group="opensense">
        {controls.map((control, position) => <Tile key={control.id} control={control} focused={position === index} editing={edit === control.id}
          onFocus={() => { setFocus(control.id); if (edit !== control.id) setEdit(null); }}
          onSliderFocus={() => { setFocus(control.id); setEdit(control.id); }}
          activate={() => { setFocus(control.id); activate(control); }} choices={choices} />)}
      </div>
      <p className="cc-quick-pin-status" role="status">{note}</p>
    </>}
  </section></div>;
}
