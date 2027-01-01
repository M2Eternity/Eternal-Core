// Core 4.1.0 (drawing 116, board M41Picks, which changed drawing 46): Jarvis › Watch. Two he's begun, nearest the end first,
// then one new with a line of why; nothing half done, three new and one a surprise. The picture behind is the pick he's on.
// Finish it, From the start, Drop it; on a new one Watch, Up next, Not for me. Late at night only short ones.
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Img } from "../../components/Img";
import { t } from "../../i18n";
import { Layer, useInput } from "../../input";
import { useStore } from "../../store";
import { JarvisCore } from "../jarvis/marks";
import { useHubFocus } from "../jarvis/hubFocus";
import { CURVE, fillStyle, SEC } from "../look/motion";
import { SHEET_ICONS, type SheetRow } from "../ui/OptionsSheet";
import { useFinished } from "../streams/finished";
import { CardButton, CoreCard, Ico } from "./Card";
import { openMove, useBacklogLayers } from "./open";
import { forgetOffers, useOffers, usePickFacts } from "./picksData";
import { greeting, isLate, newPicks, quietOne, startedPicks, threePicks, type NewTitle, type Pick, type PickWhy } from "./picksRules";
import { filmLength, numberWord, titleKey } from "./rules";
import { titleArt } from "./seen";
import { askedOnce, notForMe, putNext, setStatus, useBacklog, type TitleRef } from "./store";
import { useBoard } from "./useBoard";

const NEW = { opacity: 0, y: -120, scale: .95 };
const GLIDE = [.16, 1, .3, 1] as const;

export function whyWords(why: PickWhy): string {
  switch (why.kind) {
    case "left": return why.n === 1 ? t("One episode from the end") : t("{n} episodes to go", { n: why.n });
    case "minutes": return why.n >= 60 ? t("{time} left", { time: filmLength(why.n * 60) }) : t("{n} minutes left", { n: why.n });
    case "fresh": return t("A new one came out");
    case "going": return t("Where you left it");
    case "because": return t("Because you finished {name}", { name: why.name });
    case "row": return t("From {row}", { row: why.row });
    case "watchlist": return t("On your watchlist");
    case "new": return t("Well liked, and new to you");
    case "surprise": return t("Something different, for once");
  }
}

const refOf = (pick: Pick): TitleRef => ({ key: pick.key, kind: pick.kind, name: pick.name, poster: pick.poster, background: pick.background });
function watch(pick: Pick, fromStart = false) {
  useStore.setState({ view: "streaming", detailsId: null });
  window.dispatchEvent(new CustomEvent("core:open-title", { detail: { type: pick.type, id: pick.id, name: pick.name, poster: pick.poster, background: pick.background, play: { videoId: pick.videoId, fromStart } } }));
}

