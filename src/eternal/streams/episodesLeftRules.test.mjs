// Core 3.4.0 (drawing 29, tour 29). Run with: node --test src/eternal/streams/episodesLeftRules.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { countable, due, episodeCounts, freshFirst, leftWords, RECHECK_MS } from "./episodesLeftRules.ts";

const now = Date.parse("2027-01-09T12:00:00Z");
const ep = (s, e, released) => ({ id: `tt1:${s}:${e}`, season: s, episode: e, released });
const show = [
  ep(0, 1, "2026-01-01"),                 // a special: never counts
  ep(1, 1, "2026-01-01"), ep(1, 2, "2026-01-08"), ep(1, 3, "2026-01-15"),
  ep(2, 1, "2027-01-02"), ep(2, 2, "2027-01-07"),
  ep(2, 3, "2027-02-01"),                 // not out yet
  { id: "tt1:2:9", season: 2, episode: 9 }, // no date
];

test("only episodes that are out count, specials and undated ones don't", () => {
  assert.deepEqual(countable(show, now).map((v) => v.id), ["tt1:1:1", "tt1:1:2", "tt1:1:3", "tt1:2:1", "tt1:2:2"]);
});

test("left after the one he's on, and the new ones since he last watched", () => {
  assert.deepEqual(episodeCounts(show, "tt1:1:2", Date.parse("2026-12-30"), now), { left: 3, fresh: 2 });
  assert.deepEqual(episodeCounts(show, "tt1:2:2", 0, now), { left: 0, fresh: 0 });
});

test("it says nothing rather than guess", () => {
  assert.equal(episodeCounts(show, "tt1:7:1", 0, now), null);
  assert.equal(episodeCounts(undefined, "tt1:1:1", 0, now), null);
  assert.equal(episodeCounts(show, undefined, 0, now), null);
});

test("the corner's words as drawn", () => {
  assert.deepEqual(leftWords({ left: 5, fresh: 0 }), { text: "5 left", last: false });
  assert.deepEqual(leftWords({ left: 0, fresh: 0 }), { text: "Last one", last: true });
  assert.deepEqual(leftWords({ left: 9, fresh: 2 }), { text: "9 left, 2 new", last: false });
  assert.equal(leftWords(null), null);
});

test("shows with new episodes move to the front, the rest keep their order", () => {
  assert.deepEqual(freshFirst(["a", "b", "c", "d"], (x) => x === "c"), ["c", "a", "b", "d"]);
});

test("one look a day", () => {
  assert.equal(due(undefined, now), true);
  assert.equal(due(now - RECHECK_MS + 1000, now), false);
  assert.equal(due(now - RECHECK_MS, now), true);
});

test("the hero's lines over Continue watching, as drawn", async () => {
  const { heroLines } = await import("./episodesLeftRules.ts");
  const show = { videoId: "tt1:2:3", position: 600, duration: 2000, type: "series" };
  const lines = heroLines(show, { left: 5, fresh: 0 });
  assert.deepEqual(lines.over, { text: "Season {season}, episode {episode} · {min} min left", vars: { season: 2, episode: 3, min: 23 } });
  assert.deepEqual(lines.under, { text: "{left} more episodes are out after this one.", vars: { left: 5 } });
  assert.equal(heroLines(show, { left: 0, fresh: 0 }).under.text, "You're on the newest episode.");
  assert.equal(heroLines(show, { left: 9, fresh: 2 }).under.vars.fresh, 2);
  assert.equal(heroLines(show, null).under, null);
  const film = heroLines({ videoId: "tt9", position: 0, duration: 2880, type: "movie" }, null);
  assert.deepEqual(film, { over: { text: "{min} min left", vars: { min: 48 } }, under: null });
  assert.equal(heroLines({ videoId: "tt9", position: 0, duration: 0, type: "movie" }, null).over, null);
});
