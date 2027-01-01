// Core 4.1.0 (board M41Copy): the monitor's controller page, live.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { mapLines, pressedNow } from "./controllerMap.ts";

const spotOf = (control) => control === "l4" ? null : [10, 20];

test("a press lights its place, and the D-pad's one line when the game gives all four the same name", () => {
  const four = { up: "Gear", down: "Gear", left: "Gear", right: "Gear", a: "Jump" };
  const on = new Set(["a", "up", "dpad"]);
  assert.deepEqual(pressedNow(on, mapLines("xbox", four, spotOf), spotOf).map((press) => press.control), ["a", "dpad"]);
  assert.deepEqual(pressedNow(on, mapLines("xbox", { ...four, up: "Map" }, spotOf), spotOf).map((press) => press.control), ["a", "up"]);
  assert.deepEqual(pressedNow(new Set(["home", "l4"]), [], spotOf), [{ control: "l4", spot: null }], "Home is Core's; a part no picture shows has no place");
});

test("the controller is read only while its page is up and the switch is on, and only changes are sent", () => {
  const feeder = readFileSync(new URL("./dockFeeder.ts", import.meta.url), "utf8");
  assert.match(feeder, /const go = wanted && onPage && !!map && isShown\(\)/);
  assert.match(feeder, /if \(!padTimer \|\| JSON\.stringify\(next\) === JSON\.stringify\(held\)\) return;/);
  assert.match(feeder, /follow\(false\);\r?\n    stopForza\(\);/);
});
