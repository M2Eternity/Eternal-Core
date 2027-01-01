// Core 4.1.0 (drawing 47, board M35Ask): asking Jarvis for a game in plain words. Pure, on this PC only: no model, no
// network, and nothing he asks is kept or logged. The sentence becomes pills (backlog, kind, length, state, players,
// installed, console); the games that fit come back with one line of why. Nothing fits: one rule is let go, and it says
// which. A length nobody knows stays in and says so. askRules.test.mjs holds the phrasings.
import { fold, numberWords } from "../voice/commands.ts";

export type GenreId = typeof GENRES[number]["id"];
export type Pill =
  | { kind: "backlog" }
  | { kind: "genre"; genre: GenreId; not?: boolean }
  | { kind: "length"; under?: number; over?: number }
  | { kind: "state"; state: "new" | "started" | "finished" }
  | { kind: "players"; count: number }
  | { kind: "installed" }
  | { kind: "retro" }
  | { kind: "console"; console: string };

/** The kinds he may name: how he says it, and how the stores write it. The longer ways of saying one come first. */
export const GENRES = [
  { id: "jrpg", label: "JRPG", say: /\b(jrpgs?|japanese rpgs?|japanese role playing( games?)?)\b/, is: /\bjrpg|japanese rpg/i },
  { id: "rpg", label: "RPG", say: /\b(a?rpgs?|role ?playing( games?)?)\b/, is: /\brpg|role.?play/i },
  { id: "racing", label: "Racing", say: /\b(racing|racers?|driving|car games?|karting|kart)\b/, is: /\brac(e|ing)|driving|kart/i },
  { id: "shooter", label: "Shooter", say: /\b(shooters?|fps|shooting( games?)?|first person shooters?)\b/, is: /shoot|\bfps\b/i },
  { id: "metroidvania", label: "Metroidvania", say: /\b(metroidvanias?)\b/, is: /metroidvania/i },
  { id: "platformer", label: "Platformer", say: /\b(platform(er|ers|ing)?|jump and run)\b/, is: /platform/i },
  { id: "puzzle", label: "Puzzle", say: /\b(puzzles?|puzzlers?|brain teasers?)\b/, is: /puzzle/i },
  { id: "horror", label: "Horror", say: /\b(horror|scary|spooky|creepy)\b/, is: /horror/i },
  { id: "strategy", label: "Strategy", say: /\b(strategy|tactics|tactical|rts|turn based|4x)\b/, is: /strateg|tactic|\brts\b|turn.based/i },
  { id: "fighting", label: "Fighting", say: /\b(fighting( games?)?|fighters?|beat em ups?)\b/, is: /fight|beat.?.?em/i },
  { id: "sports", label: "Sports", say: /\b(sports?|football|soccer|basketball|baseball|hockey|golf|tennis|skating|wrestling)\b/, is: /sport|football|soccer|basketball|golf|tennis|skat/i },
  { id: "simulation", label: "Simulation", say: /\b(simulations?|simulators?|sims?|farming|city builders?|management)\b/, is: /simulat|management|farming/i },
  { id: "roguelike", label: "Roguelike", say: /\b(rogue ?lik?tes?|rogue ?likes?|deck ?builders?)\b/, is: /rogue|deck.?build/i },
  { id: "survival", label: "Survival", say: /\b(survival)\b/, is: /surviv/i },
  { id: "stealth", label: "Stealth", say: /\b(stealth|sneaking|sneaky)\b/, is: /stealth/i },
  { id: "openworld", label: "Open world", say: /\b(open world|sandbox)\b/, is: /open.world|sandbox/i },
  { id: "music", label: "Music", say: /\b(rhythm( games?)?|music games?|guitar games?)\b/, is: /rhythm|\bmusic/i },
  { id: "party", label: "Party", say: /\b(party games?|minigames?|mini games?)\b/, is: /party/i },
  { id: "story", label: "Story", say: /\b(story( driven| rich| heavy)?|narrative|visual novels?)\b(?! (mode|length))/, is: /story|narrative|visual novel/i },
  { id: "adventure", label: "Adventure", say: /\b(adventures?)\b/, is: /adventure/i },
  { id: "action", label: "Action", say: /\b(action)\b/, is: /\baction/i },
  { id: "indie", label: "Indie", say: /\b(indies?)\b/, is: /\bindie/i },
  { id: "casual", label: "Relaxed", say: /\b(casual|relaxing|relaxed|cozy|cosy|chill|calm)\b/, is: /casual|relax|cozy/i },
] as const;
export const genreLabel = (id: GenreId) => GENRES.find((genre) => genre.id === id)?.label ?? id;

