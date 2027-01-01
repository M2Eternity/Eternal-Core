// Core 4.1.0 (drawing 119): "every row of today must still be there". The rows of both pages before (4.0.1's Game settings and Aster
// 1.4's Properties) are counted, then looked for on the one page after.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CORE_ROW, CORE_SECTIONS, coreSections, openingSection, sectionOf, TWINS, withoutTwins } from "./gameSections.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
/** Core's Game settings as 4.0.1 had it. */
const CORE_BEFORE = ["lossless", "optiscaler", "frame-limit", "frame-room", "four-k", "hdr", "overlay", "power-mode", "aster-vision", "steam-way", "program",
  "launch-options", "skip-launcher", "mouse-on-open", "controller-layout", "emulation", "emulator", "hardcore", "files-move", "files-check", "files-language",
  "files-wiki", "sort-as", "tag"];
/** What 4.1.0 added: two rows into Core Control, and the pinned controller. */
const CORE_NEW = ["controller-sees", "controller-pin", "controller-buttons"];
/** Aster's Properties, read from its own list, so a row a later Aster adds is missed here first. */
const menu = read("../../components/GameQuickMenu.tsx");
const list = menu.slice(menu.indexOf("const SECTIONS = ["), menu.indexOf("] as const;", menu.indexOf("const SECTIONS = [")));
const ASTER_BEFORE = [...list.matchAll(/rows: \[([^\]]*)\]/g)].flatMap(([, rows]) => [...rows.matchAll(/"([^"]+)"/g)].map(([, id]) => "property-" + id));
const before = [...[...CORE_BEFORE, ...CORE_NEW].map((id) => CORE_ROW + id), ...ASTER_BEFORE];

test("every row of today is still there: counted before and after", () => {
  assert.equal(CORE_BEFORE.length, 24);
  assert.equal(ASTER_BEFORE.length, 30);
  const rows = read("./GameSettingsPage.tsx") + read("./fileRows.tsx") + read("../vision/rows.tsx") + read("../mouse/opens.tsx") + read("../emulation/emuFixes.tsx");
  for (const id of [...CORE_BEFORE, ...CORE_NEW]) assert.ok(rows.includes(`id: "${id}"`), `${id} is still made`);
  const placed = CORE_SECTIONS.flatMap((section) => section.rows);
  assert.equal(new Set(placed).size, placed.length, "no row in two sections");
  for (const id of before) assert.ok(placed.includes(id), `${id} has a section`);

  const after = coreSections(before.map((id) => ({ id }))).flatMap((section) => section.rows.map((row) => row.id));
  assert.equal(after.length, before.length - TWINS.length, "only the settings that were on both pages show once");
  const same = new Map(TWINS.flatMap(([a, b]) => [[a, b], [b, a]]));
  for (const id of before) assert.ok(after.includes(id) || after.includes(same.get(id)), `${id} can still be reached`);
});

test("a row nobody placed shows at the end of Play, and only Aster's own row shows where Core has none", () => {
  const made = coreSections([{ id: "property-from-aster-1.5" }, { id: "property-launch-options" }]);
  assert.deepEqual(made.map((section) => section.id), ["play"]);
  assert.deepEqual(made[0].rows.map((row) => row.id), ["property-launch-options", "property-from-aster-1.5"]);
  assert.equal(sectionOf("new"), "play");
  for (const [shown, other] of TWINS) {
    assert.deepEqual(withoutTwins([{ id: other }]).map((row) => row.id), [other]);
    assert.deepEqual(withoutTwins([{ id: other }, { id: shown }]).map((row) => row.id), [shown]);
  }
  // One that can't be used gives its place to the one that can; a launcher switch Aster keeps on can still be turned off.
  assert.deepEqual(withoutTwins([{ id: "core-row-files-move", disabled: true }, { id: "property-move" }]).map((row) => row.id), ["property-move"]);
  assert.equal(withoutTwins([{ id: "core-row-skip-launcher" }, { id: "property-skip-launcher", checked: true }]).length, 2);
});

test("seven sections in the drawing's order, opening where he last was", () => {
  assert.deepEqual(CORE_SECTIONS.map((section) => section.id), ["play", "performance", "picture", "controller", "saves", "mods", "look"]);
  const here = [{ id: "play" }, { id: "performance" }, { id: "look" }];
  assert.equal(openingSection("performance", here), "performance");
  assert.equal(openingSection("controller", here), "play");
  assert.equal(openingSection(null, here), "play");
});

test("the page is Aster's Properties with Core's sections, and Options has one row for it", () => {
  assert.match(menu, /coreSettings\.on \? coreSettings\.sections\(properties, /);
  assert.match(menu, /if \(\(item as CoreItem\)\.core\) return <CoreSettingRow/);
  assert.match(read("./options.tsx"), /run: properties\.run/);
  assert.doesNotMatch(read("./game-settings.css"), /:has\(/);
});
