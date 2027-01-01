// Core 4.1.0: every item of a card can be reached with up and down.
import assert from "node:assert/strict";
import test from "node:test";
import { nearestOf } from "./hubNearest.ts";

test("the finish card: stars, the line as wide as the card, Done, and back", () => {
  const card = [{ id: "stars", left: 634, top: 486, width: 281, height: 63 }, { id: "line", left: 648, top: 565, width: 624, height: 62 }, { id: "done", left: 648, top: 705, width: 117, height: 66 }];
  assert.equal(nearestOf(card, "stars", "down"), "line");
  assert.equal(nearestOf(card, "line", "down"), "done");
  assert.equal(nearestOf(card, "done", "down"), null);
  assert.equal(nearestOf(card, "done", "up"), "line");
  assert.equal(nearestOf(card, "line", "up"), "stars");
});

test("rows of tiles: down stays in its column, right stays in its row", () => {
  const tiles = [0, 1, 2].flatMap((col) => [0, 1].map((row) => ({ id: `${col}${row}`, left: 100 + col * 580, top: 300 + row * 300, width: 540, height: 190 })));
  assert.equal(nearestOf(tiles, "10", "down"), "11");
  assert.equal(nearestOf(tiles, "00", "right"), "10");
  assert.equal(nearestOf(tiles, null, "down"), "00");
});
