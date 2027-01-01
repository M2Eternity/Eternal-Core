// Core 4.1.0 (boards M41Sort and M41Words): the line over the covers on every Library and Emulation page. Left, the game on focus
// and what's to say about it; right, how the page is sorted, what's filtered and how many games that leaves, always, so there
// is nothing to remember. Up from the first row reaches it, Start opens its sheet from anywhere (SortSheet.tsx).
import { useEffect } from "react";
import { locale, t } from "../../i18n";
import { Layer, useInput } from "../../input";
import type { Game } from "../../types";
import { useMeanings } from "../controls/useMeanings";
import { GameLine, useGameWords } from "../covers/Words";
import { filterWord } from "./filterRules";
import { useSortFocus } from "./useSorting";
import "./sorting.css";

const SORT = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h11M4 17h6" /></svg>;
const FILTER = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M7 12h10M10 17h4" /></svg>;

export function SortLine({ game, running, suspended, mixed, sort, filters, count, active, onOpen, onDown }: {
  game: Game | undefined; running: boolean; suspended: boolean;
  /** The tab mixes consoles, so a console game says which one it's from. */
  mixed: boolean;
  sort: string; filters: readonly string[]; count: number; active: boolean;
  onOpen: (at: "sort" | "filter") => void; onDown: () => void;
}) {
  const at = useSortFocus((state) => state.at);
  const words = useGameWords(game, { running, suspended, mixed });
  const filtered = filterWord(filters);
  useEffect(() => { if (!active) useSortFocus.setState({ at: null }); }, [active]);
  useInput((action) => {
    if (action === "left" || action === "right") { const next = action === "right" ? 1 : 0; if (next === at) return "edge"; useSortFocus.setState({ at: next }); return; }
    if (action === "up") return "edge";
    if (action === "down" || action === "b") { onDown(); return; }
    if (action === "a") { onOpen(at ? "filter" : "sort"); return; }
    return false;
  }, Layer.view + 2, active && at !== null);
  useMeanings("screen", {
    options: () => "edge", // no game has the focus
    tabs: () => { useSortFocus.setState({ at: null }); return false; }, // another tab starts on its games
  }, Layer.view + 2, active && at !== null);
  const chip = (index: 0 | 1, icon: React.ReactNode, words: string, on: boolean) => <button type="button" tabIndex={-1}
    className={`core-sortchip${at === index && active ? " is-focused" : ""}`} data-on={on || undefined} onClick={() => onOpen(index ? "filter" : "sort")}>{icon}{words}</button>;
  return <div className="core-sortline">
    <GameLine game={at === null ? game : undefined} words={words} />
    <div className="core-sortline-side">
      {chip(0, SORT, t(sort), false)}
      {chip(1, FILTER, t(filtered.text, filtered.n ? { n: filtered.n } : undefined), filters.length > 0)}
      <span className="core-sortline-count">{t(count === 1 ? "1 game" : "{n} games", { n: count.toLocaleString(locale()) })}</span>
    </div>
  </div>;
}