/** Consoles as he says them, and Core's ids for them. */
const CONSOLES: [RegExp, string, string][] = [
  [/\b(super nintendo|super nes|snes)\b/, "snes", "SNES"], [/\b(nintendo 64|n64)\b/, "n64", "Nintendo 64"], [/\b(gamecube|game cube)\b/, "gc", "GameCube"],
  [/\b(wii u)\b/, "wiiu", "Wii U"], [/\b(wii)\b/, "wii", "Wii"], [/\b(game ?boy advance|gba)\b/, "gba", "Game Boy Advance"], [/\b(game ?boy color|gbc)\b/, "gbc", "Game Boy Color"],
  [/\b(game ?boy)\b/, "gb", "Game Boy"], [/\b(3ds)\b/, "3ds", "3DS"], [/\b(nintendo ds|nds)\b/, "nds", "Nintendo DS"], [/\b(nes)\b/, "nes", "NES"],
  [/\b(playstation 2|ps2)\b/, "ps2", "PlayStation 2"], [/\b(playstation 3|ps3)\b/, "ps3", "PlayStation 3"], [/\b(psp)\b/, "psp", "PSP"], [/\b(ps vita|vita)\b/, "vita", "PS Vita"],
  [/\b(playstation 1|playstation one|ps1|ps one|psx)\b/, "ps1", "PlayStation"], [/\b(dreamcast)\b/, "dreamcast", "Dreamcast"], [/\b(saturn)\b/, "saturn", "Saturn"],
  [/\b(genesis|mega ?drive)\b/, "mega-drive", "Mega Drive"], [/\b(xbox 360)\b/, "xbox360", "Xbox 360"], [/\b(original xbox|og xbox)\b/, "xbox", "Xbox"], [/\b(arcade)\b/, "arcade", "Arcade"],
];
export const consoleLabel = (id: string) => CONSOLES.find(([, each]) => each === id)?.[2] ?? id.toUpperCase();

/** "under 15 hours" and its friends, in plain digits: [pattern, what it means]. */
const LENGTHS: [RegExp, (n: number, m: number) => { under?: number; over?: number }][] = [
  [/\bbetween (\d+) and (\d+) ?(?:hours?|hrs?|h)\b/, (n, m) => ({ over: Math.min(n, m), under: Math.max(n, m) })],
  [/\b(\d+) (?:to|or) (\d+) ?(?:hours?|hrs?|h)\b/, (n, m) => ({ over: Math.min(n, m), under: Math.max(n, m) })],
  [/\b(?:under|below|less than|fewer than|shorter than|no more than|not more than|no longer than|not longer than|at most|within|up to|max(?:imum)?(?: of)?|in) (\d+) ?(?:hours?|hrs?|h)\b/, (n) => ({ under: n })],
  [/\b(\d+) ?(?:hours?|hrs?|h) (?:or less|or under|or shorter|max(?:imum)?|tops|at most)\b/, (n) => ({ under: n })],
  [/\b(?:over|above|more than|longer than|at least) (\d+) ?(?:hours?|hrs?|h)\b/, (n) => ({ over: n })],
  [/\b(\d+) ?(?:hours?|hrs?|h) (?:or more|plus|at least|or longer)\b/, (n) => ({ over: n })],
  [/\b(?:about|around|roughly|maybe|say|like) (\d+) ?(?:hours?|hrs?|h)\b/, (n) => ({ over: Math.floor(n * .7), under: Math.ceil(n * 1.3) })],
  [/\b(\d+) ?(?:hour|hr|h)(?: long)? (?:game|one|something)\b/, (n) => ({ over: Math.floor(n * .7), under: Math.ceil(n * 1.3) })],
  [/\b(\d+) ?(?:hours?|hrs?|h)\b/, (n) => ({ under: n })],
];

