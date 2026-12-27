// Core 3.4.0 (the dated log). Run with: node --test src/eternal/datedLog/rules.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { dayOf, historyEntries, kindOn, sessionEntry, yesterdaySection } from "./rules.ts";

test("days, switches and sessions", () => {
  assert.equal(dayOf(new Date(2027, 0, 9, 23, 59).getTime()), "2027-01-09");
  assert.equal(kindOn(undefined, "games"), true);
  assert.equal(kindOn({ music: false }, "music"), false);
  const start = new Date(2027, 0, 9, 20, 0).getTime();
  assert.deepEqual(sessionEntry({ id: "g", name: "Okami", source: "steam" }, start, start + 72 * 60_000),
    { kind: "game", day: "2027-01-09", at: start, minutes: 72, name: "Okami", detail: null, source: "steam", id: "g" });
  assert.equal(sessionEntry({ id: "g", name: "Okami" }, start, start + 20_000), null);
});

test("YouTube Music's yesterday is copied without the songs Core played itself", () => {
  const days = [{ title: "Today", items: [] }, { title: "Yesterday", items: [{ id: "a", title: "One", byline: "X" }, { id: "b", title: "Two", byline: null }] }];
  const yesterday = yesterdaySection(days);
  assert.equal(yesterday.title, "Yesterday");
  const lines = historyEntries("2027-01-08", yesterday.items, new Set(["a"]));
  assert.deepEqual(lines.map((line) => line.id), ["b"]);
  assert.equal(lines[0].at, null);
  assert.equal(lines[0].kind, "song-history");
});
