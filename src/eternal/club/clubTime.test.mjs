// Core 4.1.0 (his 4.0.1 tour, item 17): a pick is filed under the month it was made for, wherever this PC's clock is.
// Run with: node --test src/eternal/club/clubTime.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { clubDay, clubMonthEnds, filedAt, namedMonth } from "./clubTime.ts";
import { pastYears } from "./pastYears.ts";

const PLACES = ["America/New_York", "UTC", "Pacific/Auckland", "America/Los_Angeles"];
const placed = (run) => { const was = process.env.TZ; for (const place of PLACES) { process.env.TZ = place; run(place); } if (was === undefined) delete process.env.TZ; else process.env.TZ = was; };
const monthOf = (at) => { const date = new Date(at); return [date.getFullYear(), date.getMonth()]; };
const two = (n) => String(n).padStart(2, "0");

test("each month's first and last hour, in world time, files under that month", () => placed((place) => {
  for (const year of [2026, 2027]) for (let month = 0; month < 12; month++) {
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const day = `${year}-${two(month + 1)}`;
    for (const starts of [`${day}-01T00:00:00Z`, `${day}-01T00:00:00+00:00`, `${day}-01T00:59:59Z`, `${day}-${two(last)}T23:00:00Z`, `${day}-${two(last)}T23:59:59Z`, `${day}-01`,
      String(Date.UTC(year, month, 1) / 1000), String(Date.UTC(year, month + 1, 1) / 1000 - 1)]) {
      assert.deepEqual(monthOf(filedAt({ starts })), [year, month], `${starts} in ${place}`);
    }
  }
}));

test("New Year: January's picks go under 2027, not December 2026", () => placed((place) => {
  const game = (title, starts, period) => ({ title, run: { starts, period } });
  const years = pastYears([game("Paper Tides", "2026-12-01T00:00:00Z", "December 2026"), game("Glass Harbor", "2027-01-01T00:00:00Z", "January 2027"),
    game("Night Ferry", "2026-12-31T19:00:00-05:00", null)], (one) => filedAt(one.run));
  assert.deepEqual(years.map((year) => [year.year, year.games.length]), [["2027", 2], ["2026", 1]], place);
  assert.equal(years[0].months[0], 0, "under January");
  assert.equal(years[1].months[11], 0);
}));

test("the month a pick says it's for wins over its start", () => placed(() => {
  assert.deepEqual(namedMonth("January 2027"), { year: 2027, month: 0 });
  assert.deepEqual(namedMonth("Sept 2026"), { year: 2026, month: 8 });
  for (const other of ["October to December 2026", "Week 52", "Season 2027", "", null]) assert.equal(namedMonth(other), null);
  assert.deepEqual(monthOf(filedAt({ starts: "2026-12-30T12:00:00Z", period: "January 2027" })), [2027, 0], "opened early");
  assert.deepEqual(monthOf(filedAt({ starts: null, period: "January 2027" })), [2027, 0]);
  assert.equal(filedAt({ starts: null }), null);
  assert.equal(filedAt(undefined), null);
}));

test("a run's days read as the club wrote them", () => placed((place) => {
  const last = new Date(clubDay("2027-02-01T00:00:00Z", true) - 1000); // rangeText's own rule: ends at midnight, the day before is the last
  assert.deepEqual([last.getMonth(), last.getDate()], [0, 31], place);
  assert.equal(new Date(clubDay("2027-01-31", true)).getHours(), 23);
  assert.equal(new Date(clubDay("2027-01-01T00:00:00+01:00")).getFullYear(), 2027, "midnight on the day it's written");
  assert.equal(clubDay("soon"), null);
  assert.equal(clubMonthEnds(2026, 11), Date.UTC(2027, 0, 1));
}));

test("Past picks, the hero and the crowns all file the same way", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const tab = read("./ClubTab.tsx");
  assert.match(tab, /const startOf = \(game: PastGame\) => filedAt\(latestRun\(game\)\)/);
  assert.doesNotMatch(tab + read("./data.ts"), /when\((run|a|b|latestRun\(game\)\?|current\?|season\?)\.starts/);
});
