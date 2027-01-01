// Core 4.1.0 (4.0.1 tour, item 40). Run with: node --test src/eternal/media/trailerVisit.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { afterFailure, afterView, STREMIO_VIEW } from "./trailerVisitRules.ts";

test("one failed trailer, and the picture stays until he leaves Stremio", () => {
  const fresh = { failed: false };
  const failed = afterFailure(fresh);
  assert.equal(failed.failed, true);
  assert.equal(afterFailure(failed), failed, "said once");
  assert.equal(afterView(failed, STREMIO_VIEW), failed, "moving about inside Stremio keeps the picture");
  assert.equal(afterView(failed, "home").failed, false, "the next visit tries again");
});

test("the view named here is Stremio's, and every way a trailer fails is told", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(read("../../App.tsx") + read("../../types.ts"), new RegExp(`"${STREMIO_VIEW}"`));
  const player = read("../../views/CinemaExtras.tsx");
  assert.match(player, /leaveNow = [\s\S]{0,420}failed\.current\?\.\(reason\)/);
  assert.match(player, /failed\.current\?\.\("no answer"\)/);
  assert.match(read("../../views/StreamingTab.tsx"), /id=\{artwork && !trailerFailed \? trailer : undefined\}/);
});
