// Core 2.2.0: Orbit's tabs move on the Library's curve and time.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { coreEase, glideAt, GLIDE_MS } from "./eternal/shell/orbitGlide.ts";

test("the glide runs 300 ms on cubic-bezier(.16, 1, .3, 1) and lands on a target that moved", () => {
  assert.equal(GLIDE_MS, 300);
  assert.equal(coreEase(0), 0);
  assert.equal(coreEase(1), 1);
  assert.ok(coreEase(.25) > .7, "a fast ease-out: most of the way there in the first quarter");
  for (let x = .05; x < 1; x += .05) assert.ok(coreEase(x) >= coreEase(x - .05), "never goes back");
  assert.equal(glideAt(10, 110, 0), 10);
  assert.equal(glideAt(10, 110, GLIDE_MS), 110);
  assert.equal(glideAt(10, 140, GLIDE_MS + 50), 140);
});

test("the Library's names and Orbit's share the curve", () => {
  const library = readFileSync(new URL("./eternal/shell/shell.css", import.meta.url), "utf8");
  const orbit = readFileSync(new URL("./eternal/shell/orbit.css", import.meta.url), "utf8");
  assert.match(library, /max-width \.3s cubic-bezier\(\.16, 1, \.3, 1\)/);
  assert.match(orbit, /grid-template-columns \.3s cubic-bezier\(\.16, 1, \.3, 1\)/);
  assert.doesNotMatch(library, /section-navigation > \.tab > \.btn-label \{ display: none; \}/);
});
