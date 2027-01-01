// Core 4.1.0 (drawing 114, board M41Journal): a game's journal: the days he played, each with its screenshots, what he
// unlocked and the note he left. Up and down move by day, right goes into the pictures (A opens one, left and right step
// through them), X adds or edits the note. After finishing a game it shows once, start to end. It stays on this PC; Jarvis
// doesn't read it.
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { thumbSrc } from "../../artLoader";
import { useHints } from "../../components/Hints";
import { Img } from "../../components/Img";
import { t } from "../../i18n";
import { Layer, useInput } from "../../input";
import { useMeanings } from "../controls/useMeanings";
import type { Game } from "../../types";
import { CoreStarfield } from "../Starfield";
import { CURVE, SEC } from "../look/motion";
import { isTauri } from "../../api";
import type { Capture } from "../media/captures";
import { clockText, dayText, gameShots, playedDays } from "./journalData";
import { journalDays, playedText, type PlayedDay } from "./journalRules";
import { Ico } from "./Card";
import { NoteCard } from "./NoteCard";
import { useBacklogLayers } from "./open";
import { numberWord } from "./rules";
import { useBacklog } from "./store";

const PRIORITY = Layer.page + 3;
const shotsLine = (n: number) => n === 1 ? t("One screenshot.") : n ? t("{n} screenshots.", { n: numberWord(n).replace(/^./, (c) => c.toUpperCase()) }) : "";
const shotSrc = (item: { path: string }, edge: number) => isTauri ? thumbSrc(item.path, edge) : item.path;

