// Core 4.1.0 (drawing 115, board M41Backlog): the backlog's rules, pure (rules.test.mjs loads this file as it is).
// Three games at once (modern, retro, online) and three shows; everything else waits. A title is playing, waiting, finished
// or dropped. Core fills a place from what it sees (play time, watch progress, the club's pick); only his own word, or a film
// or a season Core itself saw end, ever counts as finished.

export type Kind = "game" | "show" | "film";
export type Status = "playing" | "waiting" | "finished" | "dropped";
export type Place = "modern" | "retro" | "online";
export const PLACES: readonly Place[] = ["modern", "retro", "online"];

/** What he (or Core, from his press) said about one title. */
export type Entry = { key: string; kind: Kind; name: string; status: Status; place?: Place; /** When it last moved, ms. */ at: number;
  /** He put it at the front of Up next. */ next?: boolean; poster?: string; background?: string };
/** One thing finished: the goal's marks. A show counts once a season. */
export type Finish = { key: string; kind: Kind; name: string; at: number; season?: number; /** "said": he marked it. "saw": Core saw the end. */
  how: "said" | "saw"; stars?: number; line?: string; hours?: number; days?: number; genres?: string[] };
export type Counts = { games: boolean; shows: boolean; films: boolean };
/** A show as Core last saw him watch it, kept between episodes (Stremio's own history forgets a finished episode). */
export type Watched = { id: string; name: string; videoId: string; /** That episode was seen to its end. */ ended: boolean; at: number; poster?: string; background?: string; /** How long an episode runs. */ seconds?: number };
/** A note in a game's journal: words only, and only ones he saved. */
export type Note = { id: string; gameId: string; /** "2027-01-09" */ day: string; at: number; text: string };

export type Backlog = {
  version: 1;
  entries: Record<string, Entry>;
  finishes: Finish[];
  /** The goal for each year: a number, or null for no goal. */
  goals: Record<string, number | null>;
  counts: Counts;
  watched: Record<string, Watched>;
  /** "Not for me" on a pick: never suggested again. */
  notForMe: string[];
  /** Questions asked once: "quiet:<key>", "finished:<key>". */
  asked: string[];
  notes: Note[];
  /** Games whose journal was shown after finishing. */
  journalShown: string[];
};

export const GOALS: readonly (number | null)[] = [12, 18, 24, 30, null];
export const emptyBacklog = (): Backlog => ({ version: 1, entries: {}, finishes: [], goals: {}, counts: { games: true, shows: true, films: true },
  watched: {}, notForMe: [], asked: [], notes: [], journalShown: [] });

const list = <T,>(value: unknown, ok: (item: Record<string, unknown>) => boolean): T[] =>
  Array.isArray(value) ? value.filter((item) => !!item && typeof item === "object" && ok(item as Record<string, unknown>)) as T[] : [];
const map = <T,>(value: unknown, ok: (item: Record<string, unknown>) => boolean): Record<string, T> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([, item]) => !!item && typeof item === "object" && ok(item as Record<string, unknown>))) as Record<string, T>;
};
const words = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
const STATUSES = ["playing", "waiting", "finished", "dropped"];

/** The saved file as a backlog: what can't be read is left out, never the rest with it. Null: not a backlog at all. */
export function readBacklog(raw: unknown): Backlog | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const saved = raw as Record<string, unknown>;
  const counts = (saved.counts ?? {}) as Partial<Counts>;
  const goals = Object.fromEntries(Object.entries((saved.goals ?? {}) as Record<string, unknown>)
    .filter(([year, goal]) => /^\d{4}$/.test(year) && (goal === null || (typeof goal === "number" && goal > 0)))) as Record<string, number | null>;
  return {
    version: 1,
    entries: map<Entry>(saved.entries, (item) => typeof item.key === "string" && typeof item.name === "string" && STATUSES.includes(String(item.status))),
    finishes: list<Finish>(saved.finishes, (item) => typeof item.key === "string" && typeof item.name === "string" && Number.isFinite(item.at)),
    goals, counts: { games: counts.games !== false, shows: counts.shows !== false, films: counts.films !== false },
    watched: map<Watched>(saved.watched, (item) => typeof item.videoId === "string" && Number.isFinite(item.at)),
    notForMe: words(saved.notForMe), asked: words(saved.asked),
    notes: list<Note>(saved.notes, (item) => typeof item.text === "string" && typeof item.gameId === "string" && typeof item.day === "string"),
    journalShown: words(saved.journalShown),
  };
}

