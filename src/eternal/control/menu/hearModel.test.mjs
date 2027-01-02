// Core 4.1.0 (M41Test): what the game gets.
import assert from "node:assert/strict";
import test from "node:test";
import { buttonsFor, consoleState, direct, heard, silent, trouble } from "./hearModel.ts";

const ids = (set) => [...set].sort();

test("the NES in RetroArch: eight buttons, and A is the right one", () => {
  const buttons = buttonsFor("nes", "retroarch");
  assert.equal(buttons.length, 8);
  assert.deepEqual(ids(heard(buttons, new Set(["b"]))), ["a"]);
  assert.deepEqual(ids(heard(buttons, new Set(["a", "up", "x"]))), ["b", "up"]);
});

test("the emulator's own file wins over what Core sets up", () => {
  const buttons = buttonsFor("gc", "dolphin", { a: "b", b: "a" });
  assert.deepEqual(ids(heard(buttons, new Set(["b"]))), ["a"]);
});

test("an emulator whose buttons Core doesn't write shows the stand-in's own names, never a guess", () => {
  assert.ok(buttonsFor("gba", "mgba").some((button) => button.label === "LB"));
  assert.ok(buttonsFor("gba", "mgba").every((button) => button.id === button.from));
});

test("the real controller is read in the same places", () => {
  assert.deepEqual(ids(direct({ buttons: 2 ** 0 + 2 ** 11, axes: [0, 0, 0, 0, 32767, 0] })), ["a", "lt", "up"]);
  assert.equal(direct(undefined).size, 0);
});

test("when nothing arrives it says why, and offers the fix where there is one", () => {
  const good = { emulator: "RetroArch", pad: "Steam Controller", player: 1, leader: null, drivers: true, real: false, showAll: false, hears: { read: true, map: {}, other: null, updated: 0 } };
  assert.equal(trouble(good), null);
  assert.equal(trouble({ ...good, pad: null }).id, "off");
  const second = trouble({ ...good, player: 2, leader: "DualSense" });
  assert.deepEqual([second.id, second.fix, second.words], ["player", "player", "RetroArch listens to player 1, and that is your DualSense."]);
  assert.equal(trouble({ ...good, drivers: false }).id, "drivers");
  assert.equal(trouble({ ...good, drivers: false, real: true }), null, "the real one needs no driver");
  assert.match(trouble({ ...good, hears: { read: true, map: {}, other: "DInput/0/Keyboard Mouse", updated: 0 } }).words, /Keyboard Mouse/);
});

test("a check is asked for again after the emulator was updated", () => {
  const check = { at: 1, pad: "Steam Controller", emulator: "retroarch", updated: 100 };
  const date = () => "Jan 2";
  assert.deepEqual(consoleState(check, "retroarch", 100, date), { tone: "good", words: "Steam Controller", value: "Jan 2" });
  assert.equal(consoleState(check, "retroarch", 101, date).words, "Updated since the last check");
  assert.equal(consoleState(check, "mesen", 100, date).tone, "again");
  assert.equal(consoleState(undefined, "retroarch", 100, date).value, "Check");
});

test("a game that got none of his presses asks for a check, whatever the last check said", () => {
  const check = { at: 1, pad: "Steam Controller", emulator: "retroarch", updated: 100 };
  const date = () => "Jan 2";
  const state = (last) => consoleState(check, "retroarch", 100, date, last);
  assert.deepEqual(state({ name: "Super Mario Bros.", sent: 0, lost: 12 }), { tone: "again", words: "The last game you played got none of your presses", value: "Check" });
  assert.equal(state({ name: "Super Mario Bros.", sent: 214, lost: 4 }).tone, "good");
  assert.ok(!silent({ name: "x", sent: 0, lost: 2 }) && !silent(undefined));
});
