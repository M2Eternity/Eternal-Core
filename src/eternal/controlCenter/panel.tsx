// The opened Core widgets (Performance, Audio, Tools, Jarvis): sections of rows drawn with Aster's own
// widget-page rows (.cc-widget-row), moved through with the pad. Up and Down walk a section, Left and
// Right move between sections (or change a level), A acts, B goes back.
import { useIsPresent } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../../i18n";
import { useInput, type Action } from "../../input";
import { useHints, type Hint } from "../../components/Hints";
import { sliderSound } from "../../sound";

export type PanelRow = {
  id: string;
  label: string;
  detail?: string;
  /** Show `detail` only on the focused row, on one line (a device's full Windows name, 1.3.0). */
  focusDetail?: boolean;
  /** level: Left and Right change it; toggle: A switches it; action: A runs it; info: shown, not chosen;
   *  choice (1.4.0): Left and Right pick one of `options`, drawn as chips. */
  kind: "action" | "toggle" | "level" | "info" | "choice";
  options?: { id: string; label: string; detail?: string }[];
  selected?: string;
  choose?: (id: string) => void;
  /** Shown but not chosen (greyed), e.g. OptiScaler where anti-cheat keeps it off. */
  disabled?: boolean;
  checked?: boolean;
  /** 0 to max, for level rows. */
  value?: number;
  max?: number;
  valueText?: string;
  /** A marked row (the device in use). */
  current?: boolean;
  /** The Left/Right hint's word on a level row. */
  hint?: string;
  run?: () => void;
  adjust?: (direction: -1 | 1) => void;
  leading?: ReactNode;
};
export type PanelSection = { id: string; title: string; rows: PanelRow[]; note?: string; content?: ReactNode };