export const gameKey = (id: string) => `game:${id}`;
export const titleKey = (type: string, id: string) => `${type === "movie" ? "film" : "show"}:${id}`;
export const idOf = (key: string) => key.slice(key.indexOf(":") + 1);

// ——— What Core sees ———

const DAY = 86_400_000;
/** Played or watched within this long is "on the go"; longer untouched, Jarvis asks once (M41Picks). */
export const QUIET_MS = 35 * DAY;

export type SeenGame = { id: string; name: string; minutes: number; /** ms, 0 when never. */ last: number; retro: boolean; online: boolean;
  /** The story's length in hours, when known. */ main?: number | null; installed: boolean;
  /** Story achievements: done of total. */ story?: { done: number; total: number; ended?: boolean } | null; /** Every achievement is his. */ all?: boolean };
export type SeenShow = { id: string; name: string; /** ms */ last: number; /** Released episodes of the show, and which one he's on (1 = the first). */
  of: number | null; on: number | null; left: number | null; fresh: boolean; poster?: string; background?: string;
  /** The episode to watch now, and how long one runs, when known. */ videoId?: string; seconds?: number };
export type SeenFilm = { id: string; name: string; /** 0 to 1; 0 = on his watchlist, not begun. */ part: number; last: number; seconds: number | null; poster?: string; background?: string };
export type Seen = { games: readonly SeenGame[]; shows: readonly SeenShow[]; films: readonly SeenFilm[]; /** Saved in Stremio, not begun. */ watchlist: readonly SeenShow[];
  /** The club's pick, when he has it. */ clubId: string | null };

export type Slot = { key: string; kind: Kind; name: string; game?: SeenGame; show?: SeenShow; /** The club's pick of the month. */ club?: boolean;
  /** Core filled the place from what it saw; he hasn't said so himself. */ seen: boolean };
export type Next = { key: string; kind: Kind; name: string; game?: SeenGame; show?: SeenShow; film?: SeenFilm; place?: Place };
export type Board = { games: Record<Place, Slot | null>; shows: (Slot | null)[]; next: Next[]; waiting: number };

export const SHOW_PLACES = 3;
export const placeOfGame = (game: Pick<SeenGame, "retro" | "online">): Place => game.retro ? "retro" : game.online ? "online" : "modern";

