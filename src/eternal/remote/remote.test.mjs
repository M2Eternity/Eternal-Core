// Core 4.1.0 (drawing 113): the remote's buttons, its holds, and what it may never do.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { actionLabel, allowed, choiceOf, firstScene, groupOf, GROUPS, groupWords, mayRun, monitorPress, padPress, stepFor } from "./remoteRules.ts";

const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const event = (button, kind = "press", count = 1, front = "core") => ({ button, kind, count, front });
const t = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, name) => values[name]);

test("every button the listener knows has a place on the page, and no other", () => {
  const rust = read("src-tauri/src/eternal/remote.rs");
  const known = [...rust.match(/pub const BUTTONS:[^=]+= \[([^\]]+)\]/)[1].matchAll(/"([a-z0-9]+)"/g)].map((one) => one[1]);
  assert.deepEqual([...known].sort(), GROUPS.flatMap((group) => [...group.buttons]).sort());
  for (const group of GROUPS) for (const slot of group.slots) for (const id of slot.choices) assert.ok(id === "scene:auto" || actionLabel(id), `${slot.id}: ${id}`);
});

test("a press, a hold that runs, and its end", () => {
  assert.deepEqual(stepFor(event("down"), {}), { action: "pad", way: -1, button: "down", run: "once" });
  assert.equal(stepFor(event("down", "again", 2), {}).run, "start");
  assert.equal(stepFor(event("down", "again", 3), {}), null);
  assert.equal(stepFor(event("down", "release", 5), {}).run, "stop");
  assert.equal(stepFor(event("chup", "again", 2), {}).run, "start");
  assert.equal(stepFor(event("chup", "again", 2), { channelHold: "none" }), null);
  assert.equal(stepFor(event("mute", "again", 2), {}), null); // a held mute is one mute
});

test("OK held is its long press, and two quick presses aren't", () => {
  assert.equal(padPress(stepFor(event("ok"), {})), "a");
  assert.equal(stepFor(event("ok", "again", 2), {}), null);
  assert.equal(stepFor(event("ok", "again", 3), {}).action, "x");
  assert.equal(stepFor(event("ok", "long"), {}).action, "x");
  assert.equal(stepFor(event("home", "twice", 2), {}).action, "screen");
  assert.equal(stepFor(event("home", "long", 3), {}).action, "controlCenter");
});

test("over a game only volume, what's playing, the lights and the TV", () => {
  const may = (button, chosen = {}, screen = "tv") => allowed(stepFor(event(button), chosen), "game", screen);
  for (const button of ["volup", "voldown", "mute", "play", "next", "previous", "one", "two"]) assert.ok(may(button), button);
  for (const button of ["ok", "up", "back", "menu", "home", "chup", "touch1", "touch5"]) assert.ok(!may(button), button);
  // On the monitor its presses go to the monitor's pages, never to the game.
  assert.ok(may("down", {}, "monitor") && !may("touch1", {}, "monitor"));
  const actions = read("src/eternal/remote/actions.ts");
  assert.match(actions, /if \(useRemote\.getState\(\)\.screen === "monitor"\)[\s\S]{0,200}emitTo\("core-dock"/);
  assert.doesNotMatch(read("src-tauri/src/eternal/remote.rs"), /SetForegroundWindow|SendInput|keybd_event|set_focus/);
});

test("never a lock, the garage or the alarm", () => {
  const thing = (id, kind) => ({ id, name: id, kind });
  assert.ok(mayRun(thing("scene.movie_lights", "scene")) && mayRun(thing("light.sofa", "toggle")));
  for (const [id, kind] of [["lock.front", "security"], ["lock.front", "toggle"], ["cover.garage", "toggle"], ["alarm_control_panel.home", "toggle"], ["switch.garage", "toggle"],
    ["scene.away", "show"], ["script.open_door", "scene"], ["light.sofa; lock.front", "toggle"]]) assert.ok(!mayRun(thing(id, kind)), id);
  assert.equal(choiceOf("one", { one: "scene:lock.front" }), "scene:auto");
  assert.equal(choiceOf("one", { one: "scene:light.sofa" }), "scene:light.sofa");
  assert.equal(choiceOf("menu", { menu: "scene:light.sofa" }), "x"); // only the small button reaches the house
  assert.equal(firstScene([thing("lock.a", "security"), thing("scene.day", "scene"), { id: "scene.m", name: "Movie lights", kind: "scene" }]).id, "scene.m");
  assert.equal(firstScene([thing("light.sofa", "toggle")]), undefined);
});

test("the words at the right of a group", () => {
  const group = (id) => GROUPS.find((one) => one.id === id);
  assert.equal(groupWords(group("touch"), {}, t, () => ""), "Stremio, YouTube and 4 more");
  assert.equal(groupWords(group("home"), {}, t, () => ""), "Home, twice for the other screen");
  assert.equal(groupWords(group("volume"), {}, t, () => ""), "The TV's own");
  assert.equal(groupOf("two").id, "small");
  assert.equal(monitorPress("lt"), "l2");
});
