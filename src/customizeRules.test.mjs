import assert from "node:assert/strict";
import test from "node:test";
import { cycleValue, gridMove } from "./eternal/game/customizeRules.ts";

test("a value button moves to the next choice and wraps", () => {
  assert.equal(cycleValue([20, 40, 50, 60, 80, 100], 40), 50);
  assert.equal(cycleValue([20, 40, 50, 60, 80, 100], 100), 20);
  assert.equal(cycleValue([500, 1000, 1700, 3000, 5000], 1234), 1700);
  assert.equal(cycleValue([], 7), 7);
});

// Artwork: 0, 1, 2 (one to a line). Theme: 3, 4 / 5, 6 (two to a line). Curtain: 7, 8 / 9, 10.
const page = [{ ids: [0, 1, 2], perLine: 1 }, { ids: [3, 4, 5, 6], perLine: 2 }, { ids: [7, 8, 9, 10], perLine: 2 }];

test("the D-pad walks the three columns", () => {
  assert.equal(gridMove(page, 0, "down"), 1);
  assert.equal(gridMove(page, 2, "down"), 2);
  assert.equal(gridMove(page, 0, "up"), 0);
  assert.equal(gridMove(page, 0, "right"), 3);
  assert.equal(gridMove(page, 2, "right"), 5);
  assert.equal(gridMove(page, 3, "right"), 4);
  assert.equal(gridMove(page, 4, "right"), 7);
  assert.equal(gridMove(page, 7, "left"), 4);
  assert.equal(gridMove(page, 3, "left"), 0);
  assert.equal(gridMove(page, 10, "right"), 10);
  assert.equal(gridMove(page, 4, "down"), 6);
});

test("a column with a single tile still takes the focus", () => {
  const empty = [{ ids: [0, 1, 2], perLine: 1 }, { ids: [3], perLine: 1 }, { ids: [4, 5], perLine: 2 }];
  assert.equal(gridMove(empty, 2, "right"), 3);
  assert.equal(gridMove(empty, 3, "right"), 4);
});
