// Core 2.4.0 (2.3.0 tour): download notices name the game, then say what happened.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { downloadLines } from "./downloadRules.ts";

const names = (id) => ({ "steam:945360": "Among Us" })[id];

test("Core's own download notice: the game over one line", () => {
  assert.deepEqual(downloadLines({ text: "Among Us", category: "installs", media: { gameId: "steam:945360", detail: "Download cancelled" } }, names),
    { title: "Among Us", detail: "Download cancelled" });
});

test("Aster's finished download reads the same way", () => {
  assert.deepEqual(downloadLines({ text: "Download complete", message: { key: "Download complete" }, category: "installs",
    media: { gameId: "steam:945360", detail: "Among Us" } }, names), { title: "Among Us", detail: "Download finished" });
});

test("other notices are left as they are", () => {
  assert.equal(downloadLines({ text: "Hi", category: "system", media: { gameId: "steam:945360" } }, names), null);
  assert.equal(downloadLines({ text: "Steam needs you", category: "installs" }, names), null);
});

test("Steam download notices go through downloadNotice, one wording each, cancel says Download cancelled", () => {
  const source = readFileSync(new URL("../devices/steamInstall.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.ok(!/notify\(t\(lines\[index\]/.test(source), "no alternating sentence notices");
  assert.match(source, /"Download cancelled"/);
  assert.ok(!source.includes("is out of Steam's queue"));
});
