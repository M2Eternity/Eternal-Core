// Core 2.4.0 (2.3.0 tour, "Pages you left blank": Settings): Settings in Core's look gets a line under each category, the
// categories in a few named groups, a visible Search Settings field (Y still opens it), and a mark on every row that
// would otherwise show nothing at the right: a chevron for a row that opens a page or does a thing. Rules in
// settingsPolishRules.ts; Aster mode keeps Aster's Settings as they were. What each setting does is unchanged.
import type { ReactNode } from "react";
import { Glyph } from "../components/Glyph";
import { t } from "../i18n";
import { coreMarksOn } from "./shell/marks";
import { CATEGORY_LINES, groupCategories } from "./settingsPolishRules";
import "./settings-polish.css";

/** The small line under a category's name (Core's look only). */
export function CoreCategoryLine({ id }: { id: string }) {
  const line = coreMarksOn() ? CATEGORY_LINES[id] : undefined;
  return line ? <small className="core-settings-cat-line">{t(line)}</small> : null;
}

/** The categories with their group headings (Core's look), or as they are (Aster mode). */
export function coreCategoryOrder<C extends readonly [string, ...unknown[]]>(categories: readonly C[]): { heading?: string; category: C }[] {
  return coreMarksOn() ? groupCategories(categories) : categories.map((category) => ({ category }));
}

export function CoreCategoryHeading({ label }: { label?: string }) {
  return label ? <div className="core-settings-group" role="presentation">{t(label)}</div> : null;
}

/** The Search Settings field at the top of Settings; Y opens the same search. */
export function CoreSettingsSearch({ query, onOpen }: { query: string | null; onOpen: () => void }) {
  if (!coreMarksOn()) return null;
  return <button type="button" className={`core-settings-search${query !== null ? " is-on" : ""}`} onClick={onOpen} tabIndex={-1}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
    <span>{query !== null ? t("Results for «{query}»", { query }) : t("Search Settings")}</span>
    <Glyph b="y" size={.9} />
  </button>;
}

const CHEVRON = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>;

/** The right side of a plain row with no value of its own: a chevron, so no row ends in nothing (Core's look only). */
export function coreRowEnd(kind: string, hasChoices: boolean): ReactNode {
  if (!coreMarksOn() || kind !== "button" || hasChoices) return null;
  return <span className="aster-row-value core-settings-go">{CHEVRON}</span>;
}
