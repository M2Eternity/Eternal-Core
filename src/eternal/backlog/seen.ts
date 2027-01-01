// Core 4.1.0 (drawing 115): what Core can see by itself for the backlog: the library's play time and achievements,
// HowLongToBeat, the club's pick, and Stremio's own history on this PC. Read while a page that needs it is open.
import { useEffect, useMemo, useState } from "react";
import { readCinemaAccount, readCinemaHistory, readCinemaLibrary } from "../../cinemaState";
import { useServiceLinks } from "../../serviceLinks";
import { isGame, useStore } from "../../store";
import type { Game } from "../../types";
import { isEmulatedGame } from "../../views/libraryView";
import { useAchievementLists } from "../achievements/data";
import { isAdult } from "../adult/adult";
import { refreshClub, useClub } from "../club/data";
import { matchGame } from "../club/match";
import { completedOn } from "../game/complete";
import { useGamePref } from "../game/prefs";
import { hltbCached } from "../hltb";
import { continueArt, continueList, knownMetas, type WatchAccount, type WatchHistory, type WatchMeta } from "../home/continueRules";
import { storyState } from "../jarvis/todayRules";
import { useFinished, loadFinished } from "../streams/finished";
import { lengthSeconds } from "../streams/fitRules";
import { followShows, useShowEpisodes } from "../streams/showEpisodes";
import { isTool } from "../utilities";
import { allFinishes, showPlace, type Finish, type Seen, type SeenFilm, type SeenGame, type SeenShow } from "./rules";
import { useBacklog } from "./store";
import { onlineOnly, useGameTags } from "./tags";

/** His games the backlog may hold: no tools, no apps, no hidden or adult ones. */
export const backlogGames = (games: readonly Game[]) => games.filter((game) => !game.hidden && isGame(game) && !isTool(game) && !isAdult(game));

export function seenGame(game: Game): SeenGame {
  const times = hltbCached(game);
  return { id: game.id, name: game.name, minutes: game.playtimeMinutes, last: (game.lastPlayed ?? 0) * 1000, retro: isEmulatedGame(game), online: onlineOnly(game),
    main: times ? times.main || times.extras || null : null, installed: game.installed, story: storyState(useAchievementLists.getState().lists[game.id]?.list),
    all: !!game.achievements && game.achievements.total > 0 && game.achievements.unlocked >= game.achievements.total };
}

/** The club's current pick he has: the month's first (the retro place follows the club). */
export function clubGame(games: readonly Game[]): Game | null {
  const picks = useClub.getState().feed?.picks ?? [];
  for (const event of ["month", "week", "season", "special", "romhack"]) {
    const pick = picks.find((item) => item.event === event);
    const game = pick && matchGame(games as Game[], pick.title, pick.console);
    if (game) return game;
  }
  return null;
}

/** Pictures for a show or film: wide art first, its poster last. */
export function titleArt(title: { key: string; poster?: string; background?: string }): string[] {
  const id = title.key.slice(title.key.indexOf(":") + 1);
  const type = title.key.startsWith("film:") ? "movie" : "series";
  const art = continueArt({ meta: { id, type, name: "", poster: title.poster, background: title.background }, videoId: "" });
  return [...art.wide.map((pick) => pick.src), ...(art.poster ? [art.poster] : [])];
}

type Cinema = Pick<Seen, "shows" | "films" | "watchlist"> & { metas: Record<string, WatchMeta> };
const NO_CINEMA: Cinema = { shows: [], films: [], watchlist: [], metas: {} };

