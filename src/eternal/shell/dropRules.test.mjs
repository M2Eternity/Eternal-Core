// Core 2.4.0 (2.3.0 tour, "Notifications reverted back to poor position"): notices and the volume pill are centred on the
// clock again, and the drop is centred on where the clock was, kept inside the bar.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { centredLeft, dropBox } from "./dropRules.ts";

const clock = { left: 1472, right: 1848, width: 376 }; // 1080p, "3:01 AM Tue, Dec 22 31°F"

test("a notice or the volume pill is centred on the clock", () => {
  assert.equal(centredLeft(1920, 1660, 376), 1472);
  assert.equal(centredLeft(1920, 1660, 300), 1510);
  assert.equal(centredLeft(1920, 1900, 300), 1612, "kept on screen");
});

test("the drop is 600 px, centred on the clock, never past the bar's right margin", () => {
  const box = dropBox(1920, 16, clock);
  assert.equal(box.width, 600);
  assert.equal(box.center, 1660);
  assert.equal(box.left + box.width, 1848, "at the top right its right edge is the clock's");
  const middle = dropBox(1920, 16, { left: 800, right: 1120, width: 320 });
  assert.equal(middle.left, 660, "with room it is centred");
});

test("2.3.0's right-edge alignment of notices is gone", () => {
  const css = readFileSync(new URL("./core-activities.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const last = css.lastIndexOf(".core-notice-drop {");
  assert.match(css.slice(last, css.indexOf("}", last)), /justify-content: center/);
  const drop = readFileSync(new URL("./NoticeDrop.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.ok(!drop.includes("right - width, view.innerWidth"), "no right-edge placement left");
  assert.match(drop, /centredLeft\(/);
});