function Level({ value = 0, max = 100 }: { value?: number; max?: number }) {
  return <span className="core-level" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, 100 * value / (max || 100)))}%` }} /></span>;
}

export function CorePanel({ title, subtitle, sections, back, priority, hints = [], onAction }: {
  title: string;
  subtitle?: string;
  sections: PanelSection[];
  back: () => void;
  priority: number;
  /** Extra hints, after A's. */
  hints?: Hint[];
  /** Other buttons (Select on Performance). Return true when handled. */
  onAction?: (action: Action) => boolean;
}) {
  const present = useIsPresent();
  const live = sections.filter((section) => section.rows.some((row) => row.kind !== "info"));
  const [focus, setFocus] = useState<{ section: string; row: string } | null>(null);
  const section = live.find((item) => item.id === focus?.section) ?? live[0];
  const choosable = section?.rows.filter((row) => row.kind !== "info") ?? [];
  const row = choosable.find((item) => item.id === focus?.row) ?? choosable[0];
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    root.current?.querySelector(".cc-widget-row.is-focused")?.scrollIntoView({ block: "nearest" });
  }, [section?.id, row?.id]);
  useInput((action) => {
    if (action === "home") return false;
    if (onAction?.(action)) return "silent";
    if (action === "b") return back();
    if (!section || !row) return action === "a" ? "edge" : "silent";
    if (action === "a") {
      if (row.disabled) return "edge";
      if (row.kind === "level" || row.kind === "choice") return row.run ? row.run() : "silent";
      return row.run ? row.run() : "edge";
    }
    if ((action === "left" || action === "right") && row.kind === "choice" && row.options?.length && row.choose && !row.disabled) {
      const at = row.options.findIndex((option) => option.id === row.selected);
      const next = row.options[(at < 0 ? 0 : at) + (action === "left" ? -1 : 1)];
      if (!next) return "edge";
      row.choose(next.id);
      return;
    }
    if ((action === "left" || action === "right") && row.kind === "level" && row.adjust) {
      const direction = action === "left" ? -1 : 1;
      const value = row.value ?? 0;
      const next = Math.max(0, Math.min(row.max ?? 100, value + direction));
      if (next === value) return "edge";
      sliderSound(value, next, row.max ?? 100);
      row.adjust(direction);
      return "silent";
    }
    if (action === "up" || action === "down") {
      const next = choosable[choosable.indexOf(row) + (action === "up" ? -1 : 1)];
      return next ? setFocus({ section: section.id, row: next.id }) : "edge";
    }
    if (action === "left" || action === "right") {
      const target = live[live.indexOf(section) + (action === "left" ? -1 : 1)];
      if (!target) return "edge";
      // Land on the row at the same height, as far as the next section reaches.
      const rows = target.rows.filter((item) => item.kind !== "info");
      const position = Math.min(choosable.indexOf(row), rows.length - 1);
      return setFocus({ section: target.id, row: rows[Math.max(0, position)].id });
    }
    return "silent";
  }, priority, present);
  const own: Hint[] = row?.kind === "level" || row?.kind === "choice" ? [["dpadx", row.hint ?? "Adjust", true]] : [];
  useHints([...(row && row.kind !== "level" && row.kind !== "choice" && !row.disabled ? [["a", row.kind === "toggle" ? "Change" : "Select"] as Hint] : []), ...own, ...hints,
    ["b", "Back"], ["home", "Close"]], priority, present);
  return <section className="core-panel" ref={root} aria-label={title}>
    <div className="cc-widget-heading core-panel-heading">
      <h2>{title}</h2>
      {subtitle && <span className="core-panel-subtitle">{subtitle}</span>}
    </div>
    <div className="core-panel-sections" data-sections={sections.length}>
      {sections.map((item) => <div key={item.id} className="core-panel-section">
        <h3>{item.title}</h3>
        {item.content}
        <div className="cc-widget-rows">
          {item.rows.map((entry) => {
            const focused = item.id === section?.id && entry.id === row?.id;
            return <button type="button" key={entry.id} tabIndex={-1} disabled={entry.kind === "info"}
              className={`cc-widget-row core-panel-row${entry.kind === "choice" ? " is-choice" : ""}${entry.disabled ? " is-disabled" : ""}${focused ? " is-focused" : ""}${entry.current ? " is-current" : ""}${entry.kind === "info" ? " is-info" : ""}${entry.kind === "info" && !entry.valueText ? " is-plain" : ""}`}
              role={entry.kind === "toggle" ? "switch" : undefined} aria-checked={entry.kind === "toggle" ? !!entry.checked : undefined}
              onClick={() => { if (entry.kind === "info") return; setFocus({ section: item.id, row: entry.id }); entry.run?.(); }}>
              <span className="cc-widget-row-main">{entry.leading}
                <span className="core-panel-row-copy"><strong>{entry.label}</strong>{entry.detail && (!entry.focusDetail || focused) && <small className={entry.focusDetail ? "is-one-line" : undefined}>{entry.detail}</small>}</span>
              </span>
              {entry.kind === "choice" ? <span className="core-panel-chips" role="radiogroup" aria-label={entry.label}>
                  {entry.options?.map((option) => <span key={option.id} role="radio" aria-checked={option.id === entry.selected}
                    className={`core-panel-chip${option.id === entry.selected ? " is-selected" : ""}`}
                    onClick={(event) => { event.stopPropagation(); if (!entry.disabled) { setFocus({ section: item.id, row: entry.id }); entry.choose?.(option.id); } }}>
                    <span>{option.label}</span>{option.detail && <small>{option.detail}</small>}</span>)}
                </span>
                : entry.kind === "toggle" ? <span aria-hidden="true" className={`switch${entry.checked ? " on" : ""}`}><span /></span>
                : entry.kind === "level" ? <span className="core-panel-level"><Level value={entry.value} max={entry.max} /><output>{entry.valueText ?? entry.value}</output></span>
                : entry.current ? <span className="core-panel-badge">{t("In use")}</span>
                : entry.valueText ? <span className="cc-widget-row-detail">{entry.valueText}</span> : null}
            </button>;
          })}
          {!item.rows.length && item.note && <p className="cc-widget-empty">{item.note}</p>}
        </div>
        {item.rows.length > 0 && item.note && <p className="core-panel-note">{item.note}</p>}
      </div>)}
    </div>
  </section>;
}
