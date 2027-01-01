// Core 4.1.0 (drawing 47, board M35Ask, and M41Picks's "the same for games, on the Play tab"): Jarvis › Play. A bar to ask in
// plain words (hold Select and say it, or A to type), what he said as pills, and three to five of his own games that fit,
// each with one line of why. A pill off, Shorter, Installed only or Two players changes the row in place. Before he asks:
// what he's begun first, then the day's picks. Surprise me keeps its die (jarvis/Play.tsx). The parser and the choosing are
// pure (askRules.ts) and run on this PC: no model, no network, and what he asks is never kept.
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../api";
import { Cover } from "../../components/Cover";
import { Glyph } from "../../components/Glyph";
import { useHints } from "../../components/Hints";
import { InlineKeyboard } from "../../components/InlineKeyboard";
import { t } from "../../i18n";
import { Layer } from "../../input";
import { openGameDetails, openGameMenu, setFocus, setSelected } from "../../store";
import type { Game } from "../../types";
import { size } from "../../util";
import { isEmulatedGame } from "../../views/libraryView";
import { useMeanings } from "../controls/useMeanings";
import { completedOn } from "../game/complete";
import { hltbCached } from "../hltb";
import { useHubFocus } from "../jarvis/hubFocus";
import { JarvisCore } from "../jarvis/marks";
import { todayPicks } from "../jarvis/picks";
import { surprisePool } from "../jarvis/surprise";
import { useJarvisState } from "../jarvis/state";
import { SEC } from "../look/motion";
import { askPills, askPlace, clearAsk, setPills, takeGameAsk, useAsk } from "./ask";
import { answerAsk, pillId, pillWords, shorter, toggled, without, type AskGame, type Pill, type Why } from "./askRules";
import { beginFirst } from "./picksRules";
import { Ico } from "./Card";
import { gameKey, gamePart, hoursText, numberWord, QUIET_MS } from "./rules";
import { useBacklog } from "./store";
import { fillTags, tagsOf, useGameTags } from "./tags";
import { useBoard } from "./useBoard";
import "./picks.css";

const GLIDE = [.16, 1, .3, 1] as const;
const say = (pill: Pill) => { const { text, values } = pillWords(pill); return t(text, values?.kind ? { kind: t(String(values.kind)) } : values); };

function whyText(why: Why): string {
  switch (why.kind) {
    case "next": return t("Next in your backlog");
    case "waiting": return t("Waiting in your backlog");
    case "club": return t("The club's pick");
    case "liked": return t("You liked {name}", { name: why.name });
    case "in": return t("You're {hours} in", { hours: hoursText(why.hours) });
    case "never": return t("Yours since {year}, never opened", { year: why.year });
    case "installed": return t("Installed already");
    case "new": return t("New to you");
    case "unknown": return t("I don't know its length");
    case "over": return why.hours === 1 ? t("Closest: 1 hour over") : t("{n} hours over", { n: why.hours });
    case "short": return why.hours === 1 ? t("1 hour under") : t("{n} hours under", { n: why.hours });
    case "some": case "only": return t("{kind} only", { kind: t(why.has) });
    case "finished": return t("You finished it before");
  }
}

/** What he let go of, as a sentence. */
function droppedText(pill: Pill): { head: string; sub: string } {
  const sub = t("I let that one go. These are the closest.");
  if (pill.kind === "length" && pill.under && !pill.over) return { head: pill.under === 1 ? t("Nothing under an hour, sir.") : t("Nothing under {n} hours, sir.", { n: pill.under }), sub };
  if (pill.kind === "length" && pill.over && !pill.under) return { head: t("Nothing over {n} hours, sir.", { n: pill.over }), sub };
  if (pill.kind === "installed") return { head: t("Nothing installed fits, sir."), sub };
  return { head: t("Nothing fits all of that, sir."), sub: t("I let \"{rule}\" go. These are the closest.", { rule: say(pill) }) };
}

const ADD: { id: string; label: string; pill?: Pill }[] = [{ id: "shorter", label: "Shorter" }, { id: "installed", label: "Installed only", pill: { kind: "installed" } }, { id: "players", label: "Two players", pill: { kind: "players", count: 2 } }];
const BEFORE: { id: string; label: string; pills?: Pill[] }[] = [{ id: "surprise", label: "Surprise me" }, { id: "short", label: "Something short", pills: [{ kind: "length", under: 8 }] },
  { id: "finish", label: "Finish one", pills: [{ kind: "state", state: "started" }] }, { id: "two", label: "For two players", pills: [{ kind: "players", count: 2 }] }, { id: "rpg", label: "An RPG I own", pills: [{ kind: "genre", genre: "rpg" }] }];

