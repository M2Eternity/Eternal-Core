// Core 3.4.0 (drawing 24). Run with: node --test src/eternal/streams/skipRules.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { clock, stripTimes, wantedTimes } from "./skipRules.ts";

test("five pictures, ten seconds apart, around where he'd land", () => {
  assert.deepEqual(stripTimes(4110, 7200), [4090, 4100, 4110, 4120, 4130]);
  assert.deepEqual(stripTimes(4113, 7200), [4090, 4100, 4110, 4120, 4130]);
  assert.deepEqual(stripTimes(4, 7200), [0, 10, 20]);
  assert.deepEqual(stripTimes(7195, 7200), [7180, 7190, 7200]);
});

test("nearest first; a 4K film only asks for the pictures next to him; known ones aren't asked again", () => {
  const times = [4090, 4100, 4110, 4120, 4130];
  assert.deepEqual(wantedTimes(times, 4110, false, new Set()), [4110, 4100, 4120, 4090, 4130]);
  assert.deepEqual(wantedTimes(times, 4110, true, new Set()), [4110, 4100, 4120]);
  assert.deepEqual(wantedTimes(times, 4110, false, new Set([4110, 4100])), [4120, 4090, 4130]);
});

test("times read as the drawing shows them", () => {
  assert.equal(clock(4110), "1:08:30");
  assert.equal(clock(510), "8:30");
  assert.equal(clock(-3), "0:00");
});
