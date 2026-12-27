// Core 3.4.0 (Trakt). Run with: node --test src/eternal/streams/traktRules.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { mergeTrakt, percent, scrobbleAction } from "./traktRules.ts";

const shell = (place, imdb) => ({ id: imdb, type: place.kind, name: place.title });
const stremio = (id, videoId, updated, position = 600, duration = 3000) => ({ meta: { id, type: "series", name: id }, videoId, videoTitle: "", position, duration, updated });
const trakt = (id, at, progress = 50, runtime = 40) => ({ id, kind: "series", progress, paused_at: new Date(at).toISOString(), runtime, title: "Show", episode_title: "Pilot" });

test("the newer place wins, title by title", () => {
  const merged = mergeTrakt([stremio("tt1", "tt1:1:1", 2000)], [trakt("tt1:1:2", 5000)], shell);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].videoId, "tt1:1:2");
  assert.equal(merged[0].position, 1200);
  const kept = mergeTrakt([stremio("tt1", "tt1:1:1", 9000)], [trakt("tt1:1:2", 5000)], shell);
  assert.equal(kept[0].videoId, "tt1:1:1");
});

test("the same episode keeps Stremio's length; a new title comes in with Trakt's runtime", () => {
  const same = mergeTrakt([stremio("tt1", "tt1:1:1", 1000, 100, 2000)], [trakt("tt1:1:1", 5000, 25)], shell);
  assert.equal(same[0].position, 500);
  const fresh = mergeTrakt([stremio("tt1", "tt1:1:1", 1000)], [trakt("tt9", 5000, 10, 100)], shell);
  assert.deepEqual(fresh.map((entry) => entry.meta.id), ["tt9", "tt1"]);
  assert.equal(fresh[0].duration, 6000);
});

test("places with nothing to measure, or at the very start or end, stay out", () => {
  assert.equal(mergeTrakt([], [trakt("tt2", 5000, 50, null)], shell).length, 0);
  assert.equal(mergeTrakt([], [trakt("tt2", 5000, 0.5)], shell).length, 0);
  assert.equal(mergeTrakt([], [trakt("tt2", 5000, 99)], shell).length, 0);
});

test("scrobbles: start on playing, pause on a pause, nothing twice", () => {
  assert.equal(scrobbleAction(null, true), "start");
  assert.equal(scrobbleAction("start", true), null);
  assert.equal(scrobbleAction("start", false), "pause");
  assert.equal(scrobbleAction(null, false), null);
  assert.equal(percent(30, 120), 25);
  assert.equal(percent(5, 0), 0);
});
