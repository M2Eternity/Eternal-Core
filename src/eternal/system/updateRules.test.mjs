// Core 3.4.0 (Core's own update notice): one notice per version, held during a game.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { noticePlan, offersPutAside, sleptBetween, SLEPT_GAP_MS } from "./updateRules.ts";

test("a new version shows once, waits during a game, and isn't told twice", () => {
  assert.equal(noticePlan({ version: "3.5.0", toldFor: null, gameRunning: false }), "show");
  assert.equal(noticePlan({ version: "3.5.0", toldFor: null, gameRunning: true }), "hold");
  assert.equal(noticePlan({ version: "3.5.0", toldFor: "3.5.0", gameRunning: false }), "none");
  assert.equal(noticePlan({ version: null, toldFor: null, gameRunning: false }), "none");
  assert.equal(noticePlan({ version: "3.5.1", toldFor: "3.5.0", gameRunning: false }), "show");
});

test("a late tick means the PC slept", () => {
  assert.equal(sleptBetween(0, 60_000), false);
  assert.equal(sleptBetween(0, SLEPT_GAP_MS), true);
});

test("Try this version again shows only when a version was put aside and nothing newer is offered", () => {
  assert.equal(offersPutAside("current", "4.0.0"), true);
  assert.equal(offersPutAside("current", null), false);
  for (const phase of ["idle", "checking", "available", "installing", "installed", "error"]) assert.equal(offersPutAside(phase, "4.0.0"), false, phase);
});

test("the updates window's hook imports leaves only, or the page stops at start", () => {
  const source = readFileSync(new URL("./putAside.ts", import.meta.url), "utf8");
  const from = [...source.matchAll(/^import (?!type )[^;]*? from "([^"]+)";/gm)].map((match) => match[1]);
  assert.deepEqual(from.sort(), ["../../api", "../../asterUpdate", "../../i18n", "./updateRules", "@tauri-apps/api/core", "zustand"].sort());
});
