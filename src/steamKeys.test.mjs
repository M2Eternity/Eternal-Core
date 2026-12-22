// Core 2.2.0: Steam's Desktop layout counts as the Steam Controller, a real keyboard stays the keyboard.
// Core 2.4.0: Core reads the controller itself; Steam's typed doubles of a press are dropped, the 2.2.0 rule is the fallback.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { dropFromSteamController, keyFromSteamController, onlyKeyboardSends, PAD_ECHO_MS, pointerFromSteamController, REAL_KEYBOARD_MS } from "./eternal/devices/steamKeysRules.ts";

const on = { controller: true, steam: true, realKeyboardAt: -Infinity };

test("fallback: Steam's layout keys count as the controller while Core's reader doesn't have it", () => {
  for (const key of ["Enter", "Escape", "ArrowUp", "ArrowLeft", " ", "Tab"]) assert.equal(keyFromSteamController(on, key, 1000), true, key);
  assert.equal(pointerFromSteamController(on, 1000), true);
  assert.equal(keyFromSteamController({ ...on, controller: false }, "Enter", 1000), false);
  assert.equal(keyFromSteamController({ ...on, steam: false }, "Enter", 1000), false);
  assert.equal(pointerFromSteamController({ ...on, steam: false }, 1000), false);
  assert.equal(keyFromSteamController({ ...on, sdl: true }, "Enter", 1000), false, "with Core reading it, the 2.2.0 rule is off");
});

test("2.4.0: a key Steam types for a press Core already read is dropped, and only that", () => {
  const read = { ...on, sdl: true, padAt: 1000 };
  assert.equal(dropFromSteamController(read, "Enter", 1000 + 40), true);
  assert.equal(dropFromSteamController(read, "ArrowDown", 1000 + PAD_ECHO_MS), true);
  assert.equal(dropFromSteamController(read, "Enter", 1000 + PAD_ECHO_MS + 1), false, "no pad change just before: a real key");
  assert.equal(dropFromSteamController(read, "s", 1010), false, "a letter is the keyboard");
  assert.equal(dropFromSteamController(read, "Enter", 1010, true), false, "typing in a text field");
  assert.equal(dropFromSteamController({ ...read, steam: false }, "Enter", 1010), false, "Steam closed: nothing types");
  assert.equal(dropFromSteamController({ ...read, sdl: false }, "Enter", 1010), false, "Core's reader doesn't have it");
  assert.equal(dropFromSteamController({ ...read, realKeyboardAt: 900 }, "Enter", 1010), false, "a keyboard in use lately");
});

test("letters and digits are a real keyboard, and keep the keyboard prompts for a while", () => {
  assert.equal(onlyKeyboardSends("s"), true);
  assert.equal(onlyKeyboardSends("1"), true);
  assert.equal(onlyKeyboardSends(" "), false);
  assert.equal(onlyKeyboardSends("Enter"), false);
  assert.equal(keyFromSteamController(on, "s", 1000), false);
  const typed = { ...on, realKeyboardAt: 1000 };
  assert.equal(keyFromSteamController(typed, "Enter", 2000), false);
  assert.equal(pointerFromSteamController(typed, 2000), false);
  assert.equal(keyFromSteamController(typed, "Enter", 1000 + REAL_KEYBOARD_MS), true);
  assert.equal(keyFromSteamController(on, "Enter", 1000, true), false, "typing in a text field is the keyboard");
});

test("input.ts claims the Steam Controller's prompts for those keys", () => {
  const input = readFileSync(new URL("./input.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(input, /model: "core-steam-controller"/);
  assert.match(input, /coreSteamKeys\?\.key\(e, typing\)\) coreSteamPadPress\(\)/);
  assert.match(input, /if \(!steamPad\) showDevice\("keys"\)/);
});

test("a View tap opens Orbit only in Aster mode, and the picture in picture chord is latched across pads", () => {
  const app = readFileSync(new URL("./App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(app, /if \(!repeat && !coreMarksOn\(\)\) openNavigation\(\);/);
  const input = readFileSync(new URL("./input.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(input, /chord: !!chordLatch/);
  assert.match(input, /if \(!pair\.chord && !pair\.held && !pair\.sent && !chordLatch\)/);
});
