// Core 2.3.0: input.ts's View chords (shortcuts.ts reads them): View + a button is a shortcut and never reaches a screen;
// View alone does nothing, except on a pad with no stick click, where it is L3. Runs the real polling loop, as
// src/inputFocus.test.mjs does.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { focusedLevel, horizontalRepeater } from "../../rightStick.ts";
import { browserPadProfile, genericPad } from "../../padProfiles.ts";

const input = readFileSync(new URL("../../input.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const source = input.slice(input.indexOf("let coreHomePress"), input.indexOf("export function setHomeHandler("))
  + input.slice(input.indexOf("// Core: per-controller button remapping"), input.indexOf("function updatePadOwnership("))
  + input.slice(input.indexOf("const BUTTONS:"), input.indexOf("/** Stops any rumble"))
  + input.slice(input.indexOf("function bindInputWindow("), input.indexOf("export function bindPanelInput("));
const script = stripTypeScriptTypes(source.replace(/^export /gm, ""));

const VIEW = 1 << 4, MENU = 1 << 6, A = 1 << 0, X = 1 << 2, DOWN = 1 << 12;

function controller() {
  let time = 0;
  const events = [], chords = [], handlers = {};
  const document = { hasFocus: () => true, hidden: false, documentElement: { toggleAttribute() {} }, addEventListener(name, fn) { handlers[name] = fn; } };
  const window = { document, navigator: { getGamepads: () => [] }, requestAnimationFrame() {}, addEventListener(name, fn) { handlers[name] = fn; } };
  const entry = { repeatPad: { current: () => false }, verticalStick: { current: undefined } };
  const api = runInNewContext(script + "\nbindInputWindow(window); ({ poll, setNativeNavigation, setCoreChord, setCoreViewAlone })", {
    window, document, focusedLevel, horizontalRepeater, entries: [entry], leadEntry: () => entry, performance: { now: () => time },
    dispatch: (action, repeat, _, phase) => { events.push([action, repeat, phase]); return entry; },
    console: { error(error) { throw error; } }, padProfile: {}, padOwnership: {}, nativeState: null,
    setDevice() {}, claimPad() {}, updatePadOwnership() {}, browserPadProfile, genericPad,
    corePipChord() { chords.push(["pip"]); }, coreCaptureButton() {},
    lastPadPress: 0, lastKeyboardOrPointerAt: 0, recentNativeInput: null, recentBrowserInput: null,
    deferredBrowserInput: null, browserClaim: null, onKey() {}, onMouseSide() {}, markActivity() {},
    installMouseIdle() {}, lastInput: 0,
  });
  api.setCoreChord((_pad, phase, button, held, withView) => chords.push([phase, button, [...held].sort().join("+"), withView]));
  let small = false, talks = false;
  api.setCoreViewAlone((_pad, phase, button) => {
    // Core 2.5.0: shortcuts.ts answers "talk" only for a pad with stick clicks (map.ts selectTalks).
    if (phase === "talk") { if (!talks || small) return false; chords.push(["talk"]); return true; }
    if (phase === "joined") { chords.push(["joined", button]); return true; }
    if (!small) return false;
    if (phase === "hold") chords.push(["home"]);
    return true;
  });
  return {
    events, chords, small: () => { small = true; }, talks: () => { talks = true; },
    at(t, buttons, rt = 0) { time = t; api.setNativeNavigation([{ id: 1, axes: [0, 0, 0, 0, 0, Math.round(rt * 32767)], buttons }]); api.poll(t); },
  };
}

test("View + X is a chord: X never reaches a screen, View never taps", () => {
  const p = controller();
  p.at(0, 0); p.at(10, VIEW); p.at(30, VIEW | X); p.at(60, VIEW | X); p.at(90, VIEW); p.at(120, 0);
  assert.deepEqual(p.events, []);
  assert.deepEqual(p.chords, [["press", "x", "x", true], ["release", "x", "", true]]);
});

test("a button still held after View is let go stays the chord's until it's let go", () => {
  const p = controller();
  p.at(0, 0); p.at(10, VIEW); p.at(30, VIEW | A); p.at(60, A); p.at(200, A); p.at(260, 0); p.at(300, A);
  assert.deepEqual(p.chords, [["press", "a", "a", true], ["end", undefined, "a", true]]);
  assert.deepEqual(p.events, [["a", false, "press"]]); // only the new press after both were let go
});

test("View alone does nothing on a pad with stick clicks, and is L3 on one without", () => {
  const p = controller();
  p.at(0, 0); p.at(10, VIEW); p.at(100, 0); p.at(110, 0);
  assert.deepEqual(p.events, [["view", false, "press"]]); // App.tsx answers it with nothing in Core
  const q = controller(); q.small();
  q.at(0, 0); q.at(10, VIEW); q.at(100, 0); q.at(110, 0);
  assert.deepEqual(q.events, [["l3", false, "press"]]);
});

test("View held alone 0.6 s on a pad with no stick click is Home, once, and no tap after", () => {
  const p = controller(); p.small();
  p.at(0, 0); p.at(10, VIEW); p.at(500, VIEW); p.at(620, VIEW); p.at(900, VIEW); p.at(950, 0); p.at(960, 0);
  assert.deepEqual(p.chords, [["home"]]);
  assert.deepEqual(p.events, []);
});

test("View + Menu is still picture in picture; View + down can be held", () => {
  const p = controller();
  p.at(0, 0); p.at(10, VIEW); p.at(20, VIEW | MENU); p.at(80, 0);
  assert.deepEqual(p.chords, [["pip"]]);
  const q = controller();
  q.at(0, 0); q.at(10, VIEW); q.at(20, VIEW | DOWN); q.at(1200, VIEW | DOWN); q.at(1300, 0);
  assert.deepEqual(q.chords[0], ["press", "down", "down", true]);
  assert.deepEqual(q.events, []);
});

// Core 2.5.0 (his 2.4.0 tour): View + R2 skipped three songs, and the 85% view fell back small because a Start slipped out.

test("a trigger resting near half way while View is held joins the chord once", () => {
  const p = controller();
  p.at(0, 0); p.at(10, VIEW);
  // R2 wobbles round the half: in at .55, back to .45 and .4 (above a third), in again at .6, then out below a third.
  p.at(30, VIEW, .55); p.at(50, VIEW, .45); p.at(70, VIEW, .4); p.at(90, VIEW, .6); p.at(110, VIEW, .45); p.at(130, VIEW, .2);
  p.at(150, VIEW, .52); p.at(170, VIEW, 0); p.at(200, 0);
  const presses = p.chords.filter(([phase, button]) => phase === "press" && button === "rt");
  assert.equal(presses.length, 2); // the wobble is one pull; the second real pull (after letting go below a third) is another
  assert.deepEqual(p.events, []);
});

test("Start waits while View could join: View + Menu sends no Start, even 100 ms apart", () => {
  const p = controller();
  p.at(0, 0); p.at(10, MENU); p.at(60, MENU); p.at(110, MENU | VIEW); p.at(140, MENU | VIEW); p.at(200, 0); p.at(500, 0);
  assert.deepEqual(p.chords, [["pip"]]);
  assert.deepEqual(p.events.filter(([action]) => action === "menu"), []);
});

test("Start alone still works: a quick tap on release, a hold once it passes the wait", () => {
  const p = controller();
  p.at(0, 0); p.at(10, MENU); p.at(70, MENU); p.at(90, 0);
  assert.deepEqual(p.events, [["menu", false, "press"]]);
  const q = controller();
  q.at(0, 0); q.at(10, MENU); q.at(100, MENU); assert.deepEqual(q.events, []);
  q.at(170, MENU); assert.deepEqual(q.events, [["menu", false, "press"]]);
  q.at(900, MENU); q.at(950, 0);
  assert.equal(q.events.filter(([action]) => action === "menu").length, 1);
});

// Core 2.5.0 (his words, 23 Dec: "select will be Jarvis button"): Select (View) held alone 1 s talks to Jarvis on Core's page.

test("View held alone 1 s talks to Jarvis, once, and letting go sends nothing", () => {
  const p = controller(); p.talks();
  p.at(0, 0); p.at(10, VIEW); p.at(600, VIEW); p.at(900, VIEW);
  assert.deepEqual(p.chords, []); // not before the second
  p.at(1010, VIEW); p.at(1500, VIEW); p.at(2000, VIEW); p.at(2100, 0); p.at(2110, 0);
  assert.deepEqual(p.chords, [["talk"]]);
  assert.deepEqual(p.events, []); // no View tap after a talk
});

test("View + a button before the second is a shortcut at once and never a talk", () => {
  const p = controller(); p.talks();
  p.at(0, 0); p.at(10, VIEW); p.at(300, VIEW | X); p.at(1500, VIEW | X); p.at(1600, VIEW); p.at(2200, VIEW); p.at(2300, 0);
  assert.deepEqual(p.chords, [["press", "x", "x", true], ["release", "x", "", true]]);
  assert.deepEqual(p.events, []);
});

test("a button joining a View that already talks: Jarvis lets go, the shortcut runs", () => {
  const p = controller(); p.talks();
  p.at(0, 0); p.at(10, VIEW); p.at(1100, VIEW); p.at(1300, VIEW | X); p.at(1400, VIEW); p.at(1500, 0);
  // shortcuts.ts cancels the talk on the chord's press; the press itself is the shortcut.
  assert.deepEqual(p.chords, [["talk"], ["press", "x", "x", true], ["release", "x", "", true]]);
  const q = controller(); q.talks();
  q.at(0, 0); q.at(10, VIEW); q.at(1100, VIEW); q.at(1200, VIEW | MENU); q.at(1300, 0);
  assert.deepEqual(q.chords, [["talk"], ["joined", "menu"], ["pip"]]);
});

test("View held on a pad with no stick click stays Home: no talk", () => {
  const p = controller(); p.small(); p.talks();
  p.at(0, 0); p.at(10, VIEW); p.at(700, VIEW); p.at(1200, VIEW); p.at(1300, 0);
  assert.deepEqual(p.chords, [["home"]]);
});

test("a View tap alone still does nothing new, and no shortcut waits for the talk", () => {
  const p = controller(); p.talks();
  p.at(0, 0); p.at(10, VIEW); p.at(30, VIEW | X); // the chord's press is reported in the same frame X joins
  assert.deepEqual(p.chords, [["press", "x", "x", true]]);
  const q = controller(); q.talks();
  q.at(0, 0); q.at(10, VIEW); q.at(200, 0); q.at(210, 0);
  assert.deepEqual(q.chords, []);
  assert.deepEqual(q.events, [["view", false, "press"]]); // as before 2.5.0: App.tsx answers it with nothing
});
