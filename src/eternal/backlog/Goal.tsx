// Core 4.1.0 (board M41Backlog): the year's goal: the bar on the Backlog page and in the finish moment, and the card that
// sets the number (12, 18, 24, 30 or none) and what counts.
import { useRef } from "react";
import { t } from "../../i18n";
import { useHubFocus } from "../jarvis/hubFocus";
import { Layer } from "../../input";
import { CardButton, CoreCard } from "./Card";
import { useBacklogLayers } from "./open";
import { doneIn, GOALS, marks, numberWord, paceWords, yearOf, type Finish } from "./rules";
import { backlogLog, setCounts, setGoal, useBacklog } from "./store";

export const DEFAULT_GOAL = 24; // two a month, as the board; the card asks him before it shows

/** One mark for each finished thing. `fresh`: the last one was just filled, and glows once. */
export function GoalBar({ done, goal, fresh }: { done: number; goal: number; fresh?: boolean }) {
  const all = marks(done, goal);
  const last = all.lastIndexOf("done");
  return <div className="core-bl-bar" role="img" aria-label={t("{done} of {goal}", { done, goal })}>
    {all.map((mark, at) => <i key={at} className={`is-${mark}${fresh && at === last ? " is-fresh" : ""}`} />)}
  </div>;
}

export function goalWords(done: number, goal: number, now = Date.now()): { text: string; good: boolean } {
  const words = paceWords(done, goal, now);
  return { text: t(words.text, { n: t(numberWord(words.n)) }), good: words.good };
}

const WHAT = [["games", "Games"], ["shows", "Shows, by season"], ["films", "Films"]] as const;

export function GoalCard({ finishes }: { finishes: readonly Finish[] }) {
  const box = useRef<HTMLDivElement>(null);
  const year = yearOf(Date.now());
  const data = useBacklog((state) => state.data);
  const goal = data.goals[year];
  const lastYear = doneIn(finishes, data.counts, year - 1);
  const close = () => useBacklogLayers.setState({ goal: false });
  const pick = (value: number | null) => { setGoal(year, value); backlogLog(value === null ? "no goal this year" : `the goal is ${value}`); };
  const [focused] = useHubFocus(box, true, (id) => {
    if (id === "done") return close();
    if (id.startsWith("goal:")) return pick(id === "goal:none" ? null : Number(id.slice(5)));
    const key = id.slice(6) as keyof typeof data.counts;
    setCounts({ [key]: !data.counts[key] });
  }, `goal:${goal === undefined ? DEFAULT_GOAL : goal ?? "none"}`, Layer.modal + 1);
  return <CoreCard label={t("How many this year?")} box={box} onBack={close} className="core-bl-goalcard">
    <h3>{t("How many this year?")}</h3>
    <p>{t("Two a month is 24.")}{lastYear > 0 && ` ${t("You finished {n} last year.", { n: lastYear })}`}</p>
    <div className="core-bl-seg" role="radiogroup">
      {GOALS.map((value) => <button key={value ?? "none"} type="button" role="radio" aria-checked={goal === value} data-hub-item={`goal:${value ?? "none"}`}
        className={`${goal === value ? "is-on" : ""}${focused === `goal:${value ?? "none"}` ? " is-focused" : ""}`} onClick={() => pick(value)}>{value ?? t("No goal")}</button>)}
    </div>
    <h4>{t("What counts")}</h4>
    <div className="core-bl-counts">
      {WHAT.map(([key, label]) => <button key={key} type="button" role="switch" aria-checked={data.counts[key]} data-hub-item={`count:${key}`}
        className={focused === `count:${key}` ? "is-focused" : ""} onClick={() => setCounts({ [key]: !data.counts[key] })}>{t(label)}<i className={`core-bl-switch${data.counts[key] ? " is-on" : ""}`} /></button>)}
    </div>
    <p className="core-bl-foot">{t("Only what you mark finished, or Core saw end.")}</p>
    <CardButton id="done" primary focused={focused === "done"} onClick={close}>{t("Done")}</CardButton>
  </CoreCard>;
}
