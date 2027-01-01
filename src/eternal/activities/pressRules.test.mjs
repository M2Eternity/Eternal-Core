// Core 4.1.0 (his 4.0.1 tour 8, board M41Activities version A): one press, one move; nothing dark behind the clock.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ECHO_MS, pressLine, r3Means } from "./pressRules.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("every press either opens or closes; only the same press coming in twice is dropped", () => {
  assert.equal(r3Means(false, Infinity), "open");
  assert.equal(r3Means(true, 200), "close", "a quick double press closes what it opened");
  assert.equal(r3Means(true, ECHO_MS - 1), "echo");
  assert.equal(r3Means(false, ECHO_MS), "open");
});

test("R3 acts on the press, so a press let go between a tap and a hold can't be lost", () => {
  const shell = read("../controls/shellButtons.ts");
  assert.match(shell, /r3Means\(activitiesDropOpen\(\), /);
  assert.match(shell, /const early = action === "r3"/);
  assert.match(shell, /tap: \(\) => \{ if \(!early\) void act\(action, false, from\); \}/, "the release never acts a second time");
});

test("one log line per press says what, why and where", () => {
  assert.equal(pressLine("close", "B"), "close (B)");
  assert.equal(pressLine("open", "R3", { left: 1256, right: 1870, top: 88, bottom: 900 }, { left: 1472, right: 1848, top: 36, bottom: 76 }),
    "open (R3), menu at 1256..1870, 88; 12 px under the clock");
});

test("no dim, no plate behind the clock, and the menu is drawn outside the bar", () => {
  const drop = read("../shell/CoreActivities.tsx");
  const css = read("../shell/core-activities.css");
  assert.doesNotMatch(drop, /core-drop-scrim|core-drop-plate|DropClockHead part="clock"/);
  assert.doesNotMatch(css, /core-drop-scrim|core-drop-plate|core-drophead-clock/);
  assert.match(drop, /createPortal\(<section id=\{id\} ref=\{panel\}/, "the dip of the clock can't move it");
  assert.match(css, /--core-drop-shadow: 0 4\.5rem 3\.5rem -1\.75rem /, "the shadow starts below the menu's top");
  const cue = read("../controls/press-cue.css");
  assert.doesNotMatch(cue, /aster-main-status/, "nothing that holds a menu moves on a press");
  assert.match(cue, /html\[data-core-press="r3"\][^{]*\.topbar-clock \{ animation: core-clock-dip /);
});

test("the time is never red: a dot beside it says there's something new", () => {
  const css = read("../shell/core-activities.css");
  assert.doesNotMatch(css, /\[data-core-clock[^{]*\.clock \{[^}]*color:/);
  assert.match(css, /\.topbar \.shell-clock \.clock::before \{/);
});
