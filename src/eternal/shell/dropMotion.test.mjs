// Core 3.1.0 (3.0.0 tour M4, M5, and the R3 log line): the Activities drop opens with life again, it's in the [motion]
// probe, and closing it with R3 is logged as a close.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { measureMove, moveLine } from "../look/motionLine.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const css = read("./core-activities.css");
const rule = (selector) => {
  const at = css.indexOf(`${selector} {\n`);
  assert.ok(at >= 0, selector);
  return css.slice(at, css.indexOf("}", at));
};

test("P5 (Tour31Activities): the box can be seen from its first frame; the box itself clips nothing", () => {
  const box = rule(".core-activity-drop");
  assert.match(box, /background: none; box-shadow: none; overflow: visible;/);
  assert.match(box, /--core-drop-bg: #181B1F;/, "2.5.0's gunmetal glass, opaque, not black on black");
  assert.match(css, /\.core-drop-roll \{[^}]*box-shadow: inset 0 0 0 1\.5px var\(--core-drop-line\), var\(--core-drop-shadow\);/,
    "the outline and the shadow ride the moving edge");
  assert.doesNotMatch(css, /mask-image:|@property --core-unroll/, "no mask animation any more");
  assert.doesNotMatch(css, /clip-path/);
  const frame = read("../look/frame.css");
  assert.doesNotMatch(frame, /\.core-activity-drop/, "frame.css no longer turns the drop or its cards black");
});

test("M41Activities: transform and opacity only; the surface slides out from under the clock as it fades in, rows 30 ms apart", () => {
  const moves = css.slice(css.indexOf("@keyframes core-drop-down "), css.indexOf("/* What tops the box"));
  for (const frames of moves.match(/@keyframes [^{]+\{[^@]*?\} \}/g) ?? []) assert.doesNotMatch(frames, /height|width|top:|clip|mask/, frames);
  assert.match(css, /@keyframes core-drop-down \{ from \{ transform: translate3d\(0, -100%, 0\); \} \}/);
  assert.match(css, /--core-drop-open: 460ms;/);
  assert.match(css, /--core-drop-close: 280ms;/);
  assert.match(css, /\.core-activity-drop:is\(\.is-opening, \.is-closing\) \.core-drop-window \{ overflow: hidden; \}/,
    "it clips only while it moves, so focus rings are never cut");
  assert.match(css, /\.core-drop-window \{[^}]*margin: 0 -3\.75rem -6\.25rem; padding: 0 3\.75rem 6\.25rem;/, "no room above the box for anything to show in");
  assert.match(css, /prefers-reduced-motion: reduce\) \{\n  \.core-activity-drop:is\(\.is-opening, \.is-closing\) \* \{ animation: none; \}/, "Reduce Motion: it appears and goes");
});

test("M41Activities: closing slides back up; the box's own fade ends it", () => {
  assert.match(css, /\.core-activity-drop\.is-closing \.core-drop-roll \{ animation: core-drop-up var\(--core-drop-close\) /);
  assert.match(css, /\.core-activity-drop\.is-closing \{ pointer-events: none; animation: core-drop-close var\(--core-drop-close\) /);
  const drop = read("./CoreActivities.tsx");
  assert.match(drop, /event\.animationName === "core-drop-close"/, "a layer's or a row's animation doesn't end the close");
  assert.match(drop, /entering \? " is-opening" : ""/, ".is-opening only while the entrance runs");
});

test("P5: 2.4.0's cards stay: raised gunmetal rows, the focused one lighter", () => {
  assert.match(css, /\.core-activity-drop \.core-activity-row \{ min-height: 5\.25rem;[^}]*background: rgb\(35 40 46 \/ \.92\); \}/);
  assert.match(css, /\.core-activity-drop \.core-activity-row:not\(\.is-new\):is\(\.is-focused, :focus-visible\) \{ background: #2d333a; \}/);
});

test("M5: the drop is in the [motion] probe, opening and closing", () => {
  const drop = read("./CoreActivities.tsx");
  assert.match(drop, /traceMove\("drop", \{ el: panel\.current, what: closing \? "close" : "open" \}\)/);
  const trace = read("../look/motionTrace.ts");
  assert.match(trace, /drop: 620 \}/);
  const sample = measureMove("drop", "home", 0, 0, Array.from({ length: 60 }, (_, i) => 10 + i * 8.33), "open");
  assert.match(moveLine(sample), /^\[motion\] kind=drop page=home what=open press_ms=10 /);
});

test("R3 with the drop open logs a close (3.0.0 logged it as another open, lifted over the drop itself)", () => {
  const shell = read("../controls/shellButtons.ts");
  const close = shell.indexOf('if (action === "r3" && !held && activitiesDropOpen())');
  assert.ok(close > 0);
  assert.ok(close < shell.indexOf("coreLiftNext(base)"), "it closes before anything is lifted");
  assert.match(shell.slice(close, close + 400), /log\(`R3 → Activities closed\$\{done \? "" : ": not now"\}`\);\n    return;/);
  assert.match(shell, /document\.querySelector\("\.core-activity-drop:not\(\.is-closing\)"\)/);
});

test("3.2.0 (tour P5): R3 opens on the press; from Search one press opens and the next closes", () => {
  const shell = read("../controls/shellButtons.ts");
  assert.match(shell, /const early = action === "r3" \|\| action === "l3" && !env\.orbitOpen\(\);/, "4.1.0: R3 and Orbit's L3 act as they go down");
  assert.match(shell, /if \(early\) void act\(action, false, from, press\);/);
  assert.match(shell, /tap: \(\) => \{ if \(!early\) void act\(action, false, from\); \}/, "the release doesn't open it a second time");
  assert.match(shell, /hold: \(\) => \{ press\.held = true; void act\(action, true, early \? whereFrom\(\) : from\); \}/, "a hold still opens all activities");
  const search = shell.indexOf('useStore.getState().overlay === "search"');
  assert.ok(search > 0 && search < shell.indexOf("coreLiftNext(base)"), "Search steps aside before the drop opens");
  assert.match(shell, /activitiesIntent: "open"/);
  assert.match(shell, /activitiesIntent: "close"/);
  const drop = read("./CoreActivities.tsx");
  assert.match(drop, /if \(intent === "open"\) \{ if \(!shown\)/, "an open never closes what is out");
  assert.match(drop, /if \(intent === "close"\) \{ if \(opened\) close\("R3"\); return; \}/);
});

test("P5, final check against the approved board: row text sizes, the gap after the art, the time at the top right", () => {
  const final = css.slice(css.indexOf("/* 3.2.0 (final check against the approved board Tour31Activities"));
  assert.match(final, /\.core-activity-drop \.activity-title \{ font-size: 1\.1875rem; \}/, "19 px titles");
  assert.match(final, /\.core-activity-drop :is\(\.activity-row-detail, \.activity-speed\) \{ font-size: \.9375rem; \}/, "15 px second line");
  assert.match(final, /\.core-activity-drop \.core-activity-row \{ gap: 1rem; \}/, "16 px after the 56 px art");
  assert.match(final, /\.core-activity-drop \.core-activity-row > \.core-activity-when \{ align-self: flex-start;/);
});
