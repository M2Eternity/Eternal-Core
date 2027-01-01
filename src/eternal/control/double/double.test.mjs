import { test } from "node:test";
import assert from "node:assert/strict";
import { afterPick, doubleCard, pressWord, within } from "./doubleWords.ts";
import { noticeWords } from "../noticeWords.ts";

const t = (text, vars = {}) => text.replace(/\{(\w+)\}/g, (_, key) => vars[key] ?? "");
const nothing = { program: null, steam: false, pad: "DualSense", pinnedOff: null, instead: null };
const labels = (card) => card.choices.map((choice) => choice.label);

test("nothing wrong: no card", () => assert.equal(doubleCard(nothing, "Ember Reach", false, t), null));

test("another program reads it: one press fixes it", () => {
  const found = { ...nothing, program: { id: "ds4windows", name: "DS4Windows" }, steam: true };
  const card = doubleCard(found, "Ember Reach", false, t);
  assert.equal(card.title, "Each press would count twice");
  assert.equal(card.body, "DS4Windows and Core are both reading your DualSense.");
  assert.deepEqual(labels(card), ["Close DS4Windows and play", "Play anyway", "Not now"]);
  // It came back by itself: where to look, and no promise Core can't keep.
  const stays = doubleCard(found, "Ember Reach", true, t);
  assert.equal(stays.title, "DS4Windows is still running");
  assert.deepEqual(labels(stays), ["Check again", "Play anyway"]);
  // Answered: Steam's own question comes next, each once.
  const next = afterPick(found, card);
  const steam = doubleCard(next, "Ember Reach", false, t);
  assert.deepEqual(labels(steam), ["Use Core's", "Use Steam's", "Not now"]);
  assert.equal(doubleCard(afterPick(next, steam), "Ember Reach", false, t), null);
});

test("a pinned controller that is off is asked about, then his own plays", () => {
  const card = doubleCard({ ...nothing, pinnedOff: "8BitDo Arcade", instead: "DualSense" }, "Iron Harbor", false, t);
  assert.equal(card.title, "8BitDo Arcade is off");
  assert.deepEqual(labels(card), ["Check again", "Play with DualSense", "Not now"]);
});

test("no dashes on screen, and the button as his controller names it", () => {
  for (const found of [{ ...nothing, program: { id: "dsx", name: "DSX" } }, { ...nothing, steam: true }, { ...nothing, pinnedOff: "A", instead: null }])
    for (const stays of [false, true]) {
      const card = doubleCard(found, "G", stays, t);
      assert.doesNotMatch([card.title, card.body, ...labels(card)].join(" "), /[\u2013\u2014]/);
    }
  assert.equal(pressWord("DualSense"), "\u2715");
  assert.equal(pressWord("Steam Controller"), "A");
});

test("a look that never answers, or fails, never holds a start up", async () => {
  assert.equal(await within(new Promise(() => {}), 20), null);
  assert.equal(await within(Promise.reject(new Error("gone")), 20), null);
  assert.equal(await within(Promise.resolve(7), 20), 7);
});

test("mid game it is a line in Activities", () => {
  assert.equal(noticeWords("double", "DSX", t).text, "DSX reads your controller too");
  assert.equal(noticeWords("missing", "Star Fox", t).warn, true);
  assert.equal(noticeWords("other", "", t), null);
});