const NEGATIVE = /\b(?:no|not|nothing|without|except|but not|anything but|isnt|not an?|no more) (?:too )?(?:an? |any |the )?$/;

/** The sentence as pills, in the order he'd read them: backlog, kind, length, then the rest. */
export function parseAsk(words: string): Pill[] {
  const text = ` ${numberWords(fold(words.replace(/(\d+)[.,](\d+)/g, (_all, whole: string) => String(Number(whole) + 1))).split(" ").filter(Boolean)).join(" ")} `;
  const pills: Pill[] = [];
  // His own backlog, as it's said
  if (/\bback ?log\b/.test(text) || /\b(waiting|up next|on my list|from my list|pile of shame)\b/.test(text)) pills.push({ kind: "backlog" });
  // Kinds: each word counts once ("JRPG" isn't "RPG" too)
  let left = text;
  for (const genre of GENRES) {
    const found = genre.say.exec(left);
    if (!found) continue;
    const not = NEGATIVE.test(left.slice(0, found.index));
    pills.push({ kind: "genre", genre: genre.id, ...(not ? { not: true } : {}) });
    left = `${left.slice(0, found.index)} · ${left.slice(found.index + found[0].length)}`;
  }
  const length = lengthOf(text);
  if (length) pills.push({ kind: "length", ...length });
  const state = stateOf(text);
  if (state) pills.push({ kind: "state", state });
  const players = playersOf(text);
  if (players) pills.push({ kind: "players", count: players });
  if (/\b(installed|ready to (?:play|go)|on this pc|already here|no download(?:ing|s)?|without (?:a |any )?download(?:ing)?|dont want to (?:download|install|wait))\b/.test(text) && !/\b(not|isnt|arent) installed\b/.test(text)) pills.push({ kind: "installed" });
  const console = CONSOLES.find(([say]) => say.test(text));
  if (console) pills.push({ kind: "console", console: console[1] });
  else if (/\b(retro|old ?school|classics?|emulat(?:or|ed)|from my childhood|old (?:game|one))\b/.test(text)) pills.push({ kind: "retro" });
  return pills;
}

function lengthOf(text: string): { under?: number; over?: number } | null {
  if (/\bhalf (?:an|a) (?:hour|hr)\b|\b\d+ ?(?:minutes?|mins?)\b/.test(text)) return { under: 2 };
  const plain = text.replace(/\b(?:an|a) hour\b/g, "1 hour").replace(/\ba (?:couple|few)(?: of)? hours\b/g, (all) => all.includes("couple") ? "under 3 hours" : "under 5 hours");
  for (const [pattern, mean] of LENGTHS) {
    const found = pattern.exec(plain);
    if (found) return mean(Number(found[1]), Number(found[2] ?? 0));
  }
  if (/\b(?:not|nothing|isnt|aint) (?:too |very |that |so )?long\b/.test(text)) return { under: 15 };
  if (/\b(?:one|1|this|an) (?:evening|night|sitting)\b|\btonight and done\b/.test(text) && /\b(?:finish|beat|done|in)\b/.test(text)) return { under: 5 };
  if (/\b(?:this|a|the|1) weekend\b/.test(text)) return { under: 12 };
  if (/\b(?:short|quick|brief|bite ?sized|small)(?:er|ish)?\b/.test(text)) return { under: 8 };
  if (/\b(?:long|huge|big|epic|massive|endless)(?:er|ish)?\b/.test(text)) return { over: 40 };
  return null;
}

function stateOf(text: string): "new" | "started" | "finished" | null {
  if (/\b(?:not|never|havent|have not|hasnt|didnt|un) ?(?:yet )?(?:been )?(?:even )?(?:started|start|played|play|opened|touched|tried|begun|finished starting)\b|\bunplayed\b|\bnew to me\b|\bsomething new\b|\bsomething fresh\b/.test(text)) return "new";
  if (/\b(?:again|replay|play again|already (?:finished|beat|completed)|finished before|beaten)\b/.test(text)) return "finished";
  if (/\b(?:(?:half|nearly|almost|close to) (?:finished|done|the end|through)|started|halfway|in the middle of|finish off|to finish|finish something|finish one|continue|pick back up|left off)\b/.test(text)) return "started";
  return null;
}

