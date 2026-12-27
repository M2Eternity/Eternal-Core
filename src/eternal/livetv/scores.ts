// Core 3.4.0 (boards M34Score, M34Wait, M34Tip): his teams' scores and their game notices.
// - Scores come from Core's backend (scores.rs): BALLDONTLIE for the NBA, Highlightly for the NFL, each with his own free key.
//   With no key there's no score at all; nothing else changes. New scores about every 30 seconds while one of his games is on
//   (every 2 minutes for the NFL, whose free plan allows 100 looks a day), and only now and then otherwise.
// - Every change is kept with the time it came in, and the score at the top shows the one from a set time ago (Settings, and
//   each channel its own in X while watching), so it never gives away the next basket (scoreRules.ts).
// - The game notices: 10 minutes before each of his teams' games, with a quick start (Home, then A: TipCard.tsx), and one a night
//   for the rest of the NBA. The games come from the TV guide, so the notices work without any key; a score key adds the games
//   the guide doesn't list. Core only, never his phone.
import { create } from "zustand";
import { api, isTauri } from "../../api";
import { notify } from "../../notifications";
import { t } from "../../i18n";
import { useStore } from "../../store";
import { core } from "../coreApi";
import { eternalSettings } from "../settings";
import { firstOfNight, NBA_SCORES, noticeDue, onTop, remember, scoresOn, shownAt, sideIs, type Game, type Snapshot } from "./scoreRules";
import { teamOf } from "./sports";
import { useLiveNow } from "./liveSession";

type Reply = { games: Game[]; error: string | null; keyed: boolean; at: number };

export const useScores = create<{ history: Record<string, Snapshot[]>; games: Record<string, Game>; keyed: { nba: boolean; nfl: boolean };
  error: { nba: string | null; nfl: string | null } }>(() => ({ history: {}, games: {}, keyed: { nba: false, nfl: false }, error: { nba: null, nfl: null } }));

const log = (line: string) => { try { api.log("info", `[core:scores] ${line}`); } catch { /* outside the app */ } };

/** A team's name as Sports knows it ("nba:pistons" → "Pistons"). */
export function teamName(id: string): string { return teamOf(id)?.name ?? ""; }

/** Every name a team goes by (its aliases too), for matching a score service's game. */
export function teamNames(id: string): string[] {
  const team = teamOf(id);
  if (!team) return [];
  const entry = team.league.teams?.find(([shown]) => shown === team.name);
  return entry ? [...entry] : [team.name];
}

/** His teams that play in a game, by id. */
export function teamsIn(game: Game, teams: readonly string[] = eternalSettings().scoreTeams): string[] {
  return teams.filter((id) => id.startsWith(`${game.league}:`) && (sideIs(game.home, teamNames(id)) || sideIs(game.away, teamNames(id))));
}

/** Eastern time's offset from UTC now, in minutes (the leagues file games by Eastern dates). */
function easternOffset(): number {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "numeric",
      day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(Date.now()).map((part) => [part.type, part.value]));
    const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute);
    return Math.round((local - Date.now()) / 60_000);
  } catch { return -300; }
}

const lastAsked = { nba: 0, nfl: 0 };

/** Whether a league needs a fresh look now: often while his game is on or near, seldom otherwise. */
function wants(league: "nba" | "nfl", now: number): boolean {
  if (!scoresOn(league)) return false; // 3.4.0: NBA scores hidden (scoreRules.ts NBA_SCORES)
  const prefs = eternalSettings();
  const mine = prefs.scoreTeams.some((id) => id.startsWith(`${league}:`));
  if (!mine && !(league === "nba" && prefs.scoreRestOfNba)) return false;
  const games = Object.values(useScores.getState().games).filter((game) => game.league === league);
  const hot = games.some((game) => (game.state === "live" || game.state === "half" || (game.state === "scheduled" && game.start * 1000 - now < 30 * 60_000
    && game.start * 1000 > now - 3600_000)) && (teamsIn(game).length > 0 || league === "nba" && !mine));
  const gap = hot ? (league === "nfl" ? 120_000 : 30_000) : (league === "nfl" ? 3 * 3600_000 : 10 * 60_000);
  return now - lastAsked[league] >= gap;
}

async function look(league: "nba" | "nfl") {
  lastAsked[league] = Date.now();
  const reply = await core<Reply>("scores_games", { league, offset: easternOffset() }).catch(() => null);
  if (!reply) return;
  const now = Date.now();
  useScores.setState((state) => {
    const history = { ...state.history };
    const games = { ...state.games };
    for (const game of reply.games) {
      const key = `${game.league}:${game.id}`;
      games[key] = game;
      history[key] = remember(history[key] ?? [], game, now);
    }
    // Games over for a day are let go.
    for (const key of Object.keys(history)) {
      const last = history[key][history[key].length - 1];
      if (last && now - last.at > 24 * 3600_000) { delete history[key]; delete games[key]; }
    }
    return { history, games, keyed: { ...state.keyed, [league]: reply.keyed }, error: { ...state.error, [league]: reply.error } };
  });
}

