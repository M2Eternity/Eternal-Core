// Core 4.1.0 (board M41Journal): notices a backlog game closing, and asks for a note a moment later, once Core is in front.
import { gamesRunning, useStore } from "../../store";
import { isSuspended } from "../resume/api";
import { asksForNote, dayKey } from "./journalRules";
import { board, gameKey } from "./rules";
import { playedDays } from "./journalData";
import { useBacklogLayers } from "./open";
import { backlogGames, clubGame, seenGame } from "./seen";
import { backlog, backlogLog, useBacklog } from "./store";

/** In his backlog: he put it there and hasn't finished or dropped it, or it holds one of the three places. */
function inBacklog(id: string): boolean {
  const status = backlog().entries[gameKey(id)]?.status;
  if (status) return status === "playing" || status === "waiting";
  const games = backlogGames(useStore.getState().games);
  const places = board(backlog(), { games: games.map(seenGame), shows: [], films: [], watchlist: [], clubId: clubGame(games)?.id ?? null }, Date.now()).games;
  return Object.values(places).some((slot) => slot?.key === gameKey(id));
}

let watching = false;
export function watchJournal() {
  if (watching) return;
  watching = true;
  const sessions = new Map<string, number>();
  const look = () => {
    const now = gamesRunning(useStore.getState());
    for (const live of now) if (!sessions.has(live.id)) sessions.set(live.id, (live.startedAt ?? Date.now() / 1000) * 1000);
    for (const [id, startedAt] of [...sessions]) {
      if (now.some((live) => live.id === id)) continue;
      sessions.delete(id);
      window.setTimeout(() => void ended(id, startedAt), 2_500);
    }
  };
  useStore.subscribe((state, previous) => { if (state.running !== previous.running) look(); });
  look();
}

async function ended(id: string, startedAt: number) {
  const state = useStore.getState();
  const game = state.games.find((item) => item.id === id);
  if (!game || !useBacklog.getState().ready || isSuspended(id)) return;
  const session = (Date.now() - startedAt) / 60_000;
  if (!asksForNote({ inBacklog: inBacklog(id), minutes: session, otherRunning: gamesRunning(state).length > 0, coreInFront: document.visibilityState === "visible" && document.hasFocus() })) return;
  const day = dayKey(startedAt);
  const logged = (await playedDays(id)).find((item) => item.day === day)?.minutes ?? 0;
  if (gamesRunning(useStore.getState()).length) return;
  backlogLog("asking for a journal note");
  useBacklogLayers.setState({ after: { game, minutes: Math.max(session, logged), day } });
}
