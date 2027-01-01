// Core 4.1.0 (drawing 120): the words, what is asked before a game, and that nothing installs by itself.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canInstall, coverNames, gamesLine, megabytes, playedAnyway, steps, toAsk, trouble, WORDS } from "./partsRules.ts";

const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const t = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, name) => values[name]);
const part = (id, standing, packages = [id], games = []) => ({ id, standing, packages, bytes: 100_275_120, games });

test("every row of Rust's list has its words, and every package of Aster's a row", () => {
  const rust = read("src-tauri/src/eternal/win_parts.rs");
  const ids = [...rust.match(/pub const PARTS:[^=]+= \[([^\]]+)\]/)[1].matchAll(/"(\w+)"/g)].map((one) => one[1]);
  assert.deepEqual(ids.sort(), Object.keys(WORDS).sort());
  const packages = [...read("src-tauri/src/game_tools.rs").matchAll(/Package \{ name: "[^"]+", id: "([^"]+)"/g)].map((one) => one[1]);
  assert.ok(packages.length >= 20);
  for (const id of packages) assert.ok(/^(vc2|vc14|dotnet-)/.test(id) || ids.includes(id), id);
});

test("B leaves the card while an installer works, and the late answer then does nothing", () => {
  const card = read("src/eternal/parts/PartsPage.tsx");
  assert.match(card, /if \(action === "b"\) \{ left\.current = true; onEnd\("no"\); return; \}/);
  assert.match(card, /if \(left\.current\) return;/);
});

test("asked once for each part; Play anyway is remembered for that game", () => {
  const found = [part("directx", "missing"), part("vc", "missing", ["vc2010-x86"]), part("openal", "inPlace", []), part("xna", "notNeeded")];
  assert.deepEqual(toAsk(found, undefined).map((one) => one.id), ["directx", "vc"]);
  const anyway = playedAnyway(undefined, [found[0]]);
  assert.deepEqual(toAsk(found, anyway).map((one) => one.id), ["vc"]);
  assert.deepEqual(toAsk([part("vc", "missing", ["vc2013-x64"])], ["vc2010-x86"]).length, 1); // another year of it is another part
  assert.ok(canInstall(found[3]) && !canInstall(found[2]) && !canInstall(part("vc", "restart")));
});

test("each tick waits for the real thing", () => {
  const state = (progress, done = false) => steps(progress, done).map((step) => step.state);
  const at = (phase, received = 0) => ({ phase, index: 1, count: 1, received, size: 100 });
  assert.deepEqual(state(null), ["waiting", "waiting", "waiting"]);
  assert.deepEqual(state(at("consent")), ["waiting", "waiting", "waiting"]);
  assert.deepEqual(state(at("download", 40)), ["now", "waiting", "waiting"]);
  assert.deepEqual(state(at("download", 100)), ["done", "now", "waiting"]);
  assert.deepEqual(state(at("install")), ["done", "done", "now"]);
  assert.deepEqual(state(at("install"), true), ["done", "done", "done"]);
});

test("plain words", () => {
  assert.equal(megabytes(100_275_120), "96 MB");
  assert.equal(megabytes(0), "");
  assert.equal(gamesLine(["Harbor Lights", "B", "C"], t), "Harbor Lights and 2 more");
  assert.match(trouble("refused", "Microsoft", t).body, /doesn't match what Microsoft published/);
});

test("one press installs one part, after Windows' own prompt, and a refused file never reaches the disk", () => {
  const tools = read("src-tauri/src/game_tools.rs");
  assert.match(tools, /win_parts::asked_for\(package\.id\)/);
  assert.match(tools, /if sha256\(&bytes\) != package\.sha256 \{ return Err\(NOT_VERIFIED\); \}\s*std::fs::write\(file, bytes\)/);
  assert.match(tools, /"runas"/);
  const page = read("src/eternal/parts/PartsPage.tsx");
  assert.equal(page.match(/installParts\(/g).length, 1);
  assert.match(page, /stage === "ask" \? \[\{ label: t\("Install and play"\)/);
});

test("a covered game is counted without its name, and never stands first", () => {
  const names = coverNames(["Aaa", "Harbor Lights"], new Set(["Aaa"]), "A covered game");
  assert.deepEqual(names, ["Harbor Lights", "A covered game"]);
  assert.equal(gamesLine(coverNames(["Aaa"], new Set(["Aaa"]), "A covered game"), t), "A covered game");
});
