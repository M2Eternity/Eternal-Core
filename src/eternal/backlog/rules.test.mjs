// Core 4.1.0 (drawing 115): the backlog's places, its goal and what may count as finished.
import assert from "node:assert/strict";
import test from "node:test";
import { addFinish, allFinishes, board, doneIn, emptyBacklog, filmLength, gameKey, marks, mayAskFinished, moveTitle, nextFor, pace, paceWords, readBacklog, seasonClosed, showPlace } from "./rules.ts";

const NOW = new Date(2027, 0, 9, 21, 41).getTime(), DAY = 86_400_000;
const game = (id, more = {}) => ({ id, name: id, minutes: 600, last: NOW - DAY, retro: false, online: false, main: 30, installed: true, ...more });
const show = (id, more = {}) => ({ id, name: id, last: NOW - DAY, of: 10, on: 3, left: 8, fresh: false, ...more });
const seen = (more = {}) => ({ games: [], shows: [], films: [], watchlist: [], clubId: null, ...more });
const said = (key, status, more = {}) => ({ [key]: { key, kind: key.split(":")[0], name: key, status, at: NOW, ...more } });

test("places fill from what Core sees: modern, the club's retro pick, online, and three shows", () => {
  const at = board(emptyBacklog(), seen({ games: [game("ember"), game("older", { last: NOW - 3 * DAY }), game("okami", { retro: true, minutes: 0, last: 0 }), game("mario", { retro: true }), game("neon", { online: true })],
    shows: [show("a"), show("b"), show("c"), show("d", { last: NOW - 9 * DAY })], clubId: "okami" }), NOW);
  assert.deepEqual([at.games.modern.name, at.games.retro.name, at.games.retro.club, at.games.online.name], ["ember", "okami", true, "neon"]);
  assert.deepEqual(at.shows.map((slot) => slot?.name), ["a", "b", "c"]);
  assert.equal(at.waiting, 3, "the older game, the other retro one and the fourth show wait");
});

test("his word wins: a dropped game never comes back, a waiting one never takes a place by itself", () => {
  const entries = { ...said(gameKey("ember"), "dropped"), ...said(gameKey("older"), "waiting") };
  const at = board({ entries }, seen({ games: [game("ember"), game("older"), game("third", { last: NOW - 5 * DAY })] }), NOW);
  assert.equal(at.games.modern.name, "third");
  assert.deepEqual(at.next.map((item) => item.name), ["older"]);
  assert.equal(board({ entries: said(gameKey("okami"), "finished") }, seen({ games: [game("okami", { retro: true })], clubId: "okami" }), NOW).games.retro, null, "the club's pick he finished leaves the place");
});

test("a game untouched for five weeks holds no place, and nothing of a big library waits unasked", () => {
  const at = board(emptyBacklog(), seen({ games: [game("old", { last: NOW - 40 * DAY }), ...Array.from({ length: 500 }, (_, i) => game(`never${i}`, { minutes: 0, last: 0 }))] }), NOW);
  assert.equal(at.games.modern, null);
  assert.equal(at.waiting, 1);
});

test("Up next: what he put first, an open place, then one of each", () => {
  const at = board({ entries: { ...said(gameKey("long"), "waiting", { next: true }) } }, seen({
    games: [game("ember"), game("long", { main: 90, minutes: 0, last: 0 }), game("short", { main: 11, last: NOW - 50 * DAY }), game("metroid", { retro: true, main: 8, minutes: 60, last: NOW - 90 * DAY })],
    films: [{ id: "f", name: "film", part: 0, last: 0, seconds: 6480 }], watchlist: [show("w", { on: null, left: 6 })] }), NOW);
  assert.deepEqual(at.next.map((item) => item.name), ["long", "metroid", "w", "short"]);
  assert.equal(nextFor("game", "retro", at.next).name, "metroid");
});

test("moving: a game into a full place sends the other to waiting; a finish taken back loses its mark", () => {
  let backlog = { ...emptyBacklog(), entries: said(gameKey("a"), "playing", { place: "modern" }) };
  const moved = moveTitle(backlog, { key: gameKey("b"), kind: "game", name: "b", place: "modern" }, "playing", NOW);
  assert.equal(moved.entries[gameKey("a")].status, "waiting");
  assert.equal(moved.madeRoom, gameKey("a"));
  backlog = { ...emptyBacklog(), entries: said(gameKey("a"), "finished"), finishes: [{ key: gameKey("a"), kind: "game", name: "a", at: NOW, how: "said" }] };
  assert.equal(moveTitle(backlog, { key: gameKey("a"), kind: "game", name: "a" }, "playing", NOW).finishes.length, 0);
  assert.equal(moveTitle(backlog, { key: gameKey("a"), kind: "game", name: "a" }, "dropped", NOW).finishes.length, 1);
});