export function JournalPage({ game, story, active }: { game: Game; story?: boolean; active: boolean }) {
  const reduced = useReducedMotion();
  const [played, setPlayed] = useState<PlayedDay[] | null>(null);
  const [shots, setShots] = useState<Capture[]>([]);
  const notes = useBacklog((state) => state.data.notes);
  const mine = useMemo(() => notes.filter((note) => note.gameId === game.id), [notes, game.id]);
  const [at, setAt] = useState(0);
  const [picture, setPicture] = useState<number | null>(null); // null: on the days
  const [open, setOpen] = useState<number | null>(null); // a picture, full screen
  const [editing, setEditing] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { let live = true; void playedDays(game.id).then((days) => { if (live) setPlayed(days); }); void gameShots(game.id).then((found) => { if (live) setShots(found); }); return () => { live = false; }; }, [game.id]);
  const days = useMemo(() => journalDays(played ?? [], shots, mine, game.id, story), [played, shots, mine, game.id, story]);
  const index = Math.min(at, Math.max(0, days.length - 1));
  const day = days[index];
  const close = () => useBacklogLayers.setState({ journal: null });
  const shown = day ? day.shots.slice(0, 3) : [];
  useEffect(() => { list.current?.querySelector(`[data-day="${index}"]`)?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" }); }, [index, reduced]);
  useInput((action) => {
    if (open !== null) {
      if (action === "left" || action === "right") { const to = open + (action === "left" ? -1 : 1); return day!.shots[to] ? setOpen(to) : "edge"; }
      if (action === "b" || action === "a") return setOpen(null);
      return "silent";
    }
    if (action === "b") return picture !== null ? setPicture(null) : close();
    if (picture !== null) {
      if (action === "left") return picture === 0 ? setPicture(null) : setPicture(0);
      if (action === "right") return picture === 0 && shown[1] ? setPicture(1) : "edge";
      if (action === "down") return picture === 1 && shown[2] ? setPicture(2) : "edge";
      if (action === "up") return picture === 2 ? setPicture(1) : "edge";
      if (action === "a") return setOpen(picture);
      return false;
    }
    if (action === "up" || action === "down") { const to = index + (action === "up" ? -1 : 1); return days[to] ? setAt(to) : "edge"; }
    if (action === "right") return shown.length ? setPicture(0) : "edge";
    if (action === "a") return shown.length ? setOpen(0) : day ? setEditing(true) : undefined;
    return false;
  }, PRIORITY, active && !editing);
  // X: the note is this page's one option.
  useMeanings("screen", { options: () => day ? setEditing(true) : "edge" }, PRIORITY, active && !editing && open === null);
  useHints([["dpady", "Day"], ...(shown.length ? [["a", "Open"]] as [string, string][] : []), ["x", day?.note ? "Change the note" : "Add a note"], ["b", "Back"]] as Parameters<typeof useHints>[0], PRIORITY, active && !editing);
  const minutes = Math.max(game.playtimeMinutes, (played ?? []).reduce((sum, item) => sum + item.minutes, 0));
  const facts: [string, string][] = [
    [minutes >= 60 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes)} min`, t("played")],
    [String((played ?? []).length), (played ?? []).length === 1 ? t("day") : t("days")],
    [String(shots.length), shots.length === 1 ? t("screenshot") : t("screenshots")],
    [String(mine.length), mine.length === 1 ? t("note") : t("notes")],
  ];
  const where = day ? [day.achievements.length ? day.achievements.length > 2 ? t("{first}, and {n} more achievements.", { first: day.achievements.at(-1)!, n: day.achievements.length - 1 }) : `${day.achievements.join(", ")}.` : "", shotsLine(day.shots.length)].filter(Boolean).join(" ") : "";
  const rise = (delay = 0) => reduced ? { initial: { opacity: 0 }, animate: { opacity: 1 } } : { initial: { opacity: 0, y: 36 }, animate: { opacity: 1, y: 0 }, transition: { duration: SEC.move, ease: CURVE.out, delay } };
  return <motion.section className="core-jr" aria-label={t("Journal: {name}", { name: game.name })} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: SEC.base }}>
    <CoreStarfield />
    <div className="core-jr-back" aria-hidden="true"><Img srcs={game.art.hero} /></div>
    <header><div><small>{game.name}</small><h1>{story ? t("Your journal, start to end") : t("Journal")}</h1></div>
      <dl>{facts.map(([value, label]) => <div key={label}><dd>{value}</dd><dt>{label}</dt></div>)}</dl></header>
    {played && !days.length ? <div className="core-jr-none"><b>{t("No days yet")}</b><p>{t("Each day you play shows here, with its screenshots and a note if you leave one.")}</p></div> : <>
      <div ref={list} className="core-jr-days" role="listbox" aria-label={t("Days")}>
        {days.map((item, n) => <button key={item.day} type="button" role="option" aria-selected={n === index} data-day={n}
          className={`${n === index ? "is-current" : ""}${n === index && picture === null && active ? " is-focused" : ""}`} onClick={() => { setAt(n); setPicture(null); }}>
          <i /><span><b>{dayText(item.day)}</b><small>{item.minutes ? playedText(item.minutes) : item.note ? t("A note") : t("Pictures")}</small></span>{item.note && <Ico name="pen" />}
        </button>)}
      </div>
      {day && <div className="core-jr-day" key={day.day}>
        <motion.h2 {...rise()}>{dayText(day.day)}</motion.h2>
        {where && <motion.p {...rise(.02)}>{where}</motion.p>}
        {shown.length > 0 && <motion.div className={`core-jr-shots is-${shown.length}`} {...rise(.05)}>
          {shown.map((item, n) => <button key={item.path} type="button" className={picture === n && active ? "is-focused" : ""} onClick={() => setOpen(n)}>
            <img src={shotSrc(item, n ? 800 : 1600)} alt="" decoding="async" />{n === 2 && day.shots.length > 3 && <em>{t("{n} more", { n: day.shots.length - 3 })}</em>}</button>)}
        </motion.div>}
        {day.note ? <motion.div className="core-jr-note" {...rise(.1)}><Ico name="pen" /><p>{day.note.text}</p><small>{t("You, {time}", { time: clockText(day.note.at) })}</small></motion.div>
          : <motion.div className="core-jr-note is-none" {...rise(.1)}><Ico name="pen" /><p>{t("No note for this day. X adds one.")}</p></motion.div>}
      </div>}</>}
    <AnimatePresence>{open !== null && day?.shots[open] && <motion.div className="core-jr-full" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: SEC.base }} onClick={() => setOpen(null)}>
      <img key={day.shots[open].path} src={shotSrc(day.shots[open], 3840)} alt="" /><span>{t("{n} of {total}", { n: open + 1, total: day.shots.length })}</span></motion.div>}</AnimatePresence>
    <AnimatePresence>{editing && day && <NoteCard gameId={game.id} day={day.day} title={day.note ? t("Your note") : t("Anything to remember?")} sub={`${game.name}, ${dayText(day.day)}`} before={day.note?.text}
      later={t("Leave it")} onClose={() => setEditing(false)} />}</AnimatePresence>
  </motion.section>;
}