export function WatchSection({ active, rows }: { active: boolean; rows: (list: SheetRow[], head?: { title: string; context: string }) => void }) {
  const reduced = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const { seen } = useBoard(active);
  const data = useBacklog((state) => state.data);
  const ready = useBacklog((state) => state.ready || state.broken);
  const ended = useFinished((state) => state.list);
  const layers = useBacklogLayers();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (active) setNow(Date.now()); }, [active]);
  const late = isLate(new Date(now).getHours());
  const watchlist = useMemo((): NewTitle[] => [
    ...seen.watchlist.map((show) => ({ id: show.id, type: "series", name: show.name, poster: show.poster, background: show.background, seconds: show.seconds ?? null, row: "watchlist" })),
    ...seen.films.filter((film) => film.part === 0).map((film) => ({ id: film.id, type: "movie", name: film.name, poster: film.poster, background: film.background, seconds: film.seconds, row: "watchlist" })),
  ], [seen]);
  const offers = useOffers(active, watchlist);
  const begun = useMemo(() => startedPicks(data, seen, now, late), [data, seen, now, late]);
  // What's known of each title grows while the page is open; the choosing follows, and what's shown keeps its place.
  const [learned, setLearned] = useState(0);
  const known = useMemo(() => new Set([...seen.shows.map((show) => titleKey("series", show.id)), ...seen.films.filter((film) => film.part > 0).map((film) => titleKey("movie", film.id))]), [seen]);
  const factsRef = useRef<ReturnType<typeof usePickFacts> | null>(null);
  const fresh = useMemo(() => newPicks(factsRef.current ? factsRef.current.learn(offers.titles) : offers.titles, ended, data, known, now, late), [offers.titles, ended, data, known, now, late, learned]); // eslint-disable-line react-hooks/exhaustive-deps
  const unlearned = useMemo(() => late && !fresh.length ? newPicks(offers.titles.map((title) => title.seconds === null ? { ...title, seconds: 1 } : title), ended, data, known, now, true).slice(0, 10) : [], [late, fresh.length, offers.titles]); // eslint-disable-line react-hooks/exhaustive-deps
  const facts = usePickFacts(active, offers.addons, begun.slice(0, 4), [...fresh.slice(0, 8), ...unlearned]);
  factsRef.current = facts;
  useEffect(() => { setLearned(facts.tick); }, [facts.tick]);
  const three = useMemo(() => threePicks(begun, fresh, facts.sourced), [begun, fresh, facts]);
  const [at, setAt] = useState(0);
  const [onActions, setOnActions] = useState(true);
  const [button, setButton] = useState(0);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => { if (!said) return; const timer = window.setTimeout(() => setSaid(null), 4_000); return () => window.clearTimeout(timer); }, [said]);
  useEffect(() => { if (active) { setAt(0); setOnActions(true); setButton(0); } }, [active]);
  const index = Math.min(at, Math.max(0, three.length - 1));
  const pick = three[index] as Pick | undefined;
  const more = pick ? facts.more(pick) : undefined;
  const quiet = useMemo(() => ready && offers.ready ? quietOne(data, seen, now) : null, [ready, offers.ready, data, seen, now]);
  const buttons: { id: string; label: string; icon: string; run: () => void }[] = !pick ? [] : pick.started ? [
    { id: "finish", label: t("Finish it"), icon: "play", run: () => watch(pick) },
    { id: "start", label: t("From the start"), icon: "back", run: () => watch(pick, true) },
    { id: "drop", label: t("Drop it"), icon: "close", run: () => { setStatus(refOf(pick), "dropped"); setSaid(t("Dropped. That makes room.")); setButton(0); } },
  ] : [
    { id: "watch", label: t("Watch"), icon: "play", run: () => watch(pick) },
    { id: "next", label: t("Up next"), icon: "clock", run: () => { putNext(refOf(pick)); setSaid(t("It waits its turn, sir.")); } },
    { id: "not", label: t("Not for me"), icon: "close", run: () => { notForMe(pick.key); setSaid(t("Got it. How about this?")); } },
  ];
  const chosen = Math.min(button, Math.max(0, buttons.length - 1));
  const free = active && !layers.move && !layers.finish && !quiet;
  useInput((action) => {
    if (!pick) return false;
    if (action === "left" || action === "right") {
      const step = action === "left" ? -1 : 1;
      if (onActions) return buttons[chosen + step] ? setButton(chosen + step) : "edge";
      return three[index + step] ? setAt(index + step) : "edge";
    }
    if (action === "down") return onActions ? setOnActions(false) : "edge";
    if (action === "up") return onActions ? "edge" : setOnActions(true);
    if (action === "a") return onActions ? buttons[chosen]?.run() : buttons[0]?.run();
    return false;
  }, Layer.view + 1, free);
  rows([
    ...(pick ? [{ id: "move", label: t("Move it"), sub: t("Watching, waiting, finished or dropped"), icon: SHEET_ICONS.move, chevron: true, run: () => openMove(refOf(pick)) }] : []),
    { id: "again", label: t("Look again"), sub: t("Reads your add-ons' rows again"), icon: SHEET_ICONS.refresh, run: () => { forgetOffers(); setNow(Date.now()); } },
  ], pick ? { title: pick.name, context: t("Watch") } : undefined);
  const sourcedBegun = begun.filter((item) => facts.sourced(item) !== false).length;
  const hello = greeting(sourcedBegun, late, three.length > 0 || !offers.ready, begun.length - sourcedBegun);
  const line = said ?? (three.length || offers.ready ? t(hello.text, hello.n ? { n: t(numberWord(hello.n)) } : undefined) : t("One moment, sir."));
  const art = pick ? titleArt({ key: pick.key, poster: pick.poster, background: pick.background ?? more?.background }) : [];
  const seconds = pick?.seconds ?? more?.seconds ?? null;
  const kind = pick ? [pick.kind === "film" ? t("Film") : t("Series"), seconds ? pick.kind === "film" ? filmLength(seconds) : t("{n} min", { n: Math.round(seconds / 60) }) : ""].filter(Boolean).join(" · ") : "";
  const quality = pick ? facts.quality(pick) : null;
  return <div ref={box} className="core-pk">
    <AnimatePresence initial={false}>{pick && <motion.div key={pick.key} className="core-pk-back" aria-hidden="true" initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 1.04 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
      transition={{ duration: reduced ? SEC.fast : .5, ease: GLIDE }}><Img srcs={art} /></motion.div>}</AnimatePresence>
    <div className="core-pk-say"><JarvisCore size="2.5rem" /><AnimatePresence mode="wait" initial={false}><motion.p key={line} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: SEC.base }}>{line}</motion.p></AnimatePresence></div>
    {pick && <AnimatePresence mode="popLayout" initial={false}><motion.section key={pick.key} className="core-pk-hero" initial={reduced ? { opacity: 0 } : { opacity: 0, x: 80 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} transition={{ duration: reduced ? SEC.fast : .39, ease: GLIDE }}>
      <h2>{pick.name}</h2>
      <p className="core-pk-kind">{kind}</p>
      <p className={`core-pk-ready${quality ? "" : " is-looking"}`}>{quality ? <><Ico name="check" />{t("Ready in {quality}", { quality })}</> : facts.sourced(pick) === undefined ? t("Looking for a good source") : t("No source right now")}</p>
      <p className="core-pk-why">{whyWords(pick.why)}</p>
    </motion.section></AnimatePresence>}
    <div className="core-pk-actions">{buttons.map((item, n) => <CardButton key={item.id} id={item.id} icon={item.icon} primary={n === 0} focused={free && onActions && n === chosen} onClick={item.run}>{item.label}</CardButton>)}</div>
    <div className="core-pk-row">
      <AnimatePresence mode="popLayout" initial={false}>
        {three.map((item, n) => <motion.button key={item.key} layout={false} type="button" className={`core-pk-tile${n === index ? " is-current" : ""}${free && !onActions && n === index ? " is-focused" : ""}`} style={{ gridColumn: n + 1 }}
          initial={reduced ? { opacity: 0 } : NEW} animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }} exit={reduced ? { opacity: 0 } : { opacity: 0, y: 220, rotate: 5, transition: { duration: .36, ease: CURVE.in } }}
          transition={reduced ? { duration: SEC.fast } : { type: "spring", stiffness: 420, damping: 30, delay: .12 }} onClick={() => { setAt(n); setOnActions(true); }}>
          <small>{item.started ? n === 0 || !three[n - 1].started ? t("Started") : "" : three.findIndex((each) => !each.started) === n ? t("Something new") : item.surprise ? t("Something different") : ""}</small>
          <span className="core-pk-art"><Img srcs={titleArt({ key: item.key, poster: item.poster, background: item.background ?? facts.more(item)?.background })} /><b>{item.name}</b></span>
          <i className={`core-pk-part${item.part !== null ? " is-on" : ""}`}>{item.part !== null && <i style={fillStyle(item.part)} />}</i>
        </motion.button>)}
      </AnimatePresence>
    </div>
    {!three.length && offers.ready && <div className="core-pk-none"><b>{late ? t("Nothing short with a good source right now.") : t("Nothing with a good source right now.")}</b><p>{t("Start something in Streaming, or save it to your library there, and it shows here.")}</p></div>}
    <AnimatePresence>{active && quiet && !layers.move && !layers.finish && <Quiet key={quiet.key} title={quiet} weeks={quiet.weeks} />}</AnimatePresence>
  </div>;
}

