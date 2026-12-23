// Core 2.5.0: the one Store's rules (storeRules.ts): the L2/R2 turn, each store's sections, the deal carousel's picks and
// turns, the stat row, Buy and Get, the after-buy watch's end, Xbox's Owned/Played, and DLC lookups only on screen.
import assert from "node:assert/strict";
import test from "node:test";
import {
  DEAL_TURN_MS, OWNED_AFTER_CLOSE_MS, OWNED_EVERY_MS, SECTIONS, STORES, autoSlide, interleave, onScreen, sectionOr, showingLine,
  steamDealPicks, stepSlide, storeActionFor, storeOr, storeStatCells, turnStore, watchOver, xboxMark,
} from "./storeRules.ts";

test("L2/R2 turn Steam, Xbox, Epic, GOG and round again; EA, Battle.net and Ubisoft stay out", () => {
  assert.deepEqual(STORES, ["steam", "xbox", "epic", "gog"]);
  assert.equal(turnStore("steam", 1), "xbox");
  assert.equal(turnStore("gog", 1), "steam");
  assert.equal(turnStore("steam", -1), "gog");
  assert.equal(storeOr("ea"), "steam");
  assert.equal(storeOr("epic"), "epic");
});

test("each store has its own sections, and a remembered one only if the store has it", () => {
  assert.deepEqual(SECTIONS.steam.map((s) => s.id), ["featured", "deals", "new", "top", "wishlist", "categories"]);
  assert.deepEqual(SECTIONS.xbox.map((s) => s.label), ["Featured", "Game Pass", "Deals"]);
  assert.deepEqual(SECTIONS.epic.map((s) => s.label), ["Free this week", "Not on Steam", "New", "Deals"]);
  assert.deepEqual(SECTIONS.gog.map((s) => s.label), ["Best sellers", "Deals", "Not on Steam"]);
  assert.equal(sectionOr("gog", "free"), "best");
  assert.equal(sectionOr("epic", "deals"), "deals");
  assert.equal(showingLine("xbox", "gamepass", 40), "[core] store: showing xbox/gamepass (40 games)");
});

test("deal of the day: wishlist deals first, then deals rated 7 or better, owned left out, five at most", () => {
  const wish = [{ id: "w1", discount: 20 }, { id: "w2", discount: 60 }, { id: "w3", discount: 0 }, { id: "w4", discount: 90, owned: true }];
  const deals = [{ id: "d1", discount: 75, score: 8 }, { id: "d2", discount: 80, score: 5 }, { id: "w1", discount: 20, score: 9 },
    { id: "d3", discount: 40, score: 7 }, { id: "d4", discount: 30, score: 9 }, { id: "d5", discount: 10, score: 9 }];
  assert.deepEqual(steamDealPicks(wish, deals).map((g) => g.id), ["w2", "w1", "d1", "d3", "d4"]);
  // Nothing well rated on sale: Steam's own first deals, so the hero is never empty.
  assert.deepEqual(steamDealPicks([], [{ id: "a", discount: 10, score: 2 }]).map((g) => g.id), ["a"]);
  assert.deepEqual(interleave([[{ id: "p1" }, { id: "p2" }], [{ id: "d1" }]], 5).map((g) => g.id), ["p1", "d1", "p2"]);
});

test("the carousel steps with Left/Right, stops at its ends, and turns round the five every 8 s", () => {
  assert.equal(stepSlide(0, -1, 5), null);
  assert.equal(stepSlide(4, 1, 5), null);
  assert.equal(stepSlide(2, 1, 5), 3);
  assert.equal(autoSlide(4, 5), 0);
  assert.equal(DEAL_TURN_MS, 8000);
});

test("prices in the stat row: cheapest only when it beats Steam, DLC only when there is some, five at most", () => {
  const cells = storeStatCells({ steam: { price: "$19.99", amount: 19.99 }, cheapest: { price: "$14.49", amount: 14.49, shop: "Fanatical" },
    lowest: "$9.99", dlc: 0, hours: 11.4 });
  assert.deepEqual(cells, [
    { value: "$19.99", label: "Steam" }, { value: "$14.49", label: "Cheapest, Fanatical" }, { value: "$9.99", label: "Lowest ever" },
    { value: "11 h", label: "To beat" }]);
  const dearer = storeStatCells({ steam: { price: "$9.99", amount: 9.99 }, cheapest: { price: "$12.00", amount: 12, shop: "X" }, dlc: 3 });
  assert.deepEqual(dearer.map((c) => c.label), ["Steam", "DLC"]);
  const many = storeStatCells({ steam: { price: "$1", amount: 1, cut: 40 }, cheapest: { price: "$0.50", amount: 0.5, shop: "Y" }, lowest: "$0.40", dlc: 8, hours: 3, userScore: 91 });
  assert.equal(many.length, 5);
  assert.equal(many[0].label, "Steam · −40%");
  assert.deepEqual(storeStatCells({ free: true, steam: { price: "$9", amount: 9 } }).map((c) => c.value), ["Free"]);
});

test("a free game says Get; a priced one Buy", () => {
  assert.equal(storeActionFor({ price: "Free" }), "get");
  assert.equal(storeActionFor({ price: "$9.99" }), "buy");
  assert.equal(storeActionFor({}), "buy");
});

test("after buying, only time ends the watch: 10 s reads, 10 minutes after the window closes", () => {
  assert.equal(OWNED_EVERY_MS, 10_000);
  assert.equal(watchOver(5 * 60_000, 0, null), false); // window still open after 5 minutes
  assert.equal(watchOver(61 * 60_000, 0, null), true);  // an hour with the window never closed
  assert.equal(watchOver(OWNED_AFTER_CLOSE_MS, 0, 1000), false);
  assert.equal(watchOver(OWNED_AFTER_CLOSE_MS + 2000, 0, 1000), true);
});

test("Xbox: Owned only when bought or in the library; history alone reads Played", () => {
  assert.equal(xboxMark({ inLibrary: true, played: false }), "Owned");
  assert.equal(xboxMark({ inLibrary: false, storeSays: "owned", played: true }), "Owned");
  assert.equal(xboxMark({ inLibrary: false, storeSays: "pass", played: true }), "Played");
  assert.equal(xboxMark({ inLibrary: false, played: false }), null);
});

test("DLC lookups ask only for the tiles on screen", () => {
  assert.deepEqual(onScreen(30, 0), [0, 6]);
  assert.deepEqual(onScreen(30, 10), [9, 15]);
  assert.deepEqual(onScreen(30, 29), [24, 30]);
  assert.deepEqual(onScreen(3, 1), [0, 3]);
});