function playersOf(text: string): number | null {
  const count = /\b(\d) ?(?:players?|people|of us|person)\b/.exec(text);
  if (count) return Math.min(8, Math.max(1, Number(count[1])));
  if (/\b(?:solo|single ?player|alone|by myself|on my own|just me)\b/.test(text)) return 1;
  if (/\b(?:co ?op|couch|split ?screen|together|multi ?player|with (?:a |my |some )?(?:friends?|wife|husband|girlfriend|boyfriend|partner|brother|sister|kids?|son|daughter|mate|buddy|roommate|cousin|family)|for both of us|versus)\b/.test(text)) return 2;
  return null;
}

/** Whether words said anywhere in Core are an ask for a game (not a song, a film, or something for the house). */
export function isGameAsk(words: string, onPlay = false): boolean {
  const text = ` ${fold(words)} `;
  if (/\b(song|songs|music|playlist|album|movie|film|episode|series|tv|channel|light|lights|volume|weather|timer|alarm|remind)\b/.test(text) && !/\bmusic games?\b/.test(text)) return false;
  const pills = parseAsk(words);
  if (onPlay && pills.length) return true;
  if (/\bwhat (?:should|can|could|do) (?:i|we) play\b|\bsomething to play\b|\bwhat to play\b|\bpick (?:me )?(?:a|something)(?: game)?(?: to play)?\b/.test(text)) return true;
  const asks = /\b(?:find|give|show|suggest|recommend|pick|want|need|fancy|looking for|feel like|in the mood for|something|anything|any|got|have)\b/.test(text);
  return asks && pills.length > 0 && (/\b(?:games?|play|backlog)\b/.test(text) || pills.some((pill) => pill.kind === "genre" && pill.genre !== "action" && pill.genre !== "music" && pill.genre !== "casual" && pill.genre !== "story") && /\bsomething|hours?\b/.test(text));
}

// ——— The pills by hand ———

export const samePill = (a: Pill, b: Pill) => a.kind === b.kind && (a.kind !== "genre" || a.genre === (b as typeof a).genre);
export const pillId = (pill: Pill) => pill.kind === "genre" ? `genre:${pill.genre}` : pill.kind;
export const without = (pills: readonly Pill[], pill: Pill) => pills.filter((item) => !samePill(item, pill));
export const toggled = (pills: readonly Pill[], pill: Pill) => pills.some((item) => samePill(item, pill)) ? without(pills, pill) : [...pills, pill];

const STEPS = [30, 20, 15, 12, 10, 8, 6, 5, 4, 3, 2];
/** "Shorter": the next step under what's asked now, or under ten hours with no length yet. Null: it can't go lower. */
export function shorter(pills: readonly Pill[]): Pill[] | null {
  const now = pills.find((pill) => pill.kind === "length");
  const limit = now?.kind === "length" ? now.under : undefined;
  const next = limit === undefined ? 10 : STEPS.find((step) => step < limit);
  if (!next) return null;
  const pill: Pill = { kind: "length", under: next };
  return now ? pills.map((item) => item.kind === "length" ? pill : item) : [...pills, pill];
}

/** What a pill says: a template and its number or name, for `t`. */
export function pillWords(pill: Pill): { text: string; values?: Record<string, string | number> } {
  switch (pill.kind) {
    case "backlog": return { text: "Backlog" };
    case "genre": return pill.not ? { text: "No {kind}", values: { kind: genreLabel(pill.genre).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()) } } : { text: genreLabel(pill.genre) };
    case "length": return pill.under && pill.over ? { text: "{from} to {to} hours", values: { from: pill.over, to: pill.under } }
      : pill.under ? pill.under === 1 ? { text: "Under an hour" } : { text: "Under {n} hours", values: { n: pill.under } } : { text: "Over {n} hours", values: { n: pill.over ?? 0 } };
    case "state": return { text: pill.state === "new" ? "Not started" : pill.state === "started" ? "Started" : "Finished before" };
    case "players": return pill.count === 1 ? { text: "Single player" } : pill.count === 2 ? { text: "Two players" } : { text: "{n} players", values: { n: pill.count } };
    case "installed": return { text: "Installed only" };
    case "retro": return { text: "Retro" };
    case "console": return { text: consoleLabel(pill.console) };
  }
}