/** Who sits in the three and three, what comes next, and how many wait. His own word wins over what Core sees. */
export function board(backlog: Pick<Backlog, "entries">, seen: Seen, now: number, nextCount = 4): Board {
  const { entries } = backlog;
  const said = (key: string) => entries[key]?.status;
  const playing = Object.values(entries).filter((entry) => entry.status === "playing").sort((a, b) => b.at - a.at);
  const byGame = new Map(seen.games.map((game) => [gameKey(game.id), game]));
  const byShow = new Map([...seen.watchlist, ...seen.shows].map((show) => [titleKey("series", show.id), show]));
  const games: Record<Place, Slot | null> = { modern: null, retro: null, online: null };
  const clubKey = seen.clubId ? gameKey(seen.clubId) : null;
  for (const entry of playing) {
    if (entry.kind !== "game") continue;
    const game = byGame.get(entry.key);
    const place = entry.place ?? (game ? placeOfGame(game) : "modern");
    if (!games[place]) games[place] = { key: entry.key, kind: "game", name: game?.name ?? entry.name, game, club: entry.key === clubKey, seen: false };
  }
  const taken = () => new Set(Object.values(games).flatMap((slot) => slot ? [slot.key] : []));
  const club = clubKey ? byGame.get(clubKey) : undefined;
  if (!games.retro && club && !said(clubKey!)) games.retro = { key: clubKey!, kind: "game", name: club.name, game: club, club: true, seen: true };
  const recent = seen.games.filter((game) => game.minutes >= 30 && game.last > now - QUIET_MS && !said(gameKey(game.id))).sort((a, b) => b.last - a.last);
  for (const place of PLACES) {
    if (games[place]) continue;
    const used = taken();
    const game = recent.find((item) => placeOfGame(item) === place && !used.has(gameKey(item.id)));
    if (game) games[place] = { key: gameKey(game.id), kind: "game", name: game.name, game, club: gameKey(game.id) === clubKey, seen: true };
  }
  const shows: Slot[] = [];
  for (const entry of playing) {
    if (entry.kind !== "show" || shows.length >= SHOW_PLACES) continue;
    const show = byShow.get(entry.key);
    shows.push({ key: entry.key, kind: "show", name: show?.name ?? entry.name, show, seen: false });
  }
  const going = [...seen.shows].filter((show) => !said(titleKey("series", show.id)) && show.left !== 0).sort((a, b) => b.last - a.last);
  for (const show of going) {
    if (shows.length >= SHOW_PLACES) break;
    if (show.last > now - QUIET_MS) shows.push({ key: titleKey("series", show.id), kind: "show", name: show.name, show, seen: true });
  }
  const placed = new Set([...taken(), ...shows.map((slot) => slot.key)]);
  const { items, waiting } = waitingList(backlog, seen, placed);
  const open = new Set<Place>(PLACES.filter((place) => !games[place]));
  return { games, shows: Array.from({ length: SHOW_PLACES }, (_, at) => shows[at] ?? null),
    next: upNext(items, open, shows.length < SHOW_PLACES, nextCount), waiting };
}

/** Who could take an open place: what waits for it, then games of his that fit it and were never begun, the shortest first. */
export function candidates(backlog: Pick<Backlog, "entries">, seen: Seen, place: Place | "show", now: Pick<Board, "games" | "shows">, count = 8): Next[] {
  const placed = new Set([...Object.values(now.games), ...now.shows].flatMap((slot) => slot ? [slot.key] : []));
  const kind: Kind = place === "show" ? "show" : "game";
  const waiting = waitingList(backlog, seen, placed).items.filter((item) => item.kind === kind && (kind === "show" || item.place === place))
    .sort((a, b) => Number(b.first) - Number(a.first) || Number(b.said) - Number(a.said) || a.score - b.score);
  const had = new Set(waiting.map((item) => item.key));
  const fresh: Next[] = kind === "show" ? [] : seen.games.filter((game) => placeOfGame(game) === place && !backlog.entries[gameKey(game.id)] && !placed.has(gameKey(game.id)) && !had.has(gameKey(game.id)))
    .sort((a, b) => (place === "online" ? b.last - a.last : 0) || (a.main ?? 999) - (b.main ?? 999) || Number(b.installed) - Number(a.installed) || a.name.localeCompare(b.name))
    .map((game) => ({ key: gameKey(game.id), kind: "game", name: game.name, game, place: place as Place }));
  return [...waiting.map(plainNext), ...fresh].slice(0, count);
}
const plainNext = ({ said: _said, first: _first, at: _at, score: _score, ...next }: Waiting): Next => next;

type Waiting = Next & { said: boolean; first: boolean; at: number; score: number };