/** "You haven't opened it in five weeks." Asked once, on this page only. */
function Quiet({ title, weeks }: { title: TitleRef; weeks: number }) {
  const box = useRef<HTMLDivElement>(null);
  const done = () => askedOnce(`quiet:${title.key}`);
  const press = (id: string) => {
    if (id === "keep") setStatus(title, "playing");
    if (id === "wait") setStatus(title, "waiting");
    if (id === "drop") setStatus(title, "dropped");
    done();
  };
  const [focused] = useHubFocus(box, true, press, "keep", Layer.modal + 1);
  return <CoreCard label={title.name} box={box} onBack={done} className="core-pk-quiet">
    <h3>{title.name}</h3><p>{t("You haven't opened it in {n} weeks.", { n: t(numberWord(weeks)) })}</p>
    <div className="core-bl-actions">
      <CardButton id="keep" primary icon="check" focused={focused === "keep"} onClick={() => press("keep")}>{t("Keep it")}</CardButton>
      <CardButton id="wait" icon="clock" focused={focused === "wait"} onClick={() => press("wait")}>{t("Back to waiting")}</CardButton>
      <CardButton id="drop" icon="close" focused={focused === "drop"} onClick={() => press("drop")}>{t("Drop it")}</CardButton>
    </div>
    <p className="core-bl-foot">{t("Asked once. Dropping it makes room, and nothing is deleted.")}</p>
  </CoreCard>;
}
