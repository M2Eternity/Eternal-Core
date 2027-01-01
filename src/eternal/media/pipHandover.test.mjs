// Core 4.1.0 (M41Pip, drawing 109, review item 23).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { holdAt, LEAD_S, mayShrinkAgain, refusalTitle, SHRINK_MS, youtubeRefusal } from "./pipHandover.ts";
import { nextBalance, balanceZone } from "./pipGames.ts";
import { REFUSED_ROW } from "./pipBigRow.ts";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("the corner waits a moment ahead of the full picture, never past the end", () => {
  assert.equal(holdAt(100, 2000), 100 + LEAD_S);
  assert.ok(holdAt(1999.9, 2000) <= 2000);
  assert.ok(SHRINK_MS < LEAD_S * 1000 + 400, "the shrink fits in the time the full picture still plays");
});

test("YouTube's refusal is told from a video that is only slow", () => {
  assert.equal(youtubeRefusal(null, 3000, null), null);
  assert.equal(youtubeRefusal("check", 3000, [0, 0, false]), "check");
  assert.equal(youtubeRefusal("unplayable", 3000, null), "unplayable");
  assert.equal(youtubeRefusal(null, 14_000, null), "silent");
  assert.equal(youtubeRefusal("check", 20_000, [31, 900, true]), null, "it plays");
  for (const why of ["check", "unplayable", "silent"]) assert.doesNotMatch(refusalTitle(why), /[—–]/);
  assert.deepEqual([...REFUSED_ROW], ["open", "listen"]);
});

test("after the check on YouTube's page the video shrinks again once, and only soon after", () => {
  assert.equal(mayShrinkAgain(0, 60_000), true);
  assert.equal(mayShrinkAgain(0, 11 * 60_000), false);
  const code = read("./pipPlayer.ts");
  assert.match(code, /if \(shrinkAgain !== wanted\) return;\n\s+shrinkAgain = null;/);
});

test("which is louder goes round film, both, game on one row", () => {
  assert.deepEqual([35, 50, 75].map((value) => balanceZone(nextBalance(value))), ["both", "game", "film"]);
});

test("the look for a quiet corner: once per game, never with anti-cheat, and a place he chose wins", () => {
  const rust = read("../../../src-tauri/src/eternal/pip_corner.rs");
  assert.match(rust, /anticheat::check_id/);
  const code = read("./pipPlayer.ts");
  assert.match(code, /if \(!kept\.kept\) \{ if \(quiet\.has\(game\.id\)\)/);
  assert.match(code, /tries > 1/);
});

test("the page that refused goes, the sound goes on, and the answers never take the controller from a game", () => {
  const code = read("./pipPlayer.ts");
  const refuse = code.slice(code.indexOf("function refuse("), code.indexOf("function sendRefusal("));
  assert.match(refuse, /pip_youtube_refusal", \{ hide: true \}/);
  assert.match(refuse, /if \(resume\) resume\(\);/);
  assert.match(refuse, /pipContext\(\) === "home"/);
  assert.match(read("./PipWindow.tsx"), /The sound keeps playing\./);
});