test("the goal counts what he chose, each once, this year only", () => {
  const finishes = allFinishes([{ key: gameKey("a"), kind: "game", name: "a", at: NOW, how: "said" }],
    [{ id: "a", name: "a", at: NOW - 3 * DAY }, { id: "b", name: "b", at: NOW - 400 * DAY }], [{ id: "tt1", type: "movie", name: "film", at: NOW }, { id: "tt2", type: "series", name: "show", at: NOW }]);
  assert.equal(finishes.length, 4);
  assert.equal(doneIn(finishes, { games: true, shows: true, films: true }, 2027), 3);
  assert.equal(doneIn(finishes, { games: true, shows: false, films: false }, 2027), 1);
  assert.equal(doneIn(finishes, { games: true, shows: true, films: true }, 2025), 1);
  const twice = addFinish(addFinish([], { key: "show:1", kind: "show", name: "x", season: 1, at: NOW, how: "saw" }), { key: "show:1", kind: "show", name: "x", season: 1, at: NOW + 60_000, how: "said", stars: 4 });
  assert.equal(twice.length, 1);
  assert.deepEqual([twice[0].how, twice[0].stars], ["saw", 4]);
  assert.equal(addFinish(twice, { key: "show:1", kind: "show", name: "x", season: 2, at: NOW, how: "saw" }).length, 2, "a show counts by season");
});

test("the words against the calendar: ahead, on time, and never a scolding", () => {
  assert.equal(pace(3, 24, NOW), 2);
  assert.deepEqual(paceWords(3, 24, NOW), { text: "finished, {n} ahead", n: 2, good: true });
  assert.equal(paceWords(12, 24, new Date(2027, 6, 2, 12).getTime()).text, "finished, right on time");
  assert.deepEqual(paceWords(2, 24, new Date(2027, 6, 2, 12).getTime()), { text: "finished, {n} to catch up", n: 10, good: false });
  assert.equal(paceWords(24, 24, NOW).text, "finished, goal reached");
  assert.deepEqual(marks(3, 6), ["done", "done", "done", "next", "open", "open"]);
  assert.equal(marks(10, 80).filter((mark) => mark === "done").length, 5);
});

test("Core never finishes a game by itself: it asks, once, and only with evidence", () => {
  const backlog = emptyBacklog();
  assert.equal(mayAskFinished(backlog, game("a", { minutes: 9000 })), null, "hours alone prove nothing");
  assert.equal(mayAskFinished(backlog, game("a", { story: { done: 12, total: 12 } })), "story");
  assert.equal(mayAskFinished(backlog, game("a", { all: true })), "all");
  assert.equal(mayAskFinished({ ...backlog, asked: ["finished:game:a"] }, game("a", { all: true })), null);
  assert.equal(mayAskFinished(backlog, game("a", { online: true, all: true })), null, "the online place has no finish line");
});

const episodes = [1, 2].flatMap((season) => [1, 2, 3].map((episode) => ({ id: `tt:${season}:${episode}`, season, episode, released: season === 2 && episode === 3 ? "2027-06-01" : "2026-01-01" })));
test("a season ends with its last episode, once all of it is out", () => {
  assert.equal(seasonClosed(episodes, "tt:1:3", NOW), 1);
  assert.equal(seasonClosed(episodes, "tt:1:2", NOW), null);
  assert.equal(seasonClosed(episodes, "tt:2:2", NOW), null, "its last episode isn't out yet");
  assert.equal(seasonClosed(undefined, "tt:1:3", NOW), null);
  assert.deepEqual(showPlace(episodes, "tt:1:3", false, NOW), { on: 3, of: 5, left: 3, next: "tt:1:3" });
  assert.deepEqual(showPlace(episodes, "tt:1:3", true, NOW), { on: 4, of: 5, left: 2, next: "tt:2:1" });
  assert.deepEqual(showPlace(episodes, "tt:2:2", true, NOW), { on: 5, of: 5, left: 0, next: null });
});

test("a saved file with something broken in it keeps the rest; something else entirely is refused", () => {
  const good = { ...emptyBacklog(), entries: { ...said(gameKey("a"), "playing"), bad: { name: 3 } }, goals: { 2027: 24, x: 4, 2028: null }, notes: [{ id: "1", gameId: "a", day: "2027-01-09", at: 1, text: "hi" }, null] };
  const read = readBacklog(JSON.parse(JSON.stringify(good)));
  assert.deepEqual(Object.keys(read.entries), [gameKey("a")]);
  assert.deepEqual(read.goals, { 2027: 24, 2028: null });
  assert.equal(read.notes.length, 1);
  assert.equal(readBacklog([]), null);
  assert.equal(readBacklog("no"), null);
  assert.equal(filmLength(6480), "1 h 48");
});