// ——— The games ———

export type AskGame = { id: string; name: string; genres: readonly string[]; features: readonly string[]; /** The story, in hours; null: nobody knows. */ hours: number | null;
  minutes: number; installed: boolean; console: string | null; backlog: "first" | "waiting" | "playing" | null; finished: boolean; dropped?: boolean;
  /** The year it joined his library. */ since: number | null; club?: boolean };
export type Why =
  | { kind: "next" } | { kind: "waiting" } | { kind: "club" } | { kind: "liked"; name: string } | { kind: "in"; hours: number } | { kind: "never"; year: number } | { kind: "installed" } | { kind: "new" }
  | { kind: "unknown" } | { kind: "over"; hours: number } | { kind: "short"; hours: number } | { kind: "some"; has: string; part?: string } | { kind: "only"; has: string } | { kind: "finished" };
export type AskAnswer = { games: { game: AskGame; why: Why }[]; /** The rule let go because nothing fitted, if one was. */ dropped: Pill | null;
  /** Nothing of his fits even then. */ none: boolean; /** Games left out only because their kind or players aren't known yet. */ unknown: number };

const hasGenre = (game: AskGame, id: GenreId) => { const genre = GENRES.find((item) => item.id === id)!; return game.genres.some((name) => genre.is.test(name)) || (id !== "story" && game.features.some((name) => genre.is.test(name))); };
const MANY = /co.?op|multi.?player|split|shared|versus|pvp|local|party/i;
const ALONE = /single.?player|solo/i;

/** yes, no, or null when Core can't tell. */
function passes(game: AskGame, pill: Pill): boolean | null {
  switch (pill.kind) {
    case "backlog": return game.backlog !== null;
    case "genre": return !game.genres.length ? pill.not ? true : null : hasGenre(game, pill.genre) !== !!pill.not;
    case "length": return game.hours === null ? true : (!pill.under || game.hours <= pill.under) && (!pill.over || game.hours >= pill.over);
    case "state": return pill.state === "new" ? game.minutes < 20 && !game.finished : pill.state === "started" ? game.minutes >= 20 && !game.finished : game.finished;
    case "players": return !game.features.length ? null : pill.count === 1 ? game.features.some((name) => ALONE.test(name)) : game.features.some((name) => MANY.test(name));
    case "installed": return game.installed;
    case "retro": return game.console !== null;
    case "console": return game.console === pill.console;
  }
}

const ROW = 5;
/** The order a rule is let go in when nothing fits: the softest first. */
const SOFT: Pill["kind"][] = ["length", "installed", "state", "players", "backlog", "genre", "retro", "console"];

export function answerAsk(all: readonly AskGame[], pills: readonly Pill[], liked: readonly { name: string; genres: readonly string[] }[] = [], row = ROW): AskAnswer {
  const wantsFinished = pills.some((pill) => pill.kind === "state" && pill.state === "finished");
  const pool = all.filter((game) => !game.dropped && (wantsFinished || !game.finished));
  const fitting = (rules: readonly Pill[]) => pool.filter((game) => rules.every((pill) => passes(game, pill) === true));
  const unknown = pool.filter((game) => { const answers = pills.map((pill) => passes(game, pill)); return answers.includes(null) && !answers.includes(false); }).length;
  const found = fitting(pills);
  if (found.length) {
    const games = rank(found, pills, liked).slice(0, row).map((game) => ({ game, why: whyOf(game, pills, liked) }));
    return { games, dropped: null, none: false, unknown };
  }
  if (!pills.length) return { games: [], dropped: null, none: true, unknown };
  // Two kinds at once that no game has both of: any one of them will do from here on.
  const kinds = pills.filter((pill): pill is Extract<Pill, { kind: "genre" }> => pill.kind === "genre" && !pill.not);
  const anyKind = (rules: readonly Pill[]) => pool.filter((game) => rules.filter((pill) => !kinds.includes(pill as never)).every((pill) => passes(game, pill) === true)
    && (!kinds.length || !rules.some((pill) => kinds.includes(pill as never)) || kinds.some((pill) => passes(game, pill) === true)));
  const drops = [...pills].sort((a, b) => SOFT.indexOf(a.kind) - SOFT.indexOf(b.kind));
  for (const loose of [fitting, anyKind]) for (const drop of drops) {
    const rest = pills.filter((pill) => pill !== drop);
    if (!rest.length) continue;
    const close = loose(rest);
    if (!close.length) continue;
    const games = [...close].sort((a, b) => distance(a, drop, kinds) - distance(b, drop, kinds) || score(b, rest, liked) - score(a, rest, liked)).slice(0, Math.min(row, 3))
      .map((game) => ({ game, why: closeWhy(game, drop, kinds) ?? whyOf(game, rest, liked) }));
    return { games, dropped: drop, none: false, unknown };
  }
  return { games: [], dropped: null, none: true, unknown };
}

