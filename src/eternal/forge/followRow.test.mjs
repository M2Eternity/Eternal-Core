import assert from "node:assert/strict";
import { test } from "node:test";
import { followRow, uniqueKeys } from "./followRow.ts";

/** Plays what the page does: an effect after each render, and the render its own setFocus causes. */
function page(keys) {
  const state = { keys, focus: 0, was: { key: "", keys: "", focus: 0 } };
  const settle = () => {
    for (let turn = 0; turn < 5; turn += 1) {
      const { now, move } = followRow(state.was, state.keys, state.focus);
      state.was = now;
      if (move === undefined) return;
      state.focus = move;
    }
    assert.fail("the focus never settles");
  };
  settle();
  return { state, press: (by) => { state.focus = Math.max(0, Math.min(state.keys.length - 1, state.focus + by)); settle(); return state.keys[state.focus]; },
    list: (next, focus = state.focus) => { state.keys = next; state.focus = focus; settle(); return state.keys[state.focus]; } };
}

test("down and back up move through the list (God of War: Skip Cutscenes, Widescreen, Texture pack)", () => {
  const forge = page(["patch:skip", "patch:wide", "emulator:"]);
  assert.equal(forge.press(1), "patch:wide");
  assert.equal(forge.press(1), "emulator:");
  assert.equal(forge.press(-1), "patch:wide");
  assert.equal(forge.press(-1), "patch:skip");
});

test("a row added or gone above keeps the focus on its row, and the next press goes on from there", () => {
  const forge = page(["job:1", "mod:a", "mod:b"]);
  forge.press(1);
  assert.equal(forge.list(["job:0", "job:1", "mod:a", "mod:b"]), "mod:a");
  assert.equal(forge.press(1), "mod:b");
  assert.equal(forge.list(["mod:a", "mod:b"]), "mod:b");
  assert.equal(forge.press(-1), "mod:a");
});

test("the focused row gone: the focus stays in place; a list the page put at the top stays at the top", () => {
  const forge = page(["mod:a", "mod:b", "mod:c"]);
  forge.press(1);
  assert.equal(forge.list(["mod:a", "mod:c"]), "mod:c");
  assert.equal(forge.list(["cheat:x", "mod:c"], 0), "cheat:x");
});

test("two choices of one pack are two rows", () => {
  const keys = uniqueKeys(["pack:hd", "choice:hd", "choice:hd", "patch:wide"]);
  assert.equal(new Set(keys).size, 4);
  const forge = page(keys);
  for (const next of keys.slice(1)) assert.equal(forge.press(1), next);
});
