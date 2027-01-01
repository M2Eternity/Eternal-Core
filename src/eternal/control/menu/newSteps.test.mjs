// Core 4.1.0 (M41New): the three steps.
import assert from "node:assert/strict";
import test from "node:test";
import { connectionTip, feltAt, FEELS, firstPress, stepButtons } from "./newSteps.ts";

test("the dot moves as Core Control's own curves do", () => {
  const at = Object.fromEntries(FEELS.map((feel) => [feel.id, feltAt(0.4, 0, feel.power)[0]]));
  assert.ok(at.steady < at.standard && at.standard < at.quick);
  for (const feel of FEELS) { assert.deepEqual(feltAt(0.03, 0, feel.power), [0, 0]); assert.equal(feltAt(1, 0, feel.power)[0], 1); }
});

test("the lit button tells which way A and B sit, and B leaves on every pad but Nintendo's", () => {
  assert.equal(firstPress(new Set(["a"]), false), "as-read");
  assert.equal(firstPress(new Set(["b"]), false), "leave");
  assert.equal(firstPress(new Set(["b"]), true), "swap");
  assert.equal(firstPress(new Set(["x"]), true), "none");
});

test("one true line about the connection, and only where it changes something", () => {
  assert.equal(connectionTip("dualsense", 0x054c, "Bluetooth").text, "Plug in for full haptics");
  assert.equal(connectionTip("dualsense", 0x054c, "USB"), null);
  assert.equal(connectionTip("pro3", 0x057e, "Bluetooth").value, "On S");
  assert.equal(connectionTip("pro3", 0x2dc8, "Bluetooth"), null);
  for (const kind of ["xbox", "steam2026", "generic"]) assert.equal(connectionTip(kind, 1, "Bluetooth"), null);
});

test("Home is never asked for: it is Core's own", () => {
  assert.deepEqual(stepButtons([["ls", ""], ["a", ""], ["home", ""], ["l4", ""]]), ["a", "l4"]);
});