/** Everything that waits: what he put there, what he began and left, and his Stremio watchlist. Not his whole library. */
function waitingList(backlog: Pick<Backlog, "entries">, seen: Seen, placed: ReadonlySet<string>): { items: Waiting[]; waiting: number } {
  const { entries } = backlog;
  const items: Waiting[] = [];
  const free = (key: string) => !placed.has(key) && (!entries[key] || entries[key].status === "waiting" || entries[key].status === "playing");
  const add = (item: Next, score: number) => {
    const entry = entries[item.key];
    items.push({ ...item, said: !!entry, first: !!entry?.next, at: entry?.at ?? 0, score });
  };
  const seenKeys = new Set<string>();
  for (const game of seen.games) {
    const key = gameKey(game.id);
    if (!free(key) || (!entries[key] && (game.minutes < 30 || game.online))) continue;
    seenKeys.add(key);
    const place = entries[key]?.place ?? placeOfGame(game);
    // Nearest its end first, then the shorter one; a length nobody knows comes after.
    const left = game.main ? Math.max(.5, game.main - game.minutes / 60) : 60;
    add({ key, kind: "game", name: game.name, game, place }, left);
  }
  for (const show of [...seen.shows, ...seen.watchlist]) {
    const key = titleKey("series", show.id);
    if (seenKeys.has(key) || !free(key) || show.left === 0) continue;
    seenKeys.add(key);
    add({ key, kind: "show", name: show.name, show }, show.left ?? 40);
  }
  for (const film of seen.films) {
    const key = titleKey("movie", film.id);
    if (seenKeys.has(key) || !free(key)) continue;
    seenKeys.add(key);
    add({ key, kind: "film", name: film.name, film }, film.part > 0 ? 0 : 1);
  }
  // A title he put there that Core can't see right now (a game uninstalled and gone, a show read on another day) still waits.
  for (const entry of Object.values(entries)) {
    if (entry.status === "waiting" && !seenKeys.has(entry.key) && !placed.has(entry.key)) add({ key: entry.key, kind: entry.kind, name: entry.name, place: entry.place }, 50);
  }
  return { items, waiting: items.length };
}

/** Up next: what he put first, then one of each: a game for an open place, a retro one, a film, a show. */
function upNext(items: readonly Waiting[], open: ReadonlySet<Place>, showOpen: boolean, count: number): Next[] {
  const out: Waiting[] = [];
  const take = (item: Waiting | undefined) => { if (item && out.length < count && !out.includes(item)) out.push(item); };
  const sorted = [...items].sort((a, b) => Number(b.first) - Number(a.first) || Number(b.said) - Number(a.said) || (a.said ? a.at - b.at : 0) || a.score - b.score || a.name.localeCompare(b.name));
  for (const item of sorted) if (item.first) take(item);
  const game = (place?: Place) => sorted.find((item) => item.kind === "game" && !out.includes(item) && (!place || item.place === place));
  for (const place of PLACES) if (open.has(place)) take(game(place));
  if (showOpen) take(sorted.find((item) => item.kind === "show" && !out.includes(item)));
  for (const pick of [() => game("modern"), () => game("retro"), () => sorted.find((item) => item.kind === "film" && !out.includes(item)),
    () => sorted.find((item) => item.kind === "show" && !out.includes(item))]) take(pick());
  for (const item of sorted) take(item);
  return out.map(plainNext);
}

/** What takes the place a finished or dropped title leaves: the first of Up next of that kind and place. */
export function nextFor(kind: Kind, place: Place | undefined, next: readonly Next[]): Next | null {
  return next.find((item) => item.kind === kind && (kind !== "game" || !place || item.place === place)) ?? null;
}

// ——— Moving a title ———