/** The scores of his games as the top shows them now: held back by the score timing, the newest change first. */
export function shownScores(now = Date.now()): Snapshot[] {
  const prefs = eternalSettings();
  const { history } = useScores.getState();
  const live = useLiveNow.getState();
  const out: Snapshot[] = [];
  for (const [key, list] of Object.entries(history)) {
    const game = list[list.length - 1]?.game;
    if (!game || prefs.scoreHidden.includes(key) || !scoresOn(game.league)) continue;
    const mine = teamsIn(game, prefs.scoreTeams);
    if (!mine.length) continue;
    // The channel his picture comes from keeps its own timing; elsewhere the default.
    const watching = live.channel && live.teams.some((team) => mine.includes(team));
    const delay = (watching ? prefs.scoreDelayByChannel[live.channel!] ?? prefs.scoreDelay : prefs.scoreDelay) * 1000;
    const shown = shownAt(list, now, delay);
    if (shown && onTop(shown, now)) out.push({ ...shown, game: { ...shown.game, id: key } });
  }
  return out.sort((a, b) => b.at - a.at);
}

// ——— Game notices ———

type Upcoming = { key: string; teams: string[]; start: number; title: string; league: string };
export const useTip = create<{ game: Upcoming | null; at: number }>(() => ({ game: null, at: 0 }));
const told = new Set<string>();
let nightTold = "";

/** His teams' games in the next couple of hours, from the TV guide (no key needed) and from the score services. */
async function upcoming(now: number): Promise<Upcoming[]> {
  const prefs = eternalSettings();
  const out: Upcoming[] = [];
  for (const game of Object.values(useScores.getState().games)) {
    if (game.state !== "scheduled" || !game.start || !scoresOn(game.league)) continue;
    const teams = teamsIn(game, prefs.scoreTeams);
    if (teams.length) out.push({ key: `${game.league}:${game.id}`, teams, start: game.start, league: game.league,
      title: `${game.away.name} at ${game.home.name}` });
  }
  const names = prefs.scoreTeams.flatMap(teamNames);
  if (names.length && useStore.getState().settings) {
    const found = await core<Record<string, { start: number; title: string; subtitle?: string }[]>>("livetv_find",
      { keys: [], words: names, from: Math.floor(now / 1000), to: Math.floor(now / 1000) + 3 * 3600 }).catch(() => ({} as Record<string, never>));
    for (const list of Object.values(found)) for (const programme of list) {
      const text = programme.subtitle ?? programme.title;
      if (!/ (at|vs\.?|v\.?|@) /i.test(` ${text} `)) continue;
      const teams = prefs.scoreTeams.filter((id) => teamNames(id).some((name) => new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)));
      if (!teams.length) continue;
      out.push({ key: `guide:${teams.sort().join("+")}:${Math.round(programme.start / 1800)}`, teams, start: programme.start, title: text, league: teams[0].split(":")[0] });
    }
  }
  // One per game: the same teams within an hour are one game (the score service's name wins).
  const unique: Upcoming[] = [];
  for (const entry of out) if (!unique.some((seen) => seen.teams.some((team) => entry.teams.includes(team)) && Math.abs(seen.start - entry.start) < 3600)) unique.push(entry);
  return unique;
}

async function checkNotices() {
  const prefs = eternalSettings();
  const now = Date.now();
  const games = await upcoming(now);
  for (const game of games) {
    if (told.has(game.key) || !noticeDue(game.start, now, prefs.scoreNoticeMinutes)) continue;
    told.add(game.key);
    const minutes = Math.max(1, Math.round((game.start * 1000 - now) / 60_000));
    useTip.setState({ game, at: now });
    log(`notice: one of his teams plays in ${minutes} min`);
    notify(t("{title} · In {n} minutes · Home, then A", { title: game.title, n: minutes }), "info", "system", false,
      { brand: "liveGame", overGame: prefs.scoreOverGame === "small", duration: prefs.scoreOverGame === "small" ? 8000 : undefined });
  }
  // The rest of the NBA: one notice a night, before the first game, never one for each game.
  if (NBA_SCORES && prefs.scoreRestOfNba) {
    const night = new Date(now - 6 * 3600_000).toDateString();
    const starts = Object.values(useScores.getState().games).filter((game) => game.league === "nba" && game.state === "scheduled" && !teamsIn(game, prefs.scoreTeams).length).map((game) => game.start);
    const first = firstOfNight(starts, now);
    if (first && nightTold !== night && noticeDue(first.start, now, Math.max(10, prefs.scoreNoticeMinutes))) {
      nightTold = night;
      const time = new Date(first.start * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      log(`notice: the NBA tonight, ${first.count} games`);
      notify(t("NBA tonight: first of {n} at {time} · Home, then A for the whole list", { n: first.count, time }), "info", "system", false,
        { brand: "liveGame", overGame: prefs.scoreOverGame === "small", duration: prefs.scoreOverGame === "small" ? 8000 : undefined });
      useTip.setState({ game: { key: `night:${night}`, teams: [], start: first.start, title: t("NBA tonight"), league: "nba" }, at: now });
    }
  }
}

let started = false;
/** Started once from index.ts: the scores while there's a key, and the notices from the guide. */
export function watchScores() {
  if (started || !isTauri) return;
  started = true;
  let ticks = 0;
  const tick = () => {
    if (!useStore.getState().settings) return;
    const now = Date.now();
    for (const league of ["nba", "nfl"] as const) if (wants(league, now)) void look(league);
    // The notices are looked at every minute.
    if (ticks++ % 2 === 0) void checkNotices().catch(() => undefined);
  };
  window.setTimeout(tick, 20_000);
  window.setInterval(tick, 30_000);
}
