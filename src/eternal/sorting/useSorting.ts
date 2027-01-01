// Core 4.1.0 (board M41Sort, motion M41Motion2 "Held: the letters run. Let go, and the ring lands on the first game."): L2 and
// R2 on a sorted page. A press moves one letter at once; held, the letters run past on the rail (JumpRail.tsx) and the grid
// moves once, when he lets go. Also whether the line over the covers has the focus (Up from the first row).
import { useEffect, useMemo, useRef } from "react";
import { create } from "zustand";
import { corePadState } from "../../input";
import type { Game } from "../../types";
import type { GameSeries } from "../../sagaOrder";
import type { LibrarySort } from "../../views/libraryView";
import { sound } from "../../sound";
import { groupAt, jumpGroups, jumpTo, RUN_AFTER_MS, runEvery, type JumpGroup, type JumpKind } from "./jumpRules";
import { jumpLabels } from "./view";

export type Rail = { groups: readonly JumpGroup[]; at: number; kind: JumpKind; running: boolean };
export const useRail = create<{ rail: Rail | null }>(() => ({ rail: null }));

/** Which of the line's two parts has the focus: 0 the order, 1 the filters, null when the covers have it. */
export const useSortFocus = create<{ at: 0 | 1 | null }>(() => ({ at: null }));
/** Up at the first row (or the console page's own top part): the line takes the focus once the page is at its top. */
export function coreLineUp<T>(scrolled: T): T | undefined {
  if (scrolled !== "edge") return undefined;
  useSortFocus.setState({ at: 0 });
  return undefined;
}

const STAYS_MS = 650;
let hideTimer = 0;
const show = (rail: Rail) => { window.clearTimeout(hideTimer); useRail.setState({ rail }); };
const hideSoon = () => { window.clearTimeout(hideTimer); hideTimer = window.setTimeout(() => useRail.setState({ rail: null }), STAYS_MS); };

export function useSorting({ games, index, setIndex, sort, dates, series, active }: {
  /** The page's tiles, null for one that isn't a game. */
  games: readonly (Game | null)[]; index: number; setIndex: (index: number) => void; sort: LibrarySort | undefined;
  dates?: ReadonlyMap<string, number>; series?: ReadonlyMap<string, GameSeries>; active: boolean;
}) {
  const kind: JumpKind = sort === "az" || sort === "za" ? "letters" : "groups";
  const made = useMemo(() => active && sort ? jumpGroups(jumpLabels(games, sort, dates, series), kind) : [], [active, games, sort, dates, series, kind]);
  // The same groups keep their identity, so a run isn't cut by a list that was only made again.
  const kept = useRef(made);
  if (kept.current !== made && (kept.current.length !== made.length || kept.current.some((group, n) => group.label !== made[n].label || group.start !== made[n].start))) kept.current = made;
  const groups = kept.current;
  const latest = useRef({ groups, index, setIndex });
  latest.current = { groups, index, setIndex };
  const run = useRef(0);
  const stop = () => { window.clearTimeout(run.current); run.current = 0; };
  useEffect(() => () => { stop(); hideSoon(); }, [groups]);

  const jump = (action: "lt" | "rt", repeat: boolean): "edge" | "silent" | undefined => {
    if (repeat) return "silent";
    stop();
    const step = action === "rt" ? 1 : -1;
    const first = jumpTo(groups, index, step);
    if (first === null) {
      if (groups.length) { show({ groups, at: groupAt(groups, index), kind, running: false }); hideSoon(); }
      return "edge";
    }
    useSortFocus.setState({ at: null });
    show({ groups, at: first, kind, running: false });
    setIndex(groups[first].start);
    let at = first, steps = 0;
    const tick = () => {
      const now = latest.current;
      if (corePadState(action) !== "down" || now.groups !== groups) {
        run.current = 0;
        if (at !== first && now.groups === groups) now.setIndex(groups[at].start);
        hideSoon();
        return;
      }
      const next = at + step;
      if (next >= 0 && next < groups.length) { at = next; steps += 1; sound.move(); show({ groups, at, kind, running: true }); }
      run.current = window.setTimeout(tick, runEvery(steps));
    };
    // A tap is over before the run starts: the rail only stays a moment.
    const wait = () => { if (corePadState(action) === "down") tick(); else { run.current = 0; hideSoon(); } };
    run.current = window.setTimeout(wait, RUN_AFTER_MS);
    return undefined;
  };
  return { jump };
}