/** How far a game is from the rule that was let go. */
function distance(game: AskGame, drop: Pill, kinds: readonly { genre: GenreId }[]): number {
  const missing = kinds.filter((pill) => !hasGenre(game, pill.genre)).length * 4;
  if (drop.kind !== "length" || game.hours === null) return missing + (drop.kind === "length" ? 50 : 0);
  return missing + (drop.under && game.hours > drop.under ? game.hours - drop.under : drop.over && game.hours < drop.over ? drop.over - game.hours : 0);
}

function closeWhy(game: AskGame, drop: Pill, kinds: readonly { genre: GenreId }[]): Why | null {
  const has = kinds.filter((pill) => hasGenre(game, pill.genre));
  if (kinds.length > 1 && has.length < kinds.length) return { kind: "only", has: genreLabel(has[0].genre) };
  if (drop.kind !== "length" || game.hours === null) return null;
  if (drop.under && game.hours > drop.under) return { kind: "over", hours: Math.max(1, Math.round(game.hours - drop.under)) };
  return drop.over && game.hours < drop.over ? { kind: "short", hours: Math.max(1, Math.round(drop.over - game.hours)) } : null;
}

const likedBy = (game: AskGame, liked: readonly { name: string; genres: readonly string[] }[]) => {
  const mine = GENRES.filter((genre) => genre.id !== "action" && genre.id !== "indie" && genre.id !== "adventure" && hasGenre(game, genre.id));
  return mine.length ? liked.find((other) => other.name !== game.name && mine.some((genre) => other.genres.some((name) => genre.is.test(name)))) : undefined;
};

function score(game: AskGame, pills: readonly Pill[], liked: readonly { name: string; genres: readonly string[] }[]): number {
  const started = game.minutes >= 20 ? 12 + Math.min(10, game.hours ? game.minutes / 60 / game.hours * 10 : 0) : 0;
  return (game.backlog === "first" ? 60 : game.backlog === "playing" ? 30 : game.backlog === "waiting" ? 40 : 0) + (game.club ? 15 : 0) + (likedBy(game, liked) ? 14 : 0)
    + (pills.some((pill) => pill.kind === "state" && pill.state === "new") ? 0 : started) + (game.installed ? 6 : 0) + (game.hours !== null ? 10 : 0) - (game.hours ?? 30) / 20;
}
const rank = (games: readonly AskGame[], pills: readonly Pill[], liked: readonly { name: string; genres: readonly string[] }[]) =>
  [...games].sort((a, b) => score(b, pills, liked) - score(a, pills, liked) || a.name.localeCompare(b.name));

function whyOf(game: AskGame, pills: readonly Pill[], liked: readonly { name: string; genres: readonly string[] }[]): Why {
  if (game.hours === null && pills.some((pill) => pill.kind === "length")) return { kind: "unknown" };
  if (game.backlog === "first") return { kind: "next" };
  if (game.club) return { kind: "club" };
  const like = likedBy(game, liked);
  if (like) return { kind: "liked", name: like.name };
  if (game.finished) return { kind: "finished" };
  if (game.minutes >= 20) return { kind: "in", hours: game.minutes / 60 };
  if (game.backlog === "waiting") return { kind: "waiting" };
  if (game.installed) return { kind: "installed" };
  return game.since ? { kind: "never", year: game.since } : { kind: "new" };
}
