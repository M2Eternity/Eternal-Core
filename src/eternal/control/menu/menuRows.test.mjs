// Core 4.1.0 (M41Menu): one menu for every controller. Every row of the old sheet has its place, and each controller shows only
// what it has.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { OLD_ROWS, rowsFor, stepRow } from "./menuRows.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const pad = (kind, more = {}) => ({ kind, nintendo: ["n64", "gamecube"].includes(kind), ownMap: false, paired: false, ...more });
const KINDS = ["dualsense", "xbox", "steam", "steam2026", "pro3", "arcade", "n64", "gamecube", "wiimote", "guitar", "generic"];

test("every row the old sheet had is in the menu or stays in Settings", () => {
  const all = new Set(KINDS.flatMap((kind) => rowsFor(pad(kind, { paired: true, ownMap: true }))));
  const menu = read("./ControlMenu.tsx"), settings = read("../../devices/controllers.tsx");
  for (const [old, place] of Object.entries(OLD_ROWS)) {
    const [where, row] = place.split(":");
    if (where === "settings") assert.match(settings, new RegExp(`id: "${old}"`), `${old} stays in Settings`);
    else if (row === "options") assert.match(menu, /id: "player"/, old);
    else { assert.ok(all.has(row), `${old} has its row: ${row}`); assert.match(menu, new RegExp(`\\b${row}:`), `${row} is drawn`); }
  }
  // The old sheet's code is gone, not hidden.
  assert.doesNotMatch(settings, /function ControllerPage|function ButtonTest|core-remap-|core-light-bar|core-nintendo-swap|core-wiimote-pointer/);
});

test("each controller shows only what it has", () => {
  assert.deepEqual(rowsFor(pad("steam2026", { paired: true })), ["buttons", "motion", "trackpads", "menus", "feel", "check", "hear", "copy", "unpair"]);
  for (const row of ["light", "touchpad", "mic"]) for (const kind of KINDS) assert.equal(rowsFor(pad(kind)).includes(row), kind === "dualsense", `${row} on ${kind}`);
  assert.ok(rowsFor(pad("pro3", { ownMap: true })).includes("ownmap"));
  assert.ok(!rowsFor(pad("pro3")).includes("ownmap"));
  for (const kind of ["n64", "gamecube", "pro3"]) assert.ok(rowsFor(pad(kind)).includes("ab"), kind);
  assert.ok(!rowsFor(pad("xbox")).includes("ab"));
  for (const kind of ["arcade", "n64"]) assert.ok(!rowsFor(pad(kind)).includes("feel"), `${kind} has no rumble on a PC`);
  const wii = rowsFor(pad("wiimote", { paired: true }));
  for (const row of ["buttons", "motion", "copy", "hear", "unpair"]) assert.ok(!wii.includes(row), `a Wii Remote has no ${row}`);
});

test("the two columns are walked as drawn", () => {
  // Nine rows: five on the left, four on the right.
  assert.equal(stepRow(0, 9, "up", 2), "out");
  assert.equal(stepRow(4, 9, "down", 2), "edge");
  assert.equal(stepRow(0, 9, "right", 2), 5);
  assert.equal(stepRow(4, 9, "right", 2), 8, "the last left row goes to the last right one");
  assert.equal(stepRow(5, 9, "up", 2), "out");
  assert.equal(stepRow(7, 9, "left", 2), 2);
  assert.equal(stepRow(8, 9, "down", 2), "edge");
  assert.equal(stepRow(2, 9, "down", 1), 3);
});
