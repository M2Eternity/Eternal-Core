// Core 4.1.0 (drawing 115, board M41Backlog, which took drawing 39's place): Jarvis › Backlog. Three games (modern, retro with
// the club's pick, online with no finish line) and three shows at once, Up next under them, and the year's goal top right.
// Core fills the places from what it sees; X moves any title to playing, waiting, finished or dropped. A opens it; A on an
// open place picks who takes it. Nothing is ever finished here without his word, or a film or season Core saw end.
import { useEffect, useMemo, useRef, useState } from "react";
import { Img } from "../../components/Img";
import { t } from "../../i18n";
import type { Game } from "../../types";
import { lastPlayed } from "../../util";
import { useHubFocus } from "../jarvis/hubFocus";
import { fillStyle } from "../look/motion";
import { OptionsSheet, SHEET_ICONS, type SheetRow } from "../ui/OptionsSheet";
import { askedOnce, finishTitle, setGoal, setStatus, useBacklog, type TitleRef } from "./store";
import { DEFAULT_GOAL, GoalBar, goalWords } from "./Goal";
import { openFinish, openGoal, openMove, openTitle, useBacklogLayers } from "./open";
import { candidates, doneIn, filmLength, gamePart, hoursText, mayAskFinished, PLACES, SHORT_HOURS, yearOf, type Next, type Place, type Slot } from "./rules";
import { titleArt } from "./seen";
import { useBoard } from "./useBoard";
import { fillTags } from "./tags";
import { takePending } from "./watch";

const PLACE_LABEL: Record<Place, string> = { modern: "Modern", retro: "Retro", online: "Online · no finish line" };

const gameArt = (game: Game | undefined) => game ? [...game.art.hero, ...game.art.cover] : [];
const when = (ms: number) => { const words = lastPlayed(ms / 1000); return words ? t("played {when}", { when: words.charAt(0).toLowerCase() + words.slice(1) }) : ""; };

function slotLine(slot: Slot): string {
  if (slot.game) {
    const { minutes, last, online } = slot.game;
    const ago = last ? when(last) : "";
    if (online) return ago ? ago.charAt(0).toUpperCase() + ago.slice(1) : t("Not played yet");
    if (minutes < 1) return slot.game.main ? t("Not started, about {hours}", { hours: hoursText(slot.game.main) }) : t("Not started");
    return [t("{hours} in", { hours: hoursText(minutes / 60) }), ago].filter(Boolean).join(", ");
  }
  if (!slot.show) return t("Not in Streaming on this PC");
  const { on, of, left } = slot.show;
  if (left === 1) return t("Last episode left");
  if (left === 0) return t("Nothing new to watch yet");
  return on && of ? t("{n} of {total} episodes", { n: on - 1, total: of }) : t("On the go");
}
const slotPart = (slot: Slot): number | null => slot.game ? gamePart(slot.game) : slot.show?.on && slot.show.of ? (slot.show.on - 1) / slot.show.of : null;

export function nextLine(item: Next): string {
  if (item.game) {
    const { main, minutes, retro } = item.game;
    const left = main ? hoursText(Math.max(.5, main)) : minutes ? t("{hours} in", { hours: hoursText(minutes / 60) }) : "";
    return [left, retro ? t("retro") : main && main <= SHORT_HOURS ? t("short") : ""].filter(Boolean).join(", ") || t("A game");
  }
  if (item.kind === "film") return item.film?.part ? t("A film, half watched") : item.film?.seconds ? t("A film, {length}", { length: filmLength(item.film.seconds) }) : t("A film");
  const left = item.show?.left;
  return left ? left === 1 ? t("1 episode") : t("{n} episodes", { n: left }) : item.kind === "show" ? t("A show") : t("A game");
}

const slotTitle = (slot: Slot | Next): TitleRef => {
  const show = slot.show ?? ("film" in slot ? slot.film : undefined);
  return { key: slot.key, kind: slot.kind, name: slot.name, place: slot.game ? slot.game.retro ? "retro" : slot.game.online ? "online" : "modern" : undefined, poster: show?.poster, background: show?.background };
};

