// Core 4.1.0 (M41Test): motion by name.
import assert from "node:assert/strict";
import test from "node:test";
import { named, nameOf, presets } from "./motionNames.ts";

test("each name reads back as itself, and one changed setting makes it his own", () => {
  for (const kind of ["steam2026", "dualsense", "pro3"]) for (const { id } of presets(kind)) {
    const tune = named(kind, undefined, id);
    assert.equal(nameOf(kind, tune), id, `${kind} ${id}`);
    assert.equal(nameOf(kind, { ...tune, sensitivity: 5 }), "own");
  }
  assert.equal(nameOf("dualsense", undefined), "off");
  assert.equal(nameOf("steam2026", { mode: "stick", when: "lt_half" }), "own");
});

test("the turn he matched and his inverted aim are kept", () => {
  const tune = named("dualsense", { mode: "mouse", turn: 2500, invertY: true, sensitivity: 6 }, "expert");
  assert.deepEqual([tune.turn, tune.invertY, tune.sensitivity, tune.mode], [2500, true, 3, "flick"]);
});

test("a controller that feels no thumb isn't told to touch anything", () => {
  const standard = presets("pro3").find((preset) => preset.id === "standard");
  assert.equal(standard.tune.when, "always");
  assert.equal(standard.words, "On all the time");
});
