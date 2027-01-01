// Core 4.1.0 (board M41Backlog; the stars and one line of drawing 39): the finish moment. The next mark of the year fills,
// and what comes next is said. Stars and a line are his to leave or skip. A game's journal follows once, start to end.
import { useEffect, useMemo, useRef, useState } from "react";
import { InlineKeyboard } from "../../components/InlineKeyboard";
import { t } from "../../i18n";
import { Layer, useInput } from "../../input";
import { useStore } from "../../store";
import { useHubFocus } from "../jarvis/hubFocus";
import { useBoard } from "./useBoard";
import { CardButton, CoreCard } from "./Card";
import { GoalBar } from "./Goal";
import { openJournal, useBacklogLayers } from "./open";
import { doneIn, hoursText, idOf, nextFor, placeOfGame, yearOf } from "./rules";
import { change, rateFinish, useBacklog, type TitleRef } from "./store";
import { playedDays } from "./journalData";

export function FinishCard({ title }: { title: TitleRef & { season?: number } }) {
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const { board, finishes, seen } = useBoard(true);
  const data = useBacklog((state) => state.data);
  const game = useStore((state) => title.kind === "game" ? state.games.find((item) => item.id === idOf(title.key)) : undefined);
  const mine = data.finishes.findLast((item) => item.key === title.key && (item.season ?? 0) === (title.season ?? 0));
  const [stars, setStars] = useState(mine?.stars ?? 0);
  const [line, setLine] = useState(mine?.line ?? "");
  const [typing, setTyping] = useState(false);
  const [days, setDays] = useState(0);
  const [filled, setFilled] = useState(false); // the mark fills a moment after the card is up
  useEffect(() => { const timer = window.setTimeout(() => setFilled(true), 420); return () => window.clearTimeout(timer); }, []);
  useEffect(() => { if (title.kind === "game") void playedDays(idOf(title.key)).then((list) => setDays(list.length)); }, [title.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const year = yearOf(Date.now());
  const goal = data.goals[year];
  const done = doneIn(finishes, data.counts, year);
  const counts = title.kind === "game" ? data.counts.games : title.kind === "show" ? data.counts.shows : data.counts.films;
  const place = title.place ?? (title.kind === "game" ? placeOfGame(seen.games.find((item) => item.id === idOf(title.key)) ?? { retro: false, online: false }) : undefined);
  const next = useMemo(() => nextFor(title.kind, place, board.next), [board, title.kind, place]);
  const hours = game ? game.playtimeMinutes / 60 : 0;
  const facts = title.season ? t("Season {n}", { n: title.season }) : hours > 0 ? (days > 1 ? t("{hours} over {days} days", { hours: hoursText(hours), days }) : hoursText(hours)) : "";
  const room = title.kind === "film" ? "" : title.kind === "show" ? t("A place for a show is open.")
    : place === "retro" ? t("A retro place is open.") : place === "online" ? t("The online place is open.") : t("A modern place is open.");
  const close = () => {
    rateFinish(title.key, title.season, { stars: stars || undefined, line: line.trim() || undefined });
    useBacklogLayers.setState({ finish: null });
    const id = idOf(title.key);
    if (game && data.notes.some((note) => note.gameId === id) && !data.journalShown.includes(id)) {
      change((now) => ({ journalShown: [...now.journalShown, id] }));
      openJournal(game, true);
    }
  };
  const [focused] = useHubFocus(box, !typing, (id) => {
    if (id === "line") return setTyping(true);
    if (id === "done") return close();
    if (id === "stars") setStars((now) => now % 5 + 1);
  }, "stars", Layer.modal + 1);
  useInput((action) => {
    if (action !== "left" && action !== "right") return false;
    const to = Math.min(5, Math.max(0, stars + (action === "left" ? -1 : 1)));
    if (to === stars) return "edge";
    setStars(to);
  }, Layer.modal + 2, focused === "stars" && !typing);
  return <CoreCard label={t("You finished")} box={box} onBack={close} active={!typing} className="core-bl-finish">
    <small className="core-bl-cap">{t("You finished")}</small>
    <div className="core-bl-finish-head"><h3>{title.name}</h3>
      {goal && counts ? <strong><span key={filled ? done : done - 1}>{filled ? done : Math.max(0, done - 1)}</span> {t("of {goal}", { goal })}</strong> : null}</div>
    {facts && <p>{facts}</p>}
    {goal && counts ? <GoalBar done={filled ? done : Math.max(0, done - 1)} goal={goal} fresh={filled} /> : null}
    <div data-hub-item="stars" role="slider" aria-valuemin={0} aria-valuemax={5} aria-valuenow={stars} aria-label={t("Your rating")}
      className={`core-bl-stars${focused === "stars" ? " is-focused" : ""}`}>
      {[1, 2, 3, 4, 5].map((n) => <svg key={n} viewBox="0 0 24 24" className={n <= stars ? "is-on" : ""} onClick={() => setStars(n)}><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" /></svg>)}
    </div>
    <button type="button" data-hub-item="line" className={`core-bl-line${focused === "line" ? " is-focused" : ""}${line ? "" : " is-empty"}`} onClick={() => setTyping(true)}>{line || t("One line to remember it by")}</button>
    {typing && <div className="core-bl-typing">
      <input ref={field} className="core-bl-field" value={line} onChange={(event) => setLine(event.target.value)} placeholder={t("One line to remember it by")} />
      <InlineKeyboard field={field} value={line} onChange={setLine} maxLength={160} onConfirm={() => setTyping(false)} onCancel={() => setTyping(false)} />
    </div>}
    <p className="core-bl-room">{[room, next && room ? t("{name} is next.", { name: next.name }) : ""].filter(Boolean).join(" ")}</p>
    <CardButton id="done" primary focused={focused === "done"} onClick={close}>{t("Done")}</CardButton>
  </CoreCard>;
}
