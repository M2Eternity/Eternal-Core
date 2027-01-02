// Core 4.1.0 (his 4.0.1 tour 10 and 11, board M41Words): clean covers, one line of words with at most two facts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gameWords, playedWord, readsOn } from "./wordRules.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const now = new Date(2027, 0, 9, 21, 41).getTime();
const say = (facts) => gameWords(facts, now).map(({ text, values }) => text.replace(/\{(\w+)\}/g, (_, key) => values[key]));

test("the board's own lines", () => {
  assert.deepEqual(say({ installed: true, suspended: true, update: true, lastPlayed: now - 1e6 }), ["Suspended", "Update ready"]);
  assert.deepEqual(say({ installed: false, size: "42 GB" }), ["Not installed, 42 GB"]);
  assert.deepEqual(say({ installed: false, install: { percent: 62.3, left: "9 min left" } }), ["Downloading, 62%", "9 min left"]);
  assert.deepEqual(say({ installed: true, update: true, lastPlayed: new Date(2027, 0, 5).getTime() }), ["Update ready", "Played Tuesday"]);
  assert.deepEqual(say({ installed: true, lastPlayed: new Date(2026, 4, 12).getTime() }), ["Played in May"]);
});

test("never more than two facts, and the loudest first", () => {
  assert.equal(say({ installed: false, pass: "leaving", tag: "With Kai", size: "42 GB", console: "GameCube", lastPlayed: now - 1e9 }).length, 2);
  assert.deepEqual(say({ installed: false, install: { step: "2nd in line", percent: null }, update: true }), ["2nd in line"]);
  assert.deepEqual(say({ installed: true }), [], "nothing to say: just the name");
  assert.deepEqual(say({ installed: true, playing: true, lastPlayed: now }), ["Playing"]);
});

test("when it was played, and how a second fact reads on", () => {
  assert.equal(playedWord(now + 1e6, now), null, "a clock that was wrong says nothing");
  assert.equal(playedWord(new Date(2019, 5, 1).getTime(), now).values.year, "2019");
  assert.equal(readsOn("Update ready"), "update ready");
  assert.equal(readsOn("9 min left"), "9 min left");
  assert.equal(readsOn("VR only"), "VR only");
});

test("Core's covers draw the picture and a download's thin line, nothing else", () => {
  const cover = read("../../components/Cover.tsx");
  assert.match(cover, /\{coreBare \? <CoreCoverFoot install=\{install\} \/> : <>/);
  assert.match(cover, /\{!coreBare && !coreCovered && game\.userTag/);
  const art = read("../game/boxArt.tsx");
  assert.doesNotMatch(art, /ConsoleTileMarks|SystemTileBadge/, "no Continue, screen or console mark on a tile");
  assert.match(art, /ConsoleBanner src=\{real\}/, "the console's own strip stays");
});

// Core 4.1.1 (his 4.1.0 tour: "last played shouldn't be here"): 4.1.0 asked for the words whenever Home info's Last played was off.
test("Home's line never says when the game was last played", () => {
  const home = read("./HomeWords.tsx");
  assert.match(home, /useGameWords\(game, \{[^}]*played: false/);
  assert.doesNotMatch(home, /homeLastPlayed/);
});