export function BacklogSection({ active, rows }: { active: boolean; rows: (list: SheetRow[], head?: { title: string; context: string }) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const { board, seen, games, finishes } = useBoard(active);
  const data = useBacklog((state) => state.data);
  const ready = useBacklog((state) => state.ready);
  const broken = useBacklog((state) => state.broken);
  const layers = useBacklogLayers();
  const [fill, setFill] = useState<{ place: Place | "show" } | null>(null);
  const [ask, setAsk] = useState<Slot | null>(null);
  const free = active && !layers.move && !layers.finish && !layers.goal && !layers.journal && !layers.after && !fill && !ask;
  useEffect(() => active ? fillTags(games) : undefined, [active, games.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // A film or a season that ended since he was last here: its finish moment, now that he's looking.
  useEffect(() => { if (free && ready) { const pending = takePending(); if (pending) openFinish(pending); } }, [free, ready]);
  const byId = useMemo(() => new Map(games.map((game) => [game.id, game])), [games]);
  const year = yearOf(Date.now());
  const goal = data.goals[year];
  const done = doneIn(finishes, data.counts, year);
  const words = goal ? goalWords(done, goal) : null;
  const slots: { id: string; place: Place | "show"; label: string; slot: Slot | null }[] = [
    ...PLACES.map((place) => {
      const slot = board.games[place];
      return { id: `slot:${place}`, place, slot, label: place === "retro" && slot?.club ? t("Retro · the club's pick") : t(PLACE_LABEL[place]) };
    }),
    ...board.shows.map((slot, at) => ({ id: `slot:show${at}`, place: "show" as const, slot, label: slot?.show?.fresh ? t("Show · new episode") : t("Show") })),
  ];
  const asks = (slot: Slot | null) => slot?.game ? mayAskFinished(data, slot.game) : null;
  const [focused] = useHubFocus(box, free, (id) => {
    if (id === "goal") return goal === undefined ? (setGoal(year, DEFAULT_GOAL), openGoal()) : openGoal();
    if (id.startsWith("next:")) { const item = board.next.find((next) => next.key === id.slice(5)); if (item) openTitle(slotTitle(item), games); return; }
    const at = slots.find((item) => item.id === id);
    if (!at) return;
    if (!at.slot) return setFill({ place: at.place });
    if (asks(at.slot)) return setAsk(at.slot);
    openTitle(slotTitle(at.slot), games);
  }, "slot:modern");
  const current = slots.find((item) => item.id === focused)?.slot ?? board.next.find((item) => `next:${item.key}` === focused);
  rows(current ? [
    { id: "move", label: t("Move it"), sub: t("Playing, waiting, finished or dropped"), icon: SHEET_ICONS.move, chevron: true, run: () => openMove(slotTitle(current)) },
    { id: "open", label: t("Open it"), icon: SHEET_ICONS.play, run: () => openTitle(slotTitle(current), games) },
    { id: "goal", label: t("The goal for {year}", { year }), sub: t("The number, and what counts"), icon: SHEET_ICONS.sliders, chevron: true, run: openGoal },
  ] : [{ id: "goal", label: t("The goal for {year}", { year }), sub: t("The number, and what counts"), icon: SHEET_ICONS.sliders, chevron: true, run: openGoal }],
  current ? { title: current.name, context: t("Backlog") } : undefined);
  const focus = (id: string) => free && focused === id ? " is-focused" : "";
  const choices = fill ? candidates({ entries: data.entries }, seen, fill.place, board) : [];
  return <div ref={box} className="core-bl" data-dim={!ready && !broken ? "" : undefined}>
    <header className="core-bl-head">
      <div><h2>{t("What you're finishing")}</h2>
        <p>{broken ? t("Your backlog's file couldn't be read, so nothing is changed or saved. Core's backup has a copy.")
          : board.waiting ? board.waiting === 1 ? t("Three games and three shows at once. One more is waiting.") : t("Three games and three shows at once. {n} more are waiting.", { n: board.waiting })
          : t("Three games and three shows at once.")}</p></div>
      {goal === null ? <button type="button" data-hub-item="goal" className={`core-bl-goal is-none${focus("goal")}`} onClick={openGoal}>{t("No goal for {year}", { year })}</button>
        : <button type="button" data-hub-item="goal" className={`core-bl-goal${focus("goal")}`} onClick={openGoal}>
          <small>{t("Your goal for {year}", { year })}</small>
          {goal ? <><span><strong>{t("{done} of {goal}", { done, goal })}</strong><em className={words!.good ? "is-good" : ""}>{words!.text}</em></span><GoalBar done={done} goal={goal} /></>
            : <><span><strong>{done ? t("{n} finished", { n: done }) : t("How many this year?")}</strong></span><em className="is-hint">{t("Press A to set a number")}</em></>}
        </button>}
    </header>
    <div className="core-bl-places">
      {slots.map(({ id, slot, label }) => {
        const game = slot?.game ? byId.get(slot.game.id) : undefined;
        const part = slot ? slotPart(slot) : null;
        const question = asks(slot);
        return <div key={id} className={`core-bl-slot${id.startsWith("slot:show") ? " is-show" : ""}${slot ? "" : " is-open"}${focus(id) ? " is-on" : ""}`}>
          <small>{label}</small>
          <button type="button" data-hub-item={id} className={`core-bl-tile${focus(id)}`} onClick={() => slot ? openTitle(slotTitle(slot), games) : setFill({ place: id.startsWith("slot:show") ? "show" : id.slice(5) as Place })}>
            {slot ? <>
              <span className="core-bl-art" aria-hidden="true"><Img srcs={slot.game ? gameArt(game) : titleArt(slotTitle(slot))} /></span>
              {game ? <span className="core-bl-logo"><Img srcs={game.art.logo} trim fallback={<b>{slot.name}</b>} /></span> : <b className="core-bl-name">{slot.name}</b>}
            </> : <span className="core-bl-empty"><b>{t("This place is open")}</b><span>{t("Press A to pick one")}</span></span>}
          </button>
          {slot && <div className="core-bl-state"><span className={question ? "is-ask" : ""}>{question ? t("Did you finish it?") : slotLine(slot)}</span>
            {part !== null && !question && <i className="core-bl-part"><i style={fillStyle(part)} /></i>}</div>}
        </div>;
      })}
    </div>
    {board.next.length > 0 && <>
      <h3 className="core-bl-rowcap">{t("Up next, when a place opens")}</h3>
      <div className="core-bl-next">
        {board.next.map((item) => <button key={item.key} type="button" data-hub-item={`next:${item.key}`} className={focus(`next:${item.key}`).trim()} onClick={() => openTitle(slotTitle(item), games)}>
          <span className="core-bl-art" aria-hidden="true"><Img srcs={item.game ? gameArt(byId.get(item.game.id)) : titleArt(slotTitle(item))} /></span>
          <span><b>{item.name}</b><small>{nextLine(item)}</small></span>
        </button>)}
      </div>
    </>}
    <OptionsSheet open={active && !!fill} title={t("Who takes this place?")} context={fill ? fill.place === "show" ? t("A show") : t(PLACE_LABEL[fill.place]) : undefined} onClose={() => setFill(null)}
      sections={[{ rows: choices.length ? choices.map((item) => ({ id: item.key, label: item.name, sub: nextLine(item), icon: SHEET_ICONS.play,
        run: () => { setStatus({ ...slotTitle(item), place: fill!.place === "show" ? undefined : fill!.place }, "playing"); } }))
        : [{ id: "none", label: t("Nothing waits for this place yet"), sub: t("X on a game or a show puts it in the backlog"), disabled: true, run: () => {} }] }]} />
    <OptionsSheet open={active && !!ask} title={ask ? t("Did you finish {name}?", { name: ask.name }) : ""} onClose={() => setAsk(null)}
      context={ask && asks(ask) === "all" ? t("Every achievement is yours") : t("Its story achievements say so")} note={t("Asked once. Core never marks a game finished by itself.")}
      sections={[{ rows: ask ? [
        { id: "yes", label: t("Yes, finished"), icon: SHEET_ICONS.check, run: () => { const title = slotTitle(ask); finishTitle(title, { how: "said", hours: ask.game ? ask.game.minutes / 60 : undefined }); openFinish(title); } },
        { id: "no", label: t("Not yet"), icon: SHEET_ICONS.close, run: () => askedOnce(`finished:${ask.key}`) },
        { id: "open", label: t("Open the game"), icon: SHEET_ICONS.play, run: () => { openTitle(slotTitle(ask), games); } },
      ] : [] }]} />
  </div>;
}
