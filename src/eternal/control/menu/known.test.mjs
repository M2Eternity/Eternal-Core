// Core 4.1.0: which controllers Core knows, and which one gets its three steps (M41New, M41Menu).
import assert from "node:assert/strict";
import test from "node:test";
import { firstList, lastUsed, mayAsk, MODELS, padId, seen, waiting, withSetup, WRITE_EVERY } from "./known.ts";

const NOW = Date.UTC(2027, 0, 9, 20);
const pad = (kind, vendor = 1, product = 2, name = kind) => ({ kind, vendor, product, name });
const STEAM = pad("steam2026", 0x28de, 0x1304), DUALSENSE = pad("dualsense", 0x054c, 0x0ce6), OTHER = pad("generic", 0x1234, 0x5678, "Some pad");

test("none of the controllers he had before 4.1.0 asks at its first start", () => {
  const list = firstList({ usedBefore: true, found: ["2dc8:3109", "0e6f:0213|some name"], connected: [OTHER] }, NOW);
  for (const kind of MODELS) assert.equal(waiting(seen(list, [pad(kind)], NOW + 1), [pad(kind)]), null, kind);
  for (const plain of [OTHER, pad("generic", 0x2dc8, 0x3109), pad("generic", 0x0e6f, 0x0213)]) assert.equal(waiting(seen(list, [plain], NOW + 1), [plain]), null);
  // One he buys later still gets its steps, once, by cable and wireless alike.
  const later = pad("generic", 0xabcd, 0x0001);
  const with1 = seen(list, [later], NOW + 1);
  assert.equal(waiting(with1, [later]), later);
  assert.equal(waiting(withSetup(with1, later, NOW), [later]), null);
});

test("on a Core set up afresh the first controller gets its steps", () => {
  const list = seen(firstList({ usedBefore: false, found: [], connected: [] }, NOW), [DUALSENSE], NOW);
  assert.equal(waiting(list, [DUALSENSE]), DUALSENSE);
  assert.equal(waiting(undefined, [DUALSENSE]), null, "nothing asks before the settings are read");
});

test("a cable and its puck are one controller; the remote, the guitar and Steam's stand-in never ask", () => {
  assert.equal(padId(STEAM), padId({ ...STEAM, product: 0x1302 }));
  assert.notEqual(padId(OTHER), padId({ ...OTHER, product: 1 }));
  const odd = [pad("wiimote"), pad("guitar"), pad("generic", 0x28de, 0x11ff)];
  assert.equal(waiting(seen({}, odd, NOW), odd), null);
  assert.equal(padId(pad("generic", 0x28de, 0x11ff)) in seen({}, odd, NOW), false);
});

test("last used is written now and then, not on every look", () => {
  const list = seen({}, [DUALSENSE], NOW);
  assert.equal(seen(list, [DUALSENSE], NOW + 1000), list);
  assert.notEqual(seen(list, [DUALSENSE], NOW + WRITE_EVERY), list);
});

test("the steps never come up over a game, a film, a menu or Setup", () => {
  const free = { games: 0, launching: false, menu: false, video: false, page: false, setUp: true, asleep: false };
  assert.equal(mayAsk(free), true);
  for (const change of [{ games: 1 }, { launching: true }, { menu: true }, { video: true }, { page: true }, { setUp: false }, { asleep: true }])
    assert.equal(mayAsk({ ...free, ...change }), false, JSON.stringify(change));
});

test("when it was last used reads like a person says it", () => {
  const at = new Date(2027, 0, 9, 21).getTime();
  assert.equal(lastUsed(at, at + 1000), "today");
  assert.equal(lastUsed(new Date(2027, 0, 8, 23).getTime(), at), "yesterday");
  assert.equal(lastUsed(new Date(2027, 0, 5).getTime(), at), "Tuesday");
  assert.equal(lastUsed(new Date(2026, 11, 12).getTime(), at), "Dec 12, 2026");
});
