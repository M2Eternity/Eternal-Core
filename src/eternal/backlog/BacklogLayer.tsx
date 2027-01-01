// Core 4.1.0: what the backlog and the journal open over any page: where a title goes, the finish moment, the goal, a game's
// journal and the note asked for after playing. Mounted once in CoreViews.tsx.
import { AnimatePresence } from "motion/react";
import { lazy, Suspense, useEffect } from "react";
import { t } from "../../i18n";
import { toast, useStore } from "../../store";
import { OptionsSheet, SHEET_ICONS, type SheetRow } from "../ui/OptionsSheet";
import { AfterGame } from "./AfterGame";
import { FinishCard } from "./Finish";
import { GoalCard } from "./Goal";
import { watchJournal } from "./afterWatch";
import { openFinish, openJournal, useBacklogLayers } from "./open";
import { idOf, PLACES, placeOfGame, type Place } from "./rules";
import { seenGame } from "./seen";
import { change, finishTitle, loadBacklog, putNext, setStatus, useBacklog, type TitleRef } from "./store";
import { useBoard } from "./useBoard";
import "./backlog.css";

const JournalPage = lazy(() => import("./JournalPage").then((module) => ({ default: module.JournalPage })));

const PLACE_NAME: Record<Place, string> = { modern: "Modern", retro: "Retro", online: "Online" };

/** X › Move it: playing, waiting, finished or dropped; a game also says which of the three places it's for. */
function MoveSheet({ title }: { title: TitleRef | null }) {
  const entry = useBacklog((state) => title ? state.data.entries[title.key] : undefined);
  const ready = useBacklog((state) => state.ready);
  const game = useStore((state) => title?.kind === "game" ? state.games.find((item) => item.id === idOf(title.key)) : undefined);
  useEffect(() => { if (title) void loadBacklog(); }, [title]);
  const { board } = useBoard(!!title);
  const close = () => useBacklogLayers.setState({ move: null });
  if (!title) return <OptionsSheet open={false} sections={[]} onClose={close} />;
  const place = entry?.place ?? title.place ?? (game ? placeOfGame(seenGame(game)) : "modern");
  // What he never said himself: on a place of the board it's being played, in Up next it waits.
  const status = entry?.status ?? ([...Object.values(board.games), ...board.shows].some((slot) => slot?.key === title.key) ? "playing" : board.next.some((item) => item.key === title.key) ? "waiting" : undefined);
  const ref = title.kind === "game" ? { ...title, place } : title;
  const go = (status: "playing" | "waiting" | "dropped") => {
    const madeRoom = setStatus(ref, status);
    toast(status === "playing" ? madeRoom ? t("{name} is on the go. {other} waits.", { name: title.name, other: madeRoom }) : t("{name} is on the go.", { name: title.name })
      : status === "waiting" ? t("{name} waits its turn.", { name: title.name }) : t("{name} is dropped. Its place is free.", { name: title.name }), "good");
  };
  const rows: SheetRow[] = [
    { id: "playing", label: title.kind === "game" ? t("Playing") : t("Watching"), sub: title.kind === "game" ? t("One of your three games") : t("One of your three shows"), icon: SHEET_ICONS.play, chosen: status === "playing", run: () => go("playing") },
    { id: "waiting", label: t("Waiting"), sub: t("Until a place opens"), icon: SHEET_ICONS.list, chosen: status === "waiting" && !entry?.next, run: () => go("waiting") },
    { id: "next", label: t("First in Up next"), sub: t("Takes the next open place"), icon: SHEET_ICONS.sort, chosen: entry?.status === "waiting" && !!entry.next, run: () => { putNext(ref); toast(t("{name} is next.", { name: title.name }), "good"); } },
    { id: "finished", label: t("Finished"), sub: t("Counts for the year"), icon: SHEET_ICONS.check, chosen: entry?.status === "finished",
      run: () => { finishTitle(ref, { how: "said", hours: game ? game.playtimeMinutes / 60 : undefined, genres: game?.genres }); openFinish(ref); } },
    { id: "dropped", label: t("Dropped"), sub: t("Frees its place. Nothing is deleted"), icon: SHEET_ICONS.close, chosen: entry?.status === "dropped", run: () => go("dropped") },
  ].filter((row) => title.kind !== "film" || row.id !== "playing");
  const places: SheetRow[] = title.kind === "game" ? PLACES.map((each) => ({ id: `place:${each}`, label: t(PLACE_NAME[each]), chosen: place === each,
    sub: each === "online" ? t("No finish line") : undefined, run: () => { change((data) => ({ entries: { ...data.entries, [title.key]: { ...(data.entries[title.key] ?? { ...ref, status: "waiting", at: Date.now() }), place: each } } })); return "stay" as const; } })) : [];
  const more: SheetRow[] = [
    ...(game ? [{ id: "journal", label: t("Journal"), sub: t("The days you played, in your words"), icon: SHEET_ICONS.list, chevron: true, run: () => openJournal(game) }] : []),
    ...(entry ? [{ id: "out", label: t("Take it out of the backlog"), sub: t("Core goes by what it sees again"), icon: SHEET_ICONS.undo,
      run: () => { change((data) => { const entries = { ...data.entries }; delete entries[title.key]; return { entries }; }); } }] : []),
  ];
  return <OptionsSheet open title={title.name} context={t("Backlog")} onClose={close} initialId={entry?.status ?? "playing"}
    note={ready ? undefined : t("Your backlog's file can't be read right now, so nothing changes.")}
    sections={[{ rows }, ...(places.length ? [{ title: t("Its place"), rows: places }] : []), ...(more.length ? [{ title: t("More"), rows: more }] : [])]} />;
}

function Goal() {
  const { finishes } = useBoard(true);
  return <GoalCard finishes={finishes} />;
}

export function BacklogLayer({ active }: { active: boolean }) {
  const { move, finish, goal, journal, after } = useBacklogLayers();
  useEffect(() => { const timer = window.setTimeout(() => { void loadBacklog(); watchJournal(); }, 4_000); return () => window.clearTimeout(timer); }, []);
  return <>
    <Suspense fallback={null}><AnimatePresence>{journal && <JournalPage key={journal.game.id} game={journal.game} story={journal.story} active={active && !finish && !move} />}</AnimatePresence></Suspense>
    <MoveSheet title={move} />
    <AnimatePresence>{goal && <Goal key="goal" />}</AnimatePresence>
    <AnimatePresence>{finish && <FinishCard key={`${finish.key}:${finish.season ?? 0}`} title={finish} />}</AnimatePresence>
    <AnimatePresence>{after && active && !finish && !journal && <AfterGame key={after.game.id} {...after} />}</AnimatePresence>
  </>;
}
