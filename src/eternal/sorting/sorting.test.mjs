// Core 4.1.0 (his 4.0.1 tour 13 and 14, board M41Sort): the jump by letter, year, hours and size, and the new filters.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { dayGroup, groupAt, hoursGroup, jumpGroups, jumpTo, letterOf, LETTERS, runEvery, sizeGroup } from "./jumpRules.ts";
import { activeFilters, filterWord, passes } from "./filterRules.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const GB = 1024 ** 3;

test("names file under their letter, without accents; digits under #", () => {
  assert.equal(letterOf("Élan"), "E");
  assert.equal(letterOf("2048"), "#");
  assert.equal(letterOf("“Quiet” Orbit"), "Q");
  assert.equal(letterOf("東京"), "#");
  assert.equal(LETTERS.length, 27);
});

test("years, months of this year, hours and sizes", () => {
  const now = new Date(2027, 0, 9).getTime();
  assert.equal(dayGroup(new Date(2027, 0, 2).getTime(), now, "Not played"), "January");
  assert.equal(dayGroup(new Date(2019, 3, 2).getTime(), now, "Not played"), "2019");
  assert.equal(dayGroup(null, now, "Not played"), "Not played");
  assert.equal(hoursGroup(15 * 60), "10 to 20 h");
  assert.equal(hoursGroup(20), "Under 1 h");
  assert.equal(hoursGroup(0), "Not played");
  assert.equal(sizeGroup(62 * GB), "50 GB");
  assert.equal(sizeGroup(300 * GB), "Over 100 GB");
  assert.equal(sizeGroup(null), "No size");
});

test("R2 goes to the next letter's first game; L2 to this letter's first, then the one before", () => {
  const groups = jumpGroups([null, "#", "A", "A", "C", "C", "C"], "letters");
  assert.deepEqual(groups, [{ start: 0, label: "#" }, { start: 2, label: "A" }, { start: 4, label: "C" }]);
  assert.equal(groupAt(groups, 3), 1);
  assert.equal(jumpTo(groups, 3, 1), 2);
  assert.equal(jumpTo(groups, 6, -1), 2, "inside C: its first game");
  assert.equal(jumpTo(groups, 4, -1), 1);
  assert.equal(jumpTo(groups, 6, 1), null);
  assert.equal(jumpTo([], 0, 1), null);
});

test("a series kept together doesn't break its letter; installed first starts the letters again", () => {
  assert.deepEqual(jumpGroups(["L", "H", "L", "M"], "letters").map((group) => group.label), ["L", "M"]);
  assert.deepEqual(jumpGroups(["A", "B", "A", "B"], "groups").map((group) => group.label), ["A", "B", "A", "B"]);
  assert.deepEqual(jumpGroups(["Y", "Z", "A", "A"], "letters").map((group) => group.label), ["Y", "Z", "A"]);
});

test("held, the letters run quicker and quicker", () => {
  assert.ok(runEvery(0) > runEvery(5));
  assert.equal(runEvery(50), 55);
});

const look = { hours: (game) => game.hours, pad: (game) => game.pad };
test("each filter, alone and together", () => {
  const game = { source: "steam", installed: true, playtimeMinutes: 0, lastPlayed: null, hours: 12, pad: true };
  assert.ok(passes(game, { source: "steam", beat: "15", pad: true, fresh: true }, look));
  assert.ok(!passes(game, { source: "epic" }, look));
  assert.ok(!passes(game, { beat: "5" }, look));
  assert.ok(!passes({ ...game, hours: undefined }, { beat: "more" }, look), "a length nobody knows is in no group");
  assert.ok(!passes({ ...game, playtimeMinutes: 5 }, { fresh: true }, look));
  assert.ok(!passes({ ...game, pad: false }, { pad: true }, look));
  assert.ok(passes({ ...game, pad: undefined }, { pad: true }, look), "only a known no takes a game out");
  assert.ok(passes({ source: "custom", emulationPlatform: "gc", installed: false }, { source: "console:gc", pad: true }, look));
  assert.ok(!passes({ source: "custom", emulationPlatform: "gc", installed: false }, { here: true }, look));
});

test("the line says what's filtered", () => {
  assert.deepEqual(activeFilters({ beat: "15", fresh: false }), ["beat"]);
  assert.equal(filterWord([]).text, "Everything");
  assert.equal(filterWord(["Under 15 hours"]).text, "Under 15 hours");
  assert.equal(filterWord(["a", "b"]).n, 2);
});

test("Library: L2 and R2 jump, Start opens the one sheet on every page, Other stores changes store in it", () => {
  const library = read("../../views/Library.tsx");
  assert.match(library, /case "lt":\n        case "rt":\n          return coreMarksOn\(\) \? sorting\.jump\(a, repeat\) : false;/);
  assert.doesNotMatch(library, /coreConsoleStart|coreStoreStep|<CoreStoreFilter/);
  const sheet = read("./SortSheet.tsx");
  for (const row of ["Sort by", "Console or store", "Time to beat", "Not started", "Plays with a controller", "Console options"]) assert.ok(sheet.includes(`t("${row}")`), row);
});
