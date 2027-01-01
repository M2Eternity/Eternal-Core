// Core 4.1.0 (drawing 116): what's begun comes first, the third is new, short ones late, and nothing refused comes back.
import assert from "node:assert/strict";
import test from "node:test";
import { beginFirst, greeting, isLate, newPicks, quietOne, startedPicks, threePicks } from "./picksRules.ts";
import { emptyBacklog } from "./rules.ts";

const NOW = new Date(2027, 0, 9, 21, 41).getTime(), DAY = 86_400_000;
const show = (id, more = {}) => ({ id, name: id, last: NOW - DAY, of: 10, on: 5, left: 6, fresh: false, seconds: 1440, videoId: `${id}:1:5`, ...more });
const film = (id, part, more = {}) => ({ id, name: id, part, last: NOW - DAY, seconds: 6000, ...more });
const seen = (shows = [], films = []) => ({ shows, films });
const entry = (key, status) => ({ [key]: { key, kind: "show", name: key, status, at: NOW } });
const fresh = (id, genres, more = {}) => ({ id, type: "movie", name: id, genres, seconds: 6240, ...more });
const ended = [{ id: "orchard", type: "movie", name: "The Glass Orchard", at: NOW - 5 * DAY, genres: ["Drama", "Mystery"] }];
const yes = () => true;

test("two begun, nearest the end first, then one new with why", () => {
  const begun = startedPicks(emptyBacklog(), seen([show("signal", { left: 7 }), show("orbit", { on: 10, left: 1 })], [film("half", .5)]), NOW, false);
  assert.deepEqual(begun.map((pick) => pick.name), ["orbit", "half", "signal"]);
  assert.deepEqual(begun[0].why, { kind: "left", n: 1 });
  const news = newPicks([fresh("north", ["Drama", "Mystery"]), fresh("loud", ["Comedy"])], ended, emptyBacklog(), new Set(), NOW, false);
  const three = threePicks(begun, news, yes);
  assert.deepEqual(three.map((pick) => pick.name), ["orbit", "half", "north"]);
  assert.deepEqual(three[2].why, { kind: "because", name: "The Glass Orchard" });
});

test("nothing half done: three new, one always a surprise", () => {
  const news = newPicks([fresh("a", ["Drama", "Mystery"]), fresh("b", ["Drama", "Mystery"]), fresh("c", ["Mystery", "Drama"]), fresh("d", ["Comedy"])], ended, emptyBacklog(), new Set(), NOW, false);
  const three = threePicks([], news, yes);
  assert.deepEqual(three.map((pick) => [pick.name, !!pick.surprise]), [["a", false], ["b", false], ["d", true]]);
  assert.equal(three[2].why.kind, "surprise");
  assert.equal(newPicks([fresh("w", ["Comedy"], { row: "Because you watched Dark" })], [], emptyBacklog(), new Set(), NOW, false)[0].why.name, "Dark", "an add-on's own row says why");
});

test("dropped, refused, finished and already begun never come back", () => {
  const backlog = { ...emptyBacklog(), entries: entry("show:gone", "dropped"), notForMe: ["film:no"] };
  assert.deepEqual(startedPicks(backlog, seen([show("gone"), show("kept")]), NOW, false).map((pick) => pick.name), ["kept"]);
  const news = newPicks([fresh("no", ["Drama"]), fresh("orchard", ["Drama"]), fresh("begun", ["Drama"]), fresh("ok", ["Drama"])], ended, backlog, new Set(["film:begun"]), NOW, false);
  assert.deepEqual(news.map((pick) => pick.name), ["ok"]);
});

test("late at night only short ones", () => {
  assert.deepEqual([isLate(21), isLate(1), isLate(4), isLate(5)], [false, true, true, false]);
  const begun = startedPicks(emptyBacklog(), seen([show("short"), show("hour", { seconds: 3600 })], [film("nearly", .8), film("half", .5)]), NOW, true);
  assert.deepEqual(begun.map((pick) => pick.name), ["nearly", "short"]);
  assert.deepEqual(newPicks([fresh("long", ["Drama"]), fresh("brief", ["Drama"], { type: "series", seconds: 1500 }), fresh("unsaid", ["Drama"], { seconds: null })], ended, emptyBacklog(), new Set(), NOW, true).map((pick) => pick.name), ["brief"]);
  assert.equal(greeting(2, true, true).text, "It's late, sir. Short ones.");
});

test("only titles with a good source ready get in; one not looked at yet keeps its place", () => {
  const begun = startedPicks(emptyBacklog(), seen([show("a", { left: 1 }), show("b", { left: 2 }), show("c", { left: 3 })]), NOW, false);
  assert.deepEqual(threePicks(begun, [], (pick) => pick.name === "a" ? false : undefined).map((pick) => pick.name), ["b", "c"]);
});

test("a title quiet for five weeks is asked about once", () => {
  const quiet = seen([show("signal", { last: NOW - 36 * DAY }), show("older", { last: NOW - 90 * DAY }), show("ancient", { last: NOW - 500 * DAY })]);
  assert.deepEqual([quietOne(emptyBacklog(), quiet, NOW).name, quietOne(emptyBacklog(), quiet, NOW).weeks], ["signal", 5]);
  assert.equal(quietOne({ ...emptyBacklog(), asked: ["quiet:show:signal"] }, quiet, NOW).name, "older");
  assert.equal(startedPicks(emptyBacklog(), quiet, NOW, false).length, 0, "and it holds no place meanwhile");
  assert.equal(startedPicks({ ...emptyBacklog(), entries: entry("show:signal", "playing") }, quiet, NOW, false).length, 1, "unless he kept it");
});

test("on Play too: two begun first, then the rest", () => {
  const items = (...ids) => ids.map((id) => ({ id }));
  assert.deepEqual(beginFirst(items("a", "b", "c"), items("x", "b", "y", "z"), 5).map((item) => item.id), ["a", "b", "x", "y", "z"]);
  assert.equal(greeting(1, false, true).text, "You have one on the go, sir.");
  assert.equal(greeting(0, false, true).text, "Nothing half done, sir. Well played.");
  assert.match(greeting(0, false, true, 2).text, /no good source/);
});
