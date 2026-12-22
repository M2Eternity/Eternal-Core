// Core 2.5.0 (2.4.0 tour: "no warp if closing suspended game, a different notification would work better").
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { beginQuietClose, closedLogLine, endQuietClose, freedMegabytes, quietClose, useLeaving } from "./quietClose.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("a suspended game closing fully gets no Warp and its card leaves, until the close is over", () => {
  assert.equal(quietClose("steam:2668510"), false);
  beginQuietClose("steam:2668510");
  assert.equal(quietClose("steam:2668510"), true);
  assert.deepEqual(useLeaving.getState().ids, ["steam:2668510"]);
  endQuietClose("steam:2668510");
  assert.equal(quietClose("steam:2668510"), false);
  assert.deepEqual(useLeaving.getState().ids, []);
});

test("the log line says what was freed, in whole megabytes", () => {
  assert.equal(closedLogLine("Red Dead Redemption", 4.7 * 1024 ** 3), "[core] quick resume: closed Red Dead Redemption fully (was suspended, 4813 MB freed)");
  assert.equal(freedMegabytes(0), 0);
  assert.equal(freedMegabytes(Number.NaN), 0);
});

test("Warp skips it, the close says it once under the clock with the cover, and both views draw the card leaving", () => {
  const warp = read("../motion/warp.tsx");
  assert.match(warp, /isRealGame\(gameById\(id\)\) \|\| quietClose\(id\)\) return;\n\s+setClosing/);
  assert.match(warp, /export function beginWarpClose[^\n]*\n[^\n]*quietClose\(id\)/);
  const api = read("./api.ts");
  assert.match(api, /if \(isSuspended\(id\)\) \{\n\s+await closeSuspended\(id\);/);
  assert.ok(api.includes('t("{game} closed · {size} freed", { game: name, size: size(bytes) })'));
  assert.match(api, /notify\([\s\S]{0,200}"good", "system", false, \{ gameId: id \}\)/);
  assert.ok(api.includes("api.log(\"info\", closedLogLine(name, bytes))"));
  assert.ok(read("./QuickResumePage.tsx").includes('core-is-leaving'));
  assert.ok(read("../controlCenter/slot.tsx").includes('core-is-leaving'));
});
