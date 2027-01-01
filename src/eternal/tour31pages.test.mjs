// Core 3.2.0 tour fixes, pages slice: J1 and L1 (the rest have their own tests: music/chip, game/trailerView, keyboard).
// Run with: node --test src/eternal/tour31pages.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const plain = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

test("J1: Talk's pane no longer cuts the focus ring of the card at its top-left", () => {
  const css = plain(read("./jarvis/hub.css"));
  assert.match(css, /\.core-hub-today, \.core-hub-home, \.core-hub-talk \{ overflow: clip; overflow-clip-margin: 1\.5rem; \}/);
  const talk = css.match(/\.core-hub-talk \{[^}]*\}/g).filter((rule) => !rule.includes("position: absolute"));
  for (const rule of talk) assert.doesNotMatch(rule, /overflow: hidden/, rule);
});

test("L1: Other stores' store is picked in Sort and filter (4.1.0), with no row of chips over the covers", () => {
  const library = read("../views/Library.tsx");
  assert.doesNotMatch(library, /core-store-filter/);
  assert.match(library, /<SortSheet\b/);
  assert.match(read("./sorting/SortSheet.tsx"), /store/);
});

test("L2: Epic items that aren't games are left out in Rust, and logged", () => {
  const rust = read("../../src-tauri/src/eternal/epic_steps.rs");
  assert.match(rust, /pub fn epic_item_is_game\(data: &Value\) -> Result<\(\), String>/);
  assert.match(rust, /\[core:epic\] library: left out/);
  assert.match(read("../../src-tauri/src/external_stores.rs"), /crate::eternal::epic_steps::epic_item_is_game\(data\)/);
});
