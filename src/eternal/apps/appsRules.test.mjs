import assert from "node:assert/strict";
import test from "node:test";
import { appsIn, firstRowShown, gridStep, isStoreApp, sectionOf, shownSections, togglePin } from "./appsRules.ts";

test("apps land in their section", () => {
  assert.equal(sectionOf({ name: "Netflix" }), "media");
  assert.equal(sectionOf({ name: "YouTube", site: "youtube.com" }), "media");
  assert.equal(sectionOf({ name: "YouTube Music" }), "music");
  assert.equal(sectionOf({ name: "Spotify" }), "music");
  assert.equal(sectionOf({ name: "Discord" }), "chat");
  assert.equal(sectionOf({ name: "Google Chrome" }), "browsers");
  assert.equal(sectionOf({ name: "Microsoft Edge" }), "browsers");
  assert.equal(sectionOf({ name: "Lossless Scaling", tool: true }), "tools");
  assert.equal(sectionOf({ name: "OBS Studio" }), "tools");
  assert.equal(sectionOf({ name: "Some Store App", installDir: "C:\\Program Files\\WindowsApps\\Thing_1.0" }), "store");
  assert.equal(sectionOf({ name: "Knowledge Base" }), null);
  assert.equal(sectionOf({ name: "Outline Editor" }), null);
});

test("store apps are told by their folder", () => {
  assert.equal(isStoreApp({ name: "x", installDir: "C:/Program Files/WindowsApps/x" }), true);
  assert.equal(isStoreApp({ name: "x", installDir: "C:/Program Files/x" }), false);
});

const apps = [
  { id: "a", name: "Netflix", lastPlayed: 10 },
  { id: "b", name: "Spotify", lastPlayed: 30 },
  { id: "c", name: "Plex", lastPlayed: 20 },
  { id: "t", name: "Lossless Scaling", lastPlayed: 50, tool: true },
];

test("Recent is by last used and leaves tools to Tools; Pinned keeps pin order", () => {
  assert.deepEqual(appsIn("recent", apps, []).map((app) => app.id), ["b", "c", "a"]);
  assert.deepEqual(appsIn("media", apps, []).map((app) => app.id), ["c", "a"]);
  assert.deepEqual(appsIn("tools", apps, []).map((app) => app.id), ["t"]);
  assert.deepEqual(appsIn("pinned", apps, ["a", "gone", "b"]).map((app) => app.id), ["a", "b"]);
});

test("only sections with apps show, Recent always", () => {
  assert.deepEqual(shownSections({ media: 2, chat: 0 }), ["recent", "media"]);
  assert.deepEqual(shownSections({}), ["recent"]);
});

test("pins toggle without doubles", () => {
  assert.deepEqual(togglePin(["a"], "b"), ["a", "b"]);
  assert.deepEqual(togglePin(["a", "b"], "a"), ["b"]);
});

test("the grid moves by rows of six and keeps two rows in view (2.5.0)", () => {
  assert.equal(gridStep(0, 9, 6, "right"), 1);
  assert.equal(gridStep(5, 9, 6, "right"), "edge");
  assert.equal(gridStep(4, 9, 6, "down"), 8);
  assert.equal(gridStep(8, 9, 6, "up"), 2);
  assert.equal(gridStep(2, 9, 6, "up"), "edge");
  assert.equal(gridStep(7, 9, 6, "down"), "edge");
  assert.equal(gridStep(0, 0, 6, "down"), "edge");
  assert.equal(firstRowShown(0, 9), 0);
  assert.equal(firstRowShown(8, 9), 0);
  assert.equal(firstRowShown(13, 20), 1);
  assert.equal(firstRowShown(19, 20), 2);
  assert.equal(firstRowShown(2, 20), 0);
});
