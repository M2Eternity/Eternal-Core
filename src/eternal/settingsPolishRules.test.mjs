// Run with: node --experimental-strip-types --test src/eternal/settingsPolishRules.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { CATEGORY_GROUPS, CATEGORY_LINES, groupCategories } from "./settingsPolishRules.ts";

const settings = readFileSync(new URL("../views/Settings.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const ids = [...settings.slice(settings.indexOf("const CATEGORIES = ["), settings.indexOf("] as const;")).matchAll(/\["(\w+)", "/g)].map((match) => match[1]);

test("every Settings category has a line and a group", () => {
  assert.ok(ids.length >= 14);
  for (const id of ids) {
    assert.ok(CATEGORY_LINES[id], `a line for ${id}`);
    assert.ok(CATEGORY_GROUPS.some(([, list]) => list.includes(id)), `a group for ${id}`);
  }
});

test("lines are short and plain (no em dashes)", () => {
  for (const line of Object.values(CATEGORY_LINES)) {
    assert.ok(line.length <= 32, line);
    assert.ok(!line.includes("\u2014"), line);
  }
});

test("grouping keeps every category once, headings on the first of each group", () => {
  const shown = [["appearance"], ["video"], ["library"], ["music"], ["system"], ["mystery"]];
  const out = groupCategories(shown);
  assert.deepEqual(out.map((entry) => entry.category[0]), ["appearance", "video", "library", "music", "system", "mystery"]);
  assert.deepEqual(out.map((entry) => entry.heading ?? null), ["Core", null, "Games", "Music", "System", null]);
});
