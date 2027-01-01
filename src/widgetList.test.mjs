import assert from "node:assert/strict";
import test from "node:test";
import { CORE_WIDGETS } from "./eternal/controlCenter/ids.ts";
import { DEFAULT_WIDGETS, DEFAULT_WIDGET_ORDER, onlySteamFriends, visibleWidgets, widgetOrderOf, widgetSettingsVersion } from "./widgetList.ts";

const FIRST = ["activity", "weather", "news", "music", "audio", "apps"];
const same = (a, b) => assert.deepEqual([...a].sort(), [...b].sort());

test("a player who never chose has every widget", () => {
  const all = [...DEFAULT_WIDGETS, ...CORE_WIDGETS]; // Core: its own widgets too
  same(visibleWidgets(), all);
  same(all, DEFAULT_WIDGET_ORDER);
});

test("Discord and Steam become Friends, once, if either was on", () => {
  // Core: 6 is the last version with the two (Aster's own count is one less).
  same(visibleWidgets(["weather", "discord", "steamFriends"], 6), ["weather", "friends"]);
  same(visibleWidgets(["weather", "steamFriends"], 6), ["weather", "friends"]);
  same(visibleWidgets(["discord"], 6), ["friends"]);
  same(visibleWidgets(["weather", "news"], 6), ["weather", "news"]);
});

test("what the earlier versions added is still added", () => {
  // Core: versions 3 to 6 are Core's (media, control, screens), so Aster's Lossless and OpenSense steps aren't here.
  const before = [...FIRST, "notifications", "friends"];
  same(visibleWidgets(FIRST, 0), [...before, ...CORE_WIDGETS]);
  same(visibleWidgets([...FIRST, "notifications", "discord"], 2), [...before, ...CORE_WIDGETS]);
  same(visibleWidgets(["weather", "discord"], 3), ["weather", "friends", "media", "control", "screens"]);
  same(visibleWidgets(["weather", "discord"], 4), ["weather", "friends", "control", "screens"]);
  same(visibleWidgets(["weather", "discord"], 5), ["weather", "friends", "screens"]);
  // Turned off in version 6, it stays off.
  same(visibleWidgets([...FIRST, "notifications", "discord", "steamFriends"], 6), before);
  same(visibleWidgets(["weather"], 0), ["weather"]);
});

test("a list of this version is left alone", () => {
  same(visibleWidgets([], widgetSettingsVersion), []);
  same(visibleWidgets(["friends"], widgetSettingsVersion), ["friends"]);
  // Except the two old names, which a backup can bring back.
  same(visibleWidgets(["weather", "discord", "steamFriends"], widgetSettingsVersion), ["weather", "friends"]);
});

test("Friends takes the first of the two places", () => {
  assert.deepEqual(widgetOrderOf(["steamFriends", "weather", "discord", "news"]).slice(0, 3), ["friends", "weather", "news"]);
  assert.deepEqual(widgetOrderOf(["weather", "discord", "news", "steamFriends"]).slice(0, 3), ["weather", "friends", "news"]);
  // Discord was off: its place counts for nothing.
  assert.deepEqual(widgetOrderOf(["discord", "weather", "steamFriends", "news"], ["weather", "steamFriends"]).slice(0, 3), ["weather", "friends", "news"]);
  assert.equal(onlySteamFriends(["steamFriends"]), true);
  assert.equal(onlySteamFriends(["steamFriends", "discord"]) || onlySteamFriends(["friends"]) || onlySteamFriends(undefined), false);
  assert.deepEqual(widgetOrderOf(undefined), DEFAULT_WIDGET_ORDER);
  assert.deepEqual(widgetOrderOf(["gone", "apps"])[0], "apps");
  const all = widgetOrderOf(["opensense", "discord", "steamFriends"]);
  assert.equal(all.length, DEFAULT_WIDGET_ORDER.length);
  assert.equal(new Set(all).size, all.length);
});
