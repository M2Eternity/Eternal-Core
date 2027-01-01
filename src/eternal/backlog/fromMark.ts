// Core 4.1.0: Mark as complete on a game's page and "finished" in the backlog are one thing. Marking opens the finish moment
// in place of the toast; taking the mark off puts the game back on the go. False: the backlog can't be read, the toast stands.
import { useStore } from "../../store";
import { openFinish } from "./open";
import { finishTitle, loadBacklog, setStatus, useBacklog } from "./store";

export async function backlogFromMark(game: { id: string; name: string }, marking: boolean): Promise<boolean> {
  await loadBacklog();
  const { ready, data } = useBacklog.getState();
  if (!ready) return false;
  const title = { key: `game:${game.id}`, kind: "game" as const, name: game.name };
  if (!marking) { if (data.entries[title.key]?.status === "finished") setStatus(title, "playing"); return false; }
  const own = useStore.getState().games.find((item) => item.id === game.id);
  finishTitle(title, { how: "said", hours: own ? own.playtimeMinutes / 60 : undefined, genres: own?.genres });
  openFinish(title);
  return true;
}