/** A title moved by his press: the one that held its place goes back to waiting. Returns the new entries and who made room. */
export function moveTitle(backlog: Backlog, title: { key: string; kind: Kind; name: string; place?: Place; poster?: string; background?: string }, status: Status,
  now: number): { entries: Record<string, Entry>; finishes: Finish[]; madeRoom: string | null } {
  const entries = { ...backlog.entries };
  const before = entries[title.key];
  entries[title.key] = { ...before, ...title, place: title.place ?? before?.place, status, at: now, next: undefined };
  let madeRoom: string | null = null;
  if (status === "playing" && title.kind === "game") {
    for (const entry of Object.values(entries)) {
      if (entry.key === title.key || entry.kind !== "game" || entry.status !== "playing" || entry.place !== entries[title.key].place) continue;
      entries[entry.key] = { ...entry, status: "waiting", at: now };
      madeRoom = entry.name;
    }
  }
  if (status === "playing" && title.kind === "show") {
    const shows = Object.values(entries).filter((entry) => entry.kind === "show" && entry.status === "playing").sort((a, b) => b.at - a.at);
    for (const entry of shows.slice(SHOW_PLACES)) { entries[entry.key] = { ...entry, status: "waiting", at: now }; madeRoom = entry.name; }
  }
  // Not finished after all: the mark it gave this year goes with it. Dropping or waiting keeps what he finished before.
  const finishes = status === "playing" && before?.status === "finished"
    ? backlog.finishes.filter((finish, at, all) => !(finish.key === title.key && at === all.findLastIndex((item) => item.key === title.key)))
    : backlog.finishes;
  return { entries, finishes, madeRoom };
}

/** A finish added once: the same title (and season) finished again within a day is the same finish, with what's new in it. */
export function addFinish(finishes: readonly Finish[], finish: Finish): Finish[] {
  const at = finishes.findIndex((item) => item.key === finish.key && (item.season ?? 0) === (finish.season ?? 0) && Math.abs(item.at - finish.at) < DAY);
  if (at < 0) return [...finishes, finish];
  return finishes.map((item, index) => index === at ? { ...item, ...finish, at: item.at, how: item.how } : item);
}

// ——— The goal ———

export const yearOf = (ms: number) => new Date(ms).getFullYear();

/** Everything finished: what the backlog holds, the games he marked complete before it existed, and the films and last
 *  episodes Core saw end. Nothing counts twice. */
export function allFinishes(finishes: readonly Finish[], completed: readonly { id: string; name: string; at: number }[],
  watched: readonly { id: string; type: string; name: string; at: number }[]): Finish[] {
  const out = [...finishes];
  const has = (key: string, at: number) => out.some((item) => item.key === key && (key.startsWith("game:") ? true : Math.abs(item.at - at) < 2 * DAY));
  for (const game of completed) if (!has(gameKey(game.id), game.at)) out.push({ key: gameKey(game.id), kind: "game", name: game.name, at: game.at, how: "said" });
  for (const title of watched) {
    const key = titleKey(title.type, title.id);
    if (!has(key, title.at)) out.push({ key, kind: title.type === "movie" ? "film" : "show", name: title.name, at: title.at, how: "saw" });
  }
  return out.sort((a, b) => a.at - b.at);
}

const counted = (finish: Finish, counts: Counts) => finish.kind === "game" ? counts.games : finish.kind === "show" ? counts.shows : counts.films;
export const doneIn = (finishes: readonly Finish[], counts: Counts, year: number) => finishes.filter((finish) => yearOf(finish.at) === year && counted(finish, counts)).length;

/** How he's doing against the calendar: finished, less what this day of the year asks for. */
export function pace(done: number, goal: number, now: number): number {
  const at = new Date(now);
  const start = new Date(at.getFullYear(), 0, 1).getTime();
  const length = new Date(at.getFullYear() + 1, 0, 1).getTime() - start;
  return done - Math.round(goal * (now - start) / length);
}

