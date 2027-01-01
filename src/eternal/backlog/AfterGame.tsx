// Core 4.1.0 (board M41Journal): "Anything to remember?", asked when he stops a game that's in his backlog. It goes away by
// itself after a quarter of a minute, and never shows over a game.
import { useEffect, useRef } from "react";
import { t } from "../../i18n";
import { gamesRunning, useStore } from "../../store";
import type { Game } from "../../types";
import { playedText } from "./journalRules";
import { NoteCard } from "./NoteCard";
import { useBacklogLayers } from "./open";
import { useBacklog } from "./store";

const AWAY_MS = 15_000;

export function AfterGame({ game, minutes, day }: { game: Game; minutes: number; day: string }) {
  const timer = useRef(0);
  const running = useStore((state) => gamesRunning(state).length > 0);
  const before = useBacklog((state) => state.data.notes.find((note) => note.gameId === game.id && note.day === day)?.text);
  const close = () => useBacklogLayers.setState({ after: null });
  useEffect(() => { timer.current = window.setTimeout(close, AWAY_MS); return () => window.clearTimeout(timer.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (running) close(); }, [running]); // eslint-disable-line react-hooks/exhaustive-deps
  return <NoteCard gameId={game.id} day={day} title={t("Anything to remember?")} sub={t("{name}, {time} today", { name: game.name, time: playedText(minutes) })} before={before}
    later={t("Not today")} onClose={close} onBusy={() => window.clearTimeout(timer.current)} extra={<i className="core-bl-away" style={{ animationDuration: `${AWAY_MS}ms` }} />} />;
}
