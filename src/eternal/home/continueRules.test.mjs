// Run with: node --experimental-strip-types --test src/eternal/home/continueRules.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { continueList, leftText, progressOf, shelfLabel } from "./continueRules.ts";

const meta = (id, type = "series") => ({ id, type, name: id.toUpperCase() });

test("Continue watching: newest first, one per title, finished ones left out", () => {
  const history = [
    { meta: meta("a"), videoId: "a:1:2", videoTitle: "S1 E2", position: 600, duration: 2400, updated: 100 },
    { meta: meta("b", "movie"), videoId: "b", videoTitle: "B", position: 5900, duration: 6000, updated: 300 },
    { meta: meta("a"), videoId: "a:1:1", videoTitle: "S1 E1", position: 10, duration: 2400, updated: 50 },
  ];
  const account = [
    { id: "c", type: "movie", name: "C", videoId: "c", position: 1200, duration: 6000, lastWatched: new Date(200).toISOString() },
    { id: "d", type: "movie", name: "D", videoId: "d", position: 5998, duration: 6000, lastWatched: new Date(400).toISOString() },
    { id: "e", type: "movie", name: "E" },
  ];
  const list = continueList(history, account);
  assert.deepEqual(list.map((entry) => entry.meta.id), ["c", "a"]);
  assert.equal(list[1].videoId, "a:1:2");
  assert.equal(continueList(history, account, 1).length, 1);
  assert.deepEqual(continueList([], []), []);
});

test("time left and progress", () => {
  assert.deepEqual(leftText({ position: 600, duration: 2400 }), { h: 0, m: 30 });
  assert.deepEqual(leftText({ position: 0, duration: 3900 }), { h: 1, m: 5 });
  assert.equal(progressOf({ position: 600, duration: 2400 }), 0.25);
  assert.equal(progressOf({ position: 5, duration: 0 }), 0);
});

test("Home's first row is labelled like the Quick Resume widget", () => {
  assert.equal(shelfLabel(true), "Quick Resume");
  assert.equal(shelfLabel(false), "Recently played");
});
