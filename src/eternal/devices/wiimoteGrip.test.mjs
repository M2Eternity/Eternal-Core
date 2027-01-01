// Core 4.1.0: a Wii Remote held sideways.
import assert from "node:assert/strict";
import test from "node:test";
import { gripped } from "./wiimoteGrip.ts";

test("sideways, the D-pad turns with it and 2 is A; upright and the Nunchuk stay as they are", () => {
  assert.deepEqual(["up", "right", "down", "left"].map((action) => gripped(action, "sideways")), ["left", "up", "right", "down"]);
  assert.deepEqual(["y", "x", "a", "b", "menu"].map((action) => gripped(action, "sideways")), ["a", "b", "y", "x", "menu"]);
  for (const action of ["up", "a", "y"]) { assert.equal(gripped(action, "upright"), action); assert.equal(gripped(action, "sideways", true), action); }
});
