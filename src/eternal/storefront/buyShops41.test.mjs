// Core 4.1.0 (his 4.0.1 tour, item 21). Run with: node --test src/eternal/storefront/buyShops41.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MAIN_SHOPS, PRICES_KEEP_MS, pricesStand, shopsWithoutPrice } from "./storeRules.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("the official shops show even when no price came back", () => {
  assert.deepEqual(shopsWithoutPrice([]), [...MAIN_SHOPS]);
  assert.deepEqual(shopsWithoutPrice([{ shop: "Fanatical" }, { shop: "Newegg" }]), ["Humble", "Green Man Gaming", "GamesPlanet", "GameBillet"], "six in all, none twice");
  assert.deepEqual(shopsWithoutPrice(Array.from({ length: 8 }, (_, at) => ({ shop: `Shop ${at}` }))), [], "enough prices: nothing added");
});

test("each of them is a shop Core can open", () => {
  const homes = read("../../../src-tauri/src/eternal/keyshops.rs");
  for (const shop of MAIN_SHOPS) assert.match(homes, new RegExp(`\\("[a-z]+", "${shop}", "[a-z.]+", "https://`), shop);
});

test("an answer with a failed check is asked again a minute later, a good one half an hour later", () => {
  assert.equal(pricesStand(undefined, 0), false);
  assert.equal(pricesStand({ at: 0, failed: true }, 59_000), true);
  assert.equal(pricesStand({ at: 0, failed: true }, 61_000), false);
  assert.equal(pricesStand({ at: 0, failed: false }, PRICES_KEEP_MS - 1), true);
  assert.equal(pricesStand({ at: 0, failed: false }, PRICES_KEEP_MS), false);
});

test("both services are asked at once, each check leaves a line, and the sheet offers Try again", () => {
  const rust = read("../../../src-tauri/src/eternal/storefront.rs");
  assert.match(rust, /futures::join!\(super::itad::prices\(appid, country\), super::ggdeals::prices\(appid, country\), super::cheapshark::prices\(appid\)\)/);
  assert.match(rust, /\[core:store\] price check for app \{appid\}/);
  const sheet = read("./BuySheet.tsx");
  assert.match(sheet, /case "a": return main && mainFocus === 0 \? buy\(main\) : onAgain \? retry\(\)/);
  assert.match(sheet, /if \(row\.kind === "again"\) return retry\(\);/);
});
