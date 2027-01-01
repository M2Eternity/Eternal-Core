// Core 4.1.0 (his 4.0.1 tour 9 and 34): white on dark and red pictures, near-black on bright ones, and nothing behind the letters.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { luminance, meanLight, pictureSpot, toneFor } from "./barToneRules.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("the tone follows the picture and doesn't flicker near the line", () => {
  assert.equal(toneFor(luminance(224, 49, 74), "light"), "light", "his red picture");
  assert.equal(toneFor(luminance(214, 232, 246), "light"), "ink", "a bright sky");
  assert.equal(toneFor(luminance(30, 20, 16), "ink"), "light");
  assert.equal(toneFor(.32, "ink"), "ink");
  assert.equal(toneFor(.32, "light"), "light");
  assert.equal(toneFor(null, "ink"), "light", "no picture there: white");
});

test("only the part of the picture under that corner counts", () => {
  const screen = { left: 0, top: 0, width: 1920, height: 1080 };
  const spot = { left: 1440, top: 0, width: 480, height: 108 };
  const near = (rect, wanted) => Object.keys(wanted).forEach((key) => assert.ok(Math.abs(rect[key] - wanted[key]) < 1e-9, `${key} ${rect[key]}`));
  near(pictureSpot(spot, screen, { width: 3840, height: 2160 }), { left: .75, top: 0, width: .25, height: .1 });
  // A wider picture kept at its middle is cut at both sides.
  near(pictureSpot(spot, screen, { width: 3840, height: 1080 }), { left: .625, top: 0, width: .125, height: .1 });
  assert.equal(pictureSpot({ left: 0, top: 1200, width: 10, height: 10 }, screen, { width: 1920, height: 1080 }), null);
  // Two by one: black on the left, white on the right.
  const pixels = [0, 0, 0, 255, 255, 255, 255, 255];
  assert.equal(meanLight(pixels, 2, 1, { left: .5, top: 0, width: .5, height: 1 }), 1);
  assert.equal(meanLight(pixels, 2, 1, { left: 0, top: 0, width: .5, height: 1 }), 0);
});

test("no shade or glow behind the bar on Home and a game's page; the change eases", () => {
  const css = read("./bar-tone.css");
  assert.match(css, /:is\(\.bg-home, \.bg-page\) > \.bg-shade \{[^}]*mask-image: linear-gradient\(180deg, transparent 0, transparent 7\.5%/);
  assert.match(css, /\.topbar-clock \{ text-shadow: none; \}/);
  assert.match(css, /\.shell-date \{ filter: none; \}/);
  assert.match(css, /transition: color \.6s/);
});
