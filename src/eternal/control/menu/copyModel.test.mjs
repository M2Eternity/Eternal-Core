// Core 4.1.0 (M41Copy): a layout from one of his controllers to another.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { copied, match, undoEnds, undoStands } from "./copyModel.ts";

const DPAD = [["up", "Up"], ["down", "Down"], ["left", "Left"], ["right", "Right"]];
const face = (a, b, x, y) => [["a", a], ["b", b], ["x", x], ["y", y]];
const rest = [["lb", "L1"], ["rb", "R1"], ["lt", "L2"], ["rt", "R2"], ["l3", "L3"], ["r3", "R3"], ["view", "View"], ["menu", "Menu"], ["home", "Home"]];
const XBOX = { kind: "xbox", analog: true, rumble: true, sticks: ["ls", "rs"], names: [["ls", ""], ["rs", ""], ...DPAD, ...face("A", "B", "X", "Y"), ...rest, ["capture", "Share"]] };
const STEAM = { kind: "steam2026", analog: true, rumble: true, sticks: ["ls", "rs"], names: [["ls", ""], ["rs", ""], ...DPAD, ...face("A", "B", "X", "Y"), ...rest, ["l4", "L4"], ["l5", "L5"], ["r4", "R4"], ["r5", "R5"], ["misc2", "..."]] };
const PRO3 = { ...STEAM, kind: "pro3", names: [["ls", ""], ["rs", ""], ...DPAD, ...face("B", "A", "Y", "X"), ...rest, ["l4", "L4"], ["r4", "R4"], ["l5", "PL"], ["r5", "PR"]] };
const ARCADE = { kind: "arcade", analog: false, rumble: false, sticks: [], names: [...DPAD, ...face("A", "B", "X", "Y"), ...rest] };
const profile = (kind, more = {}) => ({ version: 1, id: `default.${kind}`, name: "Default", kind, game: null, gameName: null, bindings: {}, turbo: {}, shift: { button: "", bindings: {} },
  sticks: {}, triggers: {}, socd: "neutral", rumble: { strength: 100, low: true, high: true }, dualsense: { lt: "off", rt: "off" }, ...more });

test("buttons match by the finger that presses them, never by what is printed there", () => {
  // His Pro 3 prints B where the Xbox pad prints A.
  const from = profile("xbox", { bindings: { a: "key:32" } });
  const out = copied(XBOX, PRO3, from, {}, profile("pro3"));
  assert.equal(out.bindings.a, "key:32");
  assert.equal(out.bindings.b, undefined);
  assert.equal(match(XBOX, PRO3, from).twins.length, 14);
});

test("only a button with a job and no twin is asked about", () => {
  const from = profile("steam2026", { bindings: { l4: "pad:l3", r5: "none" } });
  const found = match(STEAM, XBOX, from);
  assert.deepEqual(found.missing, [{ control: "l4", binding: "pad:l3" }]);
  assert.deepEqual(found.free, [], "an Xbox pad has nothing to spare");
  assert.equal(found.places.l4, "");
  assert.deepEqual(match(XBOX, STEAM, profile("xbox")).missing, []);
  assert.deepEqual(match(XBOX, STEAM, profile("xbox")).free, ["l4", "l5", "r4", "r5", "misc2"]);
});

test("a placed button carries its job, its turbo and its presses along", () => {
  const from = profile("pro3", { bindings: { l4: "key:69" }, turbo: { l4: 10 }, presses: { l4: { long: "key:70", double: "none", with: "r4", withBinding: "key:71", down: "none", up: "none" } } });
  const nolefts = { ...STEAM, names: STEAM.names.filter(([id]) => id !== "l4") };
  const out = copied(PRO3, nolefts, from, { l4: "misc2" }, profile("steam2026"));
  assert.equal(out.bindings.misc2, "key:69");
  assert.equal(out.turbo.misc2, 10);
  assert.equal(out.presses.misc2.with, "r4");
  assert.equal(out.bindings.l4, undefined);
});

test("the first layout stays as it was, and the other keeps its own name", () => {
  const from = profile("steam2026", { bindings: { l4: "pad:a" }, gyro: { mode: "mouse", when: "grip", sensitivity: 4, vertical: 80, smoothing: "light", invertY: false, turn: 1840, stickTo: "rs" }, sets: [] });
  const before = JSON.stringify(from);
  const into = { ...profile("dualsense"), id: "game.x.dualsense", name: "Ember Reach", game: "x" };
  const out = copied(STEAM, { ...PRO3, kind: "dualsense", names: [...XBOX.names, ["touchpad", "Touchpad"]] }, from, { l4: "touchpad" }, into);
  assert.equal(JSON.stringify(from), before);
  assert.deepEqual([out.id, out.name, out.kind, out.game], ["game.x.dualsense", "Ember Reach", "dualsense", "x"]);
  assert.equal(out.bindings.touchpad, "pad:a");
  assert.equal(out.gyro.when, "lt_half", "no grips there, so it's on while aiming");
});

test("what the other controller can't do stays behind and is said", () => {
  const from = profile("steam2026", { gyro: { mode: "flick" }, pads: { trackpad_r: { mode: "trackball" } }, sticks: { rs: { curve: "precise" } }, triggers: { rt: { hair: true } } });
  assert.deepEqual(match(STEAM, ARCADE, from).left, ["motion", "trackpads", "sticks"]);
  const out = copied(STEAM, ARCADE, from, {}, profile("arcade"));
  assert.deepEqual([out.sticks, out.triggers, out.pads, out.gyro], [{}, {}, {}, undefined]);
});

test("undo lasts the evening", () => {
  const at = new Date(2027, 0, 9, 22).getTime();
  assert.equal(undoStands({ at }, new Date(2027, 0, 10, 2).getTime()), true);
  assert.equal(undoStands({ at }, new Date(2027, 0, 10, 7).getTime()), false);
  assert.equal(undoEnds(new Date(2027, 0, 10, 2).getTime()), new Date(2027, 0, 10, 6).getTime());
});

test("the test's controllers have the buttons Core draws", () => {
  for (const [file, pad] of [["steam2026", STEAM], ["pro3", PRO3], ["xbox", XBOX]]) {
    const text = readFileSync(new URL(`../pads/${file}.ts`, import.meta.url), "utf8");
    for (const [id] of pad.names.slice(6)) assert.match(text, new RegExp(`\\["${id}", `), `${file} ${id}`);
  }
});