function readCinema(profile: string, now: number): Cinema {
  try {
    const history = readCinemaHistory(profile) as unknown as WatchHistory[];
    const library = readCinemaLibrary(profile).map((item) => item.meta as unknown as WatchMeta);
    const metas = knownMetas([...history.map((item) => item.meta), ...library]);
    const going = continueList(history, readCinemaAccount(profile) as unknown as WatchAccount[], 40);
    const { known } = useShowEpisodes.getState();
    const { watched } = useBacklog.getState().data;
    const finished = new Set(useFinished.getState().list.map((title) => title.id));
    const shows = new Map<string, SeenShow>();
    const films: SeenFilm[] = [];
    for (const entry of going) {
      const background = entry.meta.background ?? metas[`${entry.meta.type}:${entry.meta.id}`]?.background;
      if (entry.meta.type === "movie") {
        films.push({ id: entry.meta.id, name: entry.meta.name, part: entry.position / entry.duration, last: entry.updated, seconds: entry.duration, poster: entry.meta.poster, background });
      } else if (entry.meta.type === "series") {
        const videos = known[entry.meta.id]?.videos;
        const place = showPlace(videos, entry.videoId, false, now);
        const fresh = (videos ?? []).some((video) => { const at = Date.parse(video.released ?? ""); return at > entry.updated && at <= now; });
        shows.set(entry.meta.id, { id: entry.meta.id, name: entry.meta.name, last: entry.updated, of: place?.of ?? null, on: place?.on ?? null, left: place?.left ?? null,
          fresh, poster: entry.meta.poster, background, videoId: entry.videoId, seconds: entry.duration });
      }
    }
    // Between two episodes Stremio's history has nothing for a show: Core's own last look keeps its place.
    for (const show of Object.values(watched)) {
      const before = shows.get(show.id);
      if (before && before.last >= show.at) continue;
      const place = showPlace(known[show.id]?.videos, show.videoId, show.ended, now);
      const meta = metas[`series:${show.id}`];
      const fresh = (known[show.id]?.videos ?? []).some((video) => { const at = Date.parse(video.released ?? ""); return at > show.at && at <= now; });
      shows.set(show.id, { id: show.id, name: show.name, last: show.at, of: place?.of ?? null, on: place?.on ?? null, left: place?.left ?? null, fresh,
        poster: before?.poster ?? meta?.poster ?? show.poster, background: before?.background ?? meta?.background ?? show.background,
        videoId: place?.next ?? (show.ended ? undefined : show.videoId), seconds: before?.seconds ?? show.seconds });
    }
    const watchlist: SeenShow[] = [];
    for (const meta of library) {
      if (finished.has(meta.id)) continue;
      const known_ = meta as WatchMeta & { runtime?: unknown };
      if (meta.type === "movie" && !films.some((film) => film.id === meta.id)) films.push({ id: meta.id, name: meta.name, part: 0, last: 0, seconds: lengthSeconds(known_.runtime), poster: meta.poster, background: meta.background });
      if (meta.type === "series" && !shows.has(meta.id)) {
        const of = known[meta.id]?.videos.filter((video) => Number(video.season) > 0).length ?? null;
        watchlist.push({ id: meta.id, name: meta.name, last: 0, of, on: null, left: of, fresh: false, poster: meta.poster, background: meta.background });
      }
    }
    return { shows: [...shows.values()], films, watchlist, metas };
  } catch { return NO_CINEMA; }
}

/** Everything Core sees, kept fresh while `active`. */
export function useSeen(active: boolean): { seen: Seen; games: Game[]; finishes: Finish[]; metas: Record<string, WatchMeta> } {
  const all = useStore((state) => state.games);
  const profile = useServiceLinks((state) => state.stremioProfile);
  const feed = useClub((state) => state.feed);
  const lists = useAchievementLists((state) => state.lists);
  const tags = useGameTags((state) => state.byId);
  const known = useShowEpisodes((state) => state.known);
  const watched = useBacklog((state) => state.data.watched);
  const own = useBacklog((state) => state.data.finishes);
  const ended = useFinished((state) => state.list);
  const completed = useGamePref("completed");
  const [look, setLook] = useState(0);
  useEffect(() => { if (active) { setLook((n) => n + 1); void refreshClub(); } }, [active]);
  useEffect(() => { if (profile) loadFinished(profile); }, [profile]);
  const games = useMemo(() => backlogGames(all), [all]);
  const cinema = useMemo(() => profile ? readCinema(profile, Date.now()) : NO_CINEMA, [profile, look, known, watched, ended]); // eslint-disable-line react-hooks/exhaustive-deps
  // Their episode lists are read once a day, as Continue watching does (streams/showEpisodes.ts).
  useEffect(() => {
    if (!active || !profile) return;
    const entries = continueList(readCinemaHistory(profile) as unknown as WatchHistory[], readCinemaAccount(profile) as unknown as WatchAccount[], 12);
    const kept = Object.values(watched).map((show) => ({ meta: { id: show.id, type: "series", name: show.name }, videoId: show.videoId, updated: show.at }));
    followShows([...entries, ...kept.filter((show) => !entries.some((entry) => entry.meta.id === show.meta.id))] as Parameters<typeof followShows>[0]);
  }, [active, profile, watched]);
  const seen = useMemo((): Seen => ({ games: games.map(seenGame), shows: cinema.shows, films: cinema.films, watchlist: cinema.watchlist, clubId: clubGame(games)?.id ?? null }),
    [games, cinema, feed, lists, tags, look]); // eslint-disable-line react-hooks/exhaustive-deps
  const finishes = useMemo(() => {
    const byId = new Map(games.map((game) => [game.id, game.name]));
    const marked = Object.keys(completed).flatMap((id) => {
      const [year, month, day] = (completedOn(id) ?? "").split("-").map(Number);
      return year && month && day && byId.has(id) ? [{ id, name: byId.get(id)!, at: new Date(year, month - 1, day, 12).getTime() }] : [];
    });
    return allFinishes(own, marked, ended);
  }, [games, completed, own, ended]);
  return { seen, games, finishes, metas: cinema.metas };
}
