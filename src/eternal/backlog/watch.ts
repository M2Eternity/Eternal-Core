// Core 4.1.0: what the backlog hears from Core's own player (datedLog/watch.ts passes every progress report on). A show keeps
// its place between episodes; a film seen to its end, or a season's last episode once all of it is out, is finished: Core
// saw it. The finish moment waits until he's on Jarvis's page, never over what he's watching.
import { finishedAt, type WatchEvent } from "../datedLog/rules";
import { useShowEpisodes } from "../streams/showEpisodes";
import { readCinemaHistory } from "../../cinemaState";
import { useServiceLinks } from "../../serviceLinks";
import { seasonClosed, showPlace, titleKey, type Finish } from "./rules";
import { backlog, change, finishTitle, loadBacklog, type TitleRef } from "./store";
import { addFinish } from "./rules";
import { backlogLog } from "./store";

let last = { videoId: "", ended: false };
const pending: (TitleRef & { season?: number })[] = [];
/** The oldest finish moment still to show, or null. */
export const takePending = () => pending.shift() ?? null;

/** A title's pictures, as Stremio's history on this PC has them. */
function artOf(type: string, id: string): { poster?: string; background?: string } {
  const profile = useServiceLinks.getState().stremioProfile;
  const meta = profile ? readCinemaHistory(profile).find((item) => item.meta.id === id && item.meta.type === type)?.meta : undefined;
  return { poster: meta?.poster, background: meta?.background };
}

export function noteBacklogWatch(event: WatchEvent) {
  if (!event.videoId || !(event.duration > 0)) return;
  const ended = finishedAt(event.position, event.duration);
  if (last.videoId === event.videoId && last.ended === ended) return;
  // The first seconds of a title opened by mistake aren't watching it.
  if (!ended && event.position < 60) return;
  last = { videoId: event.videoId, ended };
  void loadBacklog().then(() => keep(event, ended));
}

function keep(event: WatchEvent, ended: boolean) {
  const at = event.key.indexOf(":");
  const type = event.key.slice(0, at), id = event.key.slice(at + 1);
  const now = Date.now();
  const key = titleKey(type, id);
  const art = artOf(type, id);
  if (type === "movie") {
    if (!ended) return;
    const title: TitleRef = { key, kind: "film", name: event.name, ...art };
    finishTitle(title, { how: "saw" });
    pending.push(title);
    return;
  }
  if (type !== "series") return;
  change((data) => ({ watched: { ...data.watched, [id]: { ...data.watched[id], ...art, id, name: event.name, videoId: event.videoId, ended, at: now, seconds: Math.round(event.duration) } } }));
  // Dropped or waiting, and he's watching it again: that's his word that it's on the go.
  const status = backlog().entries[key]?.status;
  if (status && status !== "playing") change((data) => { const entries = { ...data.entries }; delete entries[key]; return { entries }; });
  if (!ended) return;
  const videos = useShowEpisodes.getState().known[id]?.videos;
  const season = seasonClosed(videos, event.videoId, now);
  if (!season) return;
  const title = { key, kind: "show" as const, name: event.name, ...art, season };
  const finish: Finish = { key, kind: "show", name: event.name, season, at: now, how: "saw" };
  // The show itself is finished only when nothing is left of it; a season done just counts.
  if (showPlace(videos, event.videoId, true, now)?.left === 0) finishTitle(title, { how: "saw", season });
  else { change((data) => ({ finishes: addFinish(data.finishes, finish) })); backlogLog("a season finished (Core saw the end)"); }
  pending.push(title);
}