export function AskPlay({ active, rollDie }: { active: boolean; rollDie: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const reduced = useReducedMotion();
  const { words, pills, at } = useAsk();
  const { board, seen, games, finishes } = useBoard(active);
  const entries = useBacklog((state) => state.data.entries);
  const refused = useBacklog((state) => state.data.notForMe);
  const tags = useGameTags((state) => state.byId);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  useEffect(() => { askPlace.onPlay = active; return () => { askPlace.onPlay = false; }; }, [active]);
  useEffect(() => active ? fillTags(games) : undefined, [active, games.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const byId = useMemo(() => new Map(games.map((game) => [game.id, game])), [games]);
  const first = board.next.find((item) => item.kind === "game")?.key;
  const pool = useMemo(() => {
    const playing = new Set(Object.values(board.games).flatMap((slot) => slot ? [slot.key] : []));
    return seen.games.map((game): AskGame => {
      const own = byId.get(game.id)!;
      const key = gameKey(game.id), status = entries[key]?.status;
      const { genres, features } = tagsOf(own);
      return { id: game.id, name: game.name, genres, features, hours: game.main ?? null, minutes: game.minutes, installed: game.installed, console: game.retro ? own.emulationPlatform ?? "emulated" : null,
        backlog: entries[key]?.next || key === first && !!status ? "first" : playing.has(key) ? "playing" : status === "waiting" || (!status && game.minutes >= 30 && !game.online) ? "waiting" : null,
        finished: status === "finished" || !!completedOn(game.id), dropped: status === "dropped" || refused.includes(key), since: own.addedAt ? new Date(own.addedAt * 1000).getFullYear() : null, club: game.id === seen.clubId };
    });
  }, [seen, byId, entries, board, first, refused, tags]);
  const liked = useMemo(() => finishes.filter((finish) => finish.kind === "game" && (finish.stars ?? 0) >= 4).reverse().map((finish) => { const game = byId.get(finish.key.slice(5)); return { name: finish.name, genres: game ? tagsOf(game).genres : finish.genres ?? [] }; }), [finishes, byId, tags]); // eslint-disable-line react-hooks/exhaustive-deps
  const answer = useMemo(() => at && pills.length ? answerAsk(pool, pills, liked) : null, [at, pills, pool, liked]);
  // Before he asks: two he's begun, nearest the end first, then the day's picks.
  const forYou = useMemo(() => {
    const begun = pool.filter((game) => game.minutes >= 30 && !game.finished && !game.dropped && entries[gameKey(game.id)]?.status !== "waiting").map((game) => ({ id: game.id, seen: seen.games.find((item) => item.id === game.id)! }))
      .filter((item) => !item.seen.online && item.seen.last > Date.now() - QUIET_MS).sort((a, b) => (gamePart(b.seen) ?? 0) - (gamePart(a.seen) ?? 0) || b.seen.last - a.seen.last);
    const rest = todayPicks(games, 8).filter((pick) => !refused.includes(gameKey(pick.game.id)) && entries[gameKey(pick.game.id)]?.status !== "dropped").map((pick) => ({ id: pick.game.id }));
    return beginFirst<{ id: string }>(begun, rest, 5);
  }, [pool, seen, games, entries, refused]);
  const row: { game: Game; line: string }[] = answer ? answer.games.flatMap(({ game, why }) => { const own = byId.get(game.id); return own ? [{ game: own, line: whyText(why) }] : []; })
    : at && !pills.length ? [] : forYou.flatMap(({ id }, n) => {
      const game = byId.get(id), ask = pool.find((item) => item.id === id);
      return game ? [{ game, line: n < 2 && game.playtimeMinutes >= 30 ? t("Where you left it") : ask?.backlog === "first" ? t("Next in your backlog") : game.playtimeMinutes < 20 ? t("New to you") : ask?.hours && ask.hours <= 8 ? t("A short one") : t("Picked for you") }] : [];
    });
  const openKeyboard = () => { setText(words ?? ""); setTyping(true); };
  const press = (id: string) => {
    if (id === "bar") return openKeyboard();
    if (id === "surprise") { useJarvisState.setState({ surpriseAsked: Date.now() }); return rollDie(); }
    const before = BEFORE.find((item) => `before:${item.id}` === id);
    if (before?.pills) return askPills(before.pills);
    if (id === "before:surprise") { useJarvisState.setState({ surpriseAsked: Date.now() }); return rollDie(); }
    if (id.startsWith("pill:")) { const pill = pills.find((item) => pillId(item) === id.slice(5)); if (pill) setPills(without(pills, pill)); return; }
    if (id === "add:shorter") { const next = shorter(pills); if (next) setPills(next); return; }
    const add = ADD.find((item) => `add:${item.id}` === id);
    if (add?.pill) return setPills(toggled(pills, add.pill));
    const game = byId.get(id.slice(5));
    if (game) openGameDetails(game);
  };
  const [focused, setFocused] = useHubFocus(box, active && !typing, press, "bar");
  // A new answer puts him on its first game.
  useEffect(() => { if (active && at && row[0]) setFocused(`game:${row[0].game.id}`); }, [at]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = focused?.startsWith("game:") ? byId.get(focused.slice(5)) : row[0]?.game;
  useEffect(() => { if (active) { setSelected(current?.id ?? null); if (current) setFocus(current); } }, [active, current?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const about = useAbout(active ? current : undefined);
  const openOptions = () => { if (focused?.startsWith("game:") && current) { openGameMenu(current); return; } return "edge" as const; };
  useMeanings("screen", { options: openOptions, ...(at ? { back: () => { clearAsk(); setFocused("bar"); } } : {}) /* B leaves the answer first: For you again */ }, Layer.view + 1, active && !typing);
  useHints([["a", focused === "bar" ? "Type" : focused?.startsWith("pill:") ? "Take it off" : "Select"], ...(focused?.startsWith("game:") ? [["x", "Options"]] as [string, string][] : [])] as Parameters<typeof useHints>[0], Layer.view + 1, active && !typing);
  const on = (id: string) => active && !typing && focused === id ? " is-focused" : "";
  const dropped = answer?.dropped ? droppedText(answer.dropped) : null;
  const none = at && (!row.length);
  const heading = dropped?.head ?? (answer && row.length ? row.length === 1 ? t("One that fits") : t("{n} that fit", { n: t(numberWord(row.length)).replace(/^./, (c) => c.toUpperCase()) }) : at ? t("Nothing of yours fits that, sir.") : "For you") /* not through t(): there it is Jarvis, the name of Aster's page of that name */;
  const sub = dropped?.sub ?? (answer?.unknown ? answer.unknown === 1 ? t("One more may fit. I don't know its kind yet.") : t("{n} more may fit. I don't know their kind yet.", { n: answer.unknown }) : "");
  const times = current ? hltbCached(current) : undefined;
  const pillMotion = (n: number) => reduced ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: SEC.fast } }
    : { initial: { opacity: 0, x: 60, y: -96, scale: .9 }, animate: { opacity: 1, x: 0, y: 0, scale: 1 }, exit: { opacity: 0, scale: .9, transition: { duration: SEC.fast } }, transition: { duration: .45, ease: GLIDE, delay: n * .09 } };
  return <section ref={box} className="core-ask" aria-label={t("Play")}>
    <button type="button" data-hub-item="bar" className={`core-ask-bar${at ? " is-asked" : ""}${on("bar")}`} onClick={openKeyboard}>
      <JarvisCore size="3.1rem" />
      <b className={words && !typing ? "" : "is-hint"}>{typing ? "" : words ? `“${words}”` : pills.length ? pills.map(say).join(", ") : t("What do you feel like playing?")}</b>
      <span>{t("Hold")}<Glyph b="view" size={1.1} />{t("to ask")}</span>
    </button>
    {typing && <div className="core-ask-type">
      <input ref={field} value={text} onChange={(event) => setText(event.target.value)} placeholder={t("An RPG under 15 hours")} />
      <InlineKeyboard field={field} value={text} onChange={setText} maxLength={200} onCancel={() => setTyping(false)} restoreOnCancel={false}
        onConfirm={(value) => { setTyping(false); if (value.trim()) takeGameAsk(value, true); else clearAsk(); }} />
    </div>}
    <div className="core-ask-pills" role="group" aria-label={t("What fits")}>
      {at ? <>
        <AnimatePresence mode="popLayout">{pills.map((pill, n) => <motion.button key={`${at}:${pillId(pill)}`} type="button" data-hub-item={`pill:${pillId(pill)}`} {...pillMotion(n)}
          className={`core-ask-pill is-said${answer?.dropped && pillId(answer.dropped) === pillId(pill) ? " is-let-go" : ""}${on(`pill:${pillId(pill)}`)}`} onClick={() => press(`pill:${pillId(pill)}`)}>{say(pill)}<Ico name="close" /></motion.button>)}</AnimatePresence>
        {pills.length > 0 && <i className="core-ask-rule" />}
        {ADD.filter((item) => item.id === "shorter" ? !!shorter(pills) : !pills.some((pill) => pill.kind === item.pill!.kind)).map((item) => <button key={item.id} type="button" data-hub-item={`add:${item.id}`} className={`core-ask-pill${on(`add:${item.id}`)}`} onClick={() => press(`add:${item.id}`)}>{t(item.label)}</button>)}
      </> : BEFORE.filter((item) => item.id !== "surprise" || surprisePool(games).length > 0).map((item) => <button key={item.id} type="button" data-hub-item={`before:${item.id}`} className={`core-ask-pill${on(`before:${item.id}`)}`} onClick={() => press(`before:${item.id}`)}>{t(item.label)}</button>)}
    </div>
    <header className={`core-ask-head${dropped ? " is-let-go" : ""}`}><h3>{heading}</h3>{sub && <small>{sub}</small>}</header>
    {none ? <p className="core-ask-none">{pills.length ? t("Take a pill off, or ask another way.") : t("I didn't catch a kind, a length or a number of players in that. Try \"an RPG under 15 hours\".")}</p> : null}
    <div className="core-ask-row" role="list">
      <AnimatePresence mode="popLayout" initial={false}>{row.map(({ game, line }, n) => {
        const hours = hltbCached(game)?.main;
        const played = !answer && n < 2 && game.playtimeMinutes >= 30 ? t("{hours} in", { hours: hoursText(game.playtimeMinutes / 60) }) : hours ? hoursText(hours) : "";
        return <motion.div key={game.id} role="listitem" data-hub-item={`game:${game.id}`} className={`core-ask-game${on(`game:${game.id}`) ? " is-on" : ""}`}
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 90, scale: .94 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: reduced ? 1 : .94, transition: { duration: SEC.fast } }}
          transition={reduced ? { duration: SEC.fast } : { type: "spring", stiffness: 420, damping: 28, delay: n * .07 }}>
          <Cover game={game} focused={active && !typing && focused === `game:${game.id}`} onClick={() => openGameDetails(game)} onOptions={openGameMenu} />
          <p>{played && <><b>{played}</b>{" · "}</>}{line}</p>
        </motion.div>;
      })}</AnimatePresence>
    </div>
    {current && row.length > 0 && <div className="core-ask-about">
      <div><h4>{current.name}</h4><p>{[times?.main ? t("About {hours} for the story.", { hours: hoursText(times.main) }) : "", about].filter(Boolean).join(" ") || t("Nothing more known about it yet.")}</p></div>
      {current.installed ? <span><Ico name="check" />{t("Installed")}</span> : !isEmulatedGame(current) && current.sizeBytes ? <span><Ico name="download" />{t("{size} to install", { size: size(current.sizeBytes) })}</span> : null}
    </div>}
  </section>;
}

const abouts = new Map<string, string>();
/** The focused game's own description, first sentence or two, as its page has it. */
function useAbout(game: Game | undefined): string {
  const [, setTick] = useState(0);
  const id = game?.id;
  useEffect(() => {
    if (!id || abouts.has(id)) return;
    const timer = window.setTimeout(() => void api.getDetails(id).then((details) => details?.description ?? "", () => "").then((found) => {
      const plain = found.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      const short = (plain.match(/^.{20,220}?[.!?](?=\s|$)/)?.[0] ?? plain.slice(0, 200)).trim();
      abouts.set(id, short);
      setTick((n) => n + 1);
    }), 300);
    return () => window.clearTimeout(timer);
  }, [id]);
  return id ? abouts.get(id) ?? "" : "";
}
