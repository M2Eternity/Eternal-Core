// Core 4.1.0 (M35Skip, the Stremio part).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { askFor, landing, lengthsMatch, mergeParts, nextCardWins, partKey, partNow, partsFromChapters, partsFromDb, skipsAlone } from "./introRules.ts";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const HOUR = 2800;

test("the file's own chapters say where the intro, recap and credits are", () => {
  const parts = partsFromChapters([{ title: "Recap", time: 0 }, { title: "Intro", time: 40 }, { title: "Act 1", time: 130 }, { title: "Credits", time: 2700 }], HOUR);
  assert.deepEqual(parts.map(({ kind, start, end }) => [kind, start, end]), [["recap", 0, 40], ["intro", 40, 130], ["credits", 2700, HOUR]]);
  assert.deepEqual(partsFromChapters([{ title: "Intro", time: 0 }, { title: "Act 1", time: 900 }], HOUR), [], "a fifteen minute Intro isn't one");
  assert.deepEqual(partsFromChapters([{ title: "Opening Credits", time: 10 }, { title: "Two", time: 80 }], HOUR).map((part) => part.kind), ["intro"]);
  assert.deepEqual(partsFromChapters([{ title: "Chapter 1", time: 0 }], HOUR), []);
  assert.deepEqual(partsFromChapters(null, HOUR), []);
});

test("TheIntroDB fills in what the file doesn't mark, and only what fits inside the file", () => {
  const db = partsFromDb({ intro: [[null, 92_000]], credits: [[2_700_000, null]] }, HOUR);
  assert.deepEqual(db.map(({ kind, start, end }) => [kind, start, end]), [["intro", 0, 92], ["credits", 2700, HOUR]]);
  assert.deepEqual(partsFromDb({ credits: [[3_000_000, 3_100_000]] }, HOUR), [], "past the file's end");
  assert.deepEqual(partsFromDb({ intro: [[null, null]] }, HOUR), []);
  const own = partsFromChapters([{ title: "Intro", time: 30 }, { title: "Act 1", time: 100 }], HOUR);
  assert.deepEqual(mergeParts(own, db).map((part) => [part.kind, part.from]), [["intro", "chapters"], ["credits", "db"]]);
});

test("Auto skips their times only when the file is as long as the title is known to be", () => {
  const db = { kind: "intro", start: 0, end: 90, from: "db" }, own = { ...db, from: "chapters" };
  assert.equal(lengthsMatch(2820, 2880), true);
  assert.equal(lengthsMatch(3600, 2880), false);
  assert.equal(lengthsMatch(2880, undefined), false);
  assert.equal(skipsAlone("auto", db, 2820, 2880), true);
  assert.equal(skipsAlone("auto", db, 2820, undefined), false, "asks instead");
  assert.equal(skipsAlone("auto", own, 2820, undefined), true);
  assert.equal(skipsAlone("ask", own, 2820, 2880), false);
});

test("a part is offered once, not in its last seconds, and going back doesn't skip it again", () => {
  const parts = [{ kind: "intro", start: 40, end: 130, from: "db" }];
  assert.equal(partNow(parts, 39, new Set()), null);
  assert.equal(partNow(parts, 41, new Set()), parts[0]);
  assert.equal(partNow(parts, 128, new Set()), null);
  assert.equal(partNow(parts, 41, new Set([partKey(parts[0])])), null);
});

test("skipping the last credits still ends the episode the usual way; Next episode wins over Skip", () => {
  assert.equal(landing({ kind: "credits", start: 2700, end: HOUR, from: "db" }, HOUR), HOUR - 1);
  assert.equal(landing({ kind: "credits", start: 2600, end: 2700, from: "db" }, HOUR), 2700, "a scene after the credits is kept");
  assert.equal(nextCardWins({ auto: true }, true), true);
  assert.equal(nextCardWins({ auto: false }, true), false);
  assert.equal(nextCardWins(undefined, true), false);
});

test("only an IMDb title is asked about, and Ask is the default", () => {
  assert.deepEqual(askFor("tt0903747:1:3"), { imdb: "tt0903747", season: 1, episode: 3 });
  assert.deepEqual(askFor("tt0111161"), { imdb: "tt0111161" });
  assert.equal(askFor("kitsu:1:2"), null);
  assert.match(read("../settings.ts"), /introSkip: "ask",/);
  for (const player of ["../../views/MpvPlayback.tsx", "../../views/CinemaPlayer.tsx"]) assert.match(read(player), /<IntroSkip id=\{data\.id\}/);
  assert.match(read("../settingsRows.ts"), /TheIntroDB \(theintrodb\.org\)/);
  assert.doesNotMatch(read("../../../src-tauri/src/eternal/intro_parts.rs"), /fs::write|File::create/, "their answers are never stored");
});
