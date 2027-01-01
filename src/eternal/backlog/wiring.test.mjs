// Core 4.1.0: the backlog's commands are in the shell, and its doors stay where they were built.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");

test("every command is listed twice: the handler and the build script", () => {
  for (const name of ["backlog_load", "backlog_save", "journal_days", "pc_versions", "pc_version_open"]) {
    assert.match(read("src-tauri/src/eternal/mod.rs"), new RegExp(`\\b${name}\\b`), name);
    assert.match(read("src-tauri/src/eternal/build_support.rs"), new RegExp(`"${name}"`), name);
  }
});

test("a game's Options hold Backlog and Journal, a show's Options hold Backlog", () => {
  const options = read("src/eternal/game/options.tsx");
  assert.match(options, /id: "core-backlog"/); assert.match(options, /id: "core-journal"/);
  assert.match(read("src/eternal/streams/TitleSheet.tsx"), /id: "backlog"/);
});

test("Mark as complete and finished are one thing", () => assert.match(read("src/eternal/game/complete.ts"), /backlogFromMark\(game, marking\)/));

test("no dashes in what the pages say, and no :has in their styles", () => {
  for (const folder of ["src/eternal/backlog", "src/eternal/forge/hub"]) for (const file of readdirSync(new URL(`../../../${folder}`, import.meta.url))) {
    if (file.includes(".test.")) continue;
    const text = read(`${folder}/${file}`);
    if (file.endsWith(".css")) assert.doesNotMatch(text, /:has\(/, file);
    for (const [, said] of text.matchAll(/\bt\(\s*"([^"]+)"/g)) assert.doesNotMatch(said, /[–—]| - /, `${file}: ${said}`);
  }
});

test("the backlog saves one at a time, so an older save never lands after a newer one", () => {
  const store = readFileSync(new URL("./store.ts", import.meta.url), "utf8");
  assert.match(store, /if \(saving\) \{ timer = window\.setTimeout\(\(\) => void save\(\), 300\); return; \}/);
  assert.match(store, /finally \{ saving = false; \}/);
});
