// Picks Jarvis's line for a situation from the bank (lines.ts), fills it with real figures, and keeps the
// last eight lines shown so none of them comes back, across restarts.
import { t } from "../../i18n";
import type { Game } from "../../types";
import { playedTime, size } from "../../util";
import { isEmulatedGame } from "../../views/libraryView";
import { hltbCached } from "../hltb";
import { JARVIS_LINES, type JarvisFacts, type JarvisLine, type JarvisSituation } from "./lines";

const MEMORY_KEY = "core.jarvis.recent.v1";
/** Vonn: never any of the last eight lines again. */
const MEMORY = 8;

function recent(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(MEMORY_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === "string").slice(-MEMORY) : [];
  } catch { return []; }
}

function remember(id: string) {
  const next = [...recent().filter((entry) => entry !== id), id].slice(-MEMORY);
  try { localStorage.setItem(MEMORY_KEY, JSON.stringify(next)); } catch { /* storage full or unavailable */ }
}

const present = (value: unknown) => value !== undefined && value !== null && value !== "" && (typeof value !== "number" || Number.isFinite(value));
const usable = (line: JarvisLine, facts: JarvisFacts) => (line.needs ?? []).every((need) => present(facts[need])) && (line.when?.(facts) ?? true);

/** Where a situation's own lines run out (all shown lately, or missing a figure), these take over. */
const FALLBACK: Partial<Record<JarvisSituation, JarvisSituation>> = { time: "greeting", greeting: "time", surprise: "any" };

/**
 * One line for the situation: a usable line of its own not among the last eight shown, else one from its
 * fallback bank, else (never in practice: each pair holds nine or more usable lines) the one shown longest ago.
 */
export function jarvisSpeak(situation: JarvisSituation, facts: JarvisFacts): string {
  const shown = recent();
  const own = JARVIS_LINES[situation].filter((line) => usable(line, facts));
  const backup = JARVIS_LINES[FALLBACK[situation] ?? "any"].filter((line) => usable(line, facts));
  const fresh = (lines: JarvisLine[]) => lines.filter((line) => !shown.includes(line.id));
  const pool = fresh(own).length ? fresh(own) : fresh(backup).length ? fresh(backup) : [...own, ...backup]
    .sort((a, b) => shown.indexOf(a.id) - shown.indexOf(b.id)).slice(0, 1);
  const line = pool[Math.floor(Math.random() * pool.length)];
  if (!line) return "";
  remember(line.id);
  const vars: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(facts)) if (present(value) && (typeof value === "string" || typeof value === "number")) vars[key] = value;
  return t(line.text, vars);
}

// ---- Facts -------------------------------------------------------------------------------------

const DAY = 86_400_000;
const calendarDay = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Calendar days since a Unix time in seconds, or null when unknown or in the future. */
function daysSince(seconds: number | null | undefined): number | null {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0 || seconds * 1000 > Date.now()) return null;
  return calendarDay(new Date()) - calendarDay(new Date(seconds * 1000));
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const monthOf = (seconds: number, withYear: boolean) => {
  const date = new Date(seconds * 1000);
  return withYear ? `${MONTHS[date.getMonth()]} ${date.getFullYear()}` : MONTHS[date.getMonth()];
};

/** "earlier today", "yesterday", "3 days ago", "last week", "2 weeks ago", "in October", "in October 2025". */
export function whenText(seconds: number | null | undefined): string | undefined {
  const days = daysSince(seconds);
  if (days == null) return undefined;
  if (days <= 0) return "earlier today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  if (days < 14) return "last week";
  if (days < 30) return `${Math.floor(days / 7)} weeks ago`;
  return `in ${monthOf(seconds!, days > 330)}`;
}

/** "since yesterday", "for 3 days", "for 2 weeks", "since October", "since October 2025"; nothing for today. */
export function sinceText(seconds: number | null | undefined): string | undefined {
  const days = daysSince(seconds);
  if (days == null || days <= 0) return undefined;
  if (days === 1) return "since yesterday";
  if (days < 7) return `for ${days} days`;
  if (days < 30) return `for ${plural(Math.floor(days / 7), "week", "weeks")}`;
  return `since ${monthOf(seconds!, days > 330)}`;
}

/** "today", "yesterday", "3 days ago", "last week", "2 weeks ago" (only for the last month). */
function addedText(seconds: number | null | undefined): string | undefined {
  const days = daysSince(seconds);
  if (days == null || days > 31) return undefined;
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  if (days < 14) return "last week";
  return `${Math.floor(days / 7)} weeks ago`;
}

/** "about 12 hours" without the "about": the lines say that themselves. Nothing under an hour. */
function hoursText(hours: number): string | undefined {
  if (!(hours >= 1)) return undefined;
  return plural(Math.round(hours), "hour", "hours");
}

/** Everything Core knows about a game for Jarvis's lines; a field is left out when it isn't known. */
export function gameFacts(game: Game, extra: Partial<JarvisFacts> = {}): JarvisFacts {
  const minutes = Number.isFinite(game.playtimeMinutes) ? game.playtimeMinutes : 0;
  const a = game.achievements;
  const times = hltbCached(game);
  const main = times ? times.main || times.extras || 0 : 0;
  const playedHours = minutes / 60;
  return {
    name: game.name,
    played: minutes > 0 ? playedTime(minutes) : undefined,
    unlocked: a && a.total > 0 ? a.unlocked : undefined,
    total: a && a.total > 0 ? a.total : undefined,
    percent: a && a.percent > 0 ? Math.round(a.percent) : undefined,
    left: a && a.total > 0 && a.unlocked < a.total ? a.total - a.unlocked : undefined,
    when: whenText(game.lastPlayed),
    since: sinceText(game.lastPlayed),
    added: addedText(game.installedAt ?? game.addedAt),
    beat: main ? hoursText(main) : undefined,
    full: times?.completionist ? hoursText(times.completionist) : undefined,
    storyLeft: main && main - playedHours >= 1 && playedHours > 0 ? hoursText(main - playedHours) : undefined,
    size: game.installed && game.sizeBytes && !isEmulatedGame(game) ? size(game.sizeBytes) : undefined,
    neverPlayed: minutes === 0 && !game.lastPlayed,
    installed: !!game.installed,
    hour: new Date().getHours(),
    ...extra,
  };
}