const NUMBERS = ["none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
/** "one", "ten", "11". */
export const numberWord = (n: number) => NUMBERS[n] ?? String(n);

/** The words after the number: green when he's on time or ahead; never a scolding. */
export function paceWords(done: number, goal: number, now: number): { text: string; n: number; good: boolean } {
  if (done >= goal) return { text: "finished, goal reached", n: 0, good: true };
  const ahead = pace(done, goal, now);
  if (ahead > 0) return { text: "finished, {n} ahead", n: ahead, good: true };
  if (ahead === 0) return { text: "finished, right on time", n: 0, good: true };
  return { text: "finished, {n} to catch up", n: -ahead, good: false };
}

/** The bar: one mark for each, red for finished, lighter for the next. Past 40 a mark stands for more than one. */
export function marks(done: number, goal: number): ("done" | "next" | "open")[] {
  return Array.from({ length: Math.min(goal, 40) }, (_, at) => {
    const share = goal <= 40 ? at : Math.floor(at * goal / 40);
    return share < done ? "done" : share === done ? "next" : "open";
  });
}

// ——— Finishing by itself, and what Core may ask ———

/** Whether Core may ask "did you finish it?": its story achievements are all done, or every achievement is his. Asked once. */
export function mayAskFinished(backlog: Pick<Backlog, "asked" | "entries">, game: SeenGame): "story" | "all" | null {
  const key = gameKey(game.id);
  if (game.online || backlog.asked.includes(`finished:${key}`) || ["finished", "dropped"].includes(backlog.entries[key]?.status ?? "")) return null;
  if (game.story && game.story.total >= 3 && (game.story.ended || game.story.done >= game.story.total)) return "story";
  return game.all ? "all" : null;
}

export type Lite = { id: string; season?: number; episode?: number; number?: number; released?: string };
/** Whether this episode, just seen to its end, closes its season: the last one of it, all of them out. Null: Core can't tell. */
export function seasonClosed(videos: readonly Lite[] | undefined, videoId: string, now: number): number | null {
  const video = videos?.find((item) => item.id === videoId);
  if (!video || !(Number(video.season) > 0)) return null;
  const number = (item: Lite) => item.episode ?? item.number ?? 0;
  const season = videos!.filter((item) => item.season === video.season);
  const out = (item: Lite) => { const at = Date.parse(item.released ?? ""); return !Number.isFinite(at) || at <= now; };
  return season.every(out) && season.every((item) => number(item) <= number(video)) ? Number(video.season) : null;
}

/** Where he is in a show from the last episode Core saw: which of how many, and how many are left. An episode seen to its end
 *  puts him on the next one. */
export function showPlace(videos: readonly Lite[] | undefined, videoId: string, ended: boolean, now: number): { on: number; of: number; left: number; next: string | null } | null {
  const number = (item: Lite) => item.episode ?? item.number ?? 0;
  const out = (videos ?? []).filter((item) => Number(item.season) > 0 && !(Date.parse(item.released ?? "") > now))
    .sort((a, b) => Number(a.season) - Number(b.season) || number(a) - number(b));
  const at = out.findIndex((item) => item.id === videoId);
  if (at < 0) return null;
  const seen = ended ? at + 1 : at;
  return { on: Math.min(out.length, seen + 1), of: out.length, left: out.length - seen, next: out[seen]?.id ?? null };
}

// ——— Small words ———

/** "9 h", "1.5 h", "40 min". */
export function hoursText(hours: number): string {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  return `${hours < 10 ? Math.round(hours * 10) / 10 : Math.round(hours)} h`;
}
/** "1 h 48" for a film. */
export function filmLength(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${String(minutes % 60).padStart(2, "0")}` : ""}`;
}
/** Under this a game counts as short. */
export const SHORT_HOURS = 12;
/** A game's progress, 0 to 1: its story achievements, else his hours against the story's length (never quite full from hours). */
export function gamePart(game: Pick<SeenGame, "minutes" | "main" | "story" | "online">): number | null {
  if (game.online) return null;
  if (game.story && game.story.total >= 3) return Math.min(1, game.story.done / game.story.total);
  return game.main ? Math.min(.95, game.minutes / 60 / game.main) : null;
}
