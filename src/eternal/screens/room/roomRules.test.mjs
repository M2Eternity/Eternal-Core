// Core 4.0.0 (room slice, boards M40Light and M40Night). Run with: node --test src/eternal/screens/room/roomRules.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { STALL_MS, eveningPercent, mayWrite, nightOffAt, nightOver, overlayFor, ownSettingHolds, progressKey, roomState, sleepStep, sleepTitle,
  stepToward, targetPercent, timeLeftText, toMonitorValue } from "./roomRules.ts";

const base = { filmOnTv: true, paused: false, filmDark: true, keptPage: false, woke: false, overlay: 0 };

test("a film darkens the monitor; pause brings it back; a kept page stays, dimmed", () => {
  assert.deepEqual(roomState(base), { dark: true, dimmed: false, overlay: 0 });
  assert.deepEqual(roomState({ ...base, paused: true }), { dark: false, dimmed: false, overlay: 0 });
  assert.deepEqual(roomState({ ...base, filmOnTv: false }), { dark: false, dimmed: false, overlay: 0 });
  assert.deepEqual(roomState({ ...base, keptPage: true }), { dark: false, dimmed: true, overlay: 0 });
  assert.deepEqual(roomState({ ...base, filmDark: false }), { dark: false, dimmed: false, overlay: 0 }, "the switch keeps today's film page");
  assert.deepEqual(roomState({ ...base, woke: true }), { dark: false, dimmed: false, overlay: 0 }, "Home twice wakes it");
  assert.equal(roomState({ ...base, filmOnTv: false, asleep: true }).dark, true, "sleep after downloads: dark after its card");
});

test("the evening curve: full in the day, 30% at 9:41 PM, lowest after 3 AM, full again by 9 AM", () => {
  const at = (h, m = 0) => eveningPercent(new Date(2026, 11, 30, h, m));
  assert.equal(at(12), 100);
  assert.equal(at(21, 41), 30);
  assert.equal(at(3), 15);
  assert.equal(at(9), 100);
  for (let h = 9; h < 33; h++) assert.ok(at(h % 24) >= at((h + 1) % 24) || h % 24 >= 7, `never brightens in the evening (${h % 24}h)`);
  assert.equal(targetPercent(30, null), 30, "the evening only when the TV can't be read");
  assert.equal(targetPercent(100, 40), 40, "never brighter than the TV");
  assert.equal(targetPercent(15, 5), 10, "10% at the least");
});

test("small steps, at most every 300 ms, never twice the same value", () => {
  assert.equal(stepToward(100, 30), 99);
  assert.equal(stepToward(31, 30), 30);
  assert.equal(stepToward(30, 30), 30);
  assert.ok(mayWrite(null, 50, 0));
  assert.ok(!mayWrite({ value: 50, at: 0 }, 50, 10_000), "never the same value twice");
  assert.ok(!mayWrite({ value: 50, at: 0 }, 49, 299));
  assert.ok(mayWrite({ value: 50, at: 0 }, 49, 300));
  assert.equal(toMonitorValue(30, 100), 30);
  assert.equal(toMonitorValue(50, 255), 128);
  assert.equal(overlayFor(100), 0);
  assert.ok(overlayFor(30) > 0 && overlayFor(30) <= 0.8, "a dark layer when the monitor won't answer");
});

test("his own setting wins until the next day", () => {
  const evening = new Date(2026, 11, 30, 22).getTime();
  assert.ok(ownSettingHolds(evening, new Date(2026, 11, 31, 2).getTime()), "the same night");
  assert.ok(!ownSettingHolds(evening, new Date(2026, 11, 31, 10).getTime()), "the next day");
  assert.ok(!ownSettingHolds(null, evening));
});

test("night mode turns itself off in the morning", () => {
  const late = new Date(2026, 11, 30, 23).getTime();
  const off = nightOffAt(late);
  assert.equal(new Date(off).getHours(), 9);
  assert.equal(new Date(off).getDate(), 31);
  assert.ok(!nightOver(true, off, new Date(2026, 11, 31, 8, 59).getTime()));
  assert.ok(nightOver(true, off, new Date(2026, 11, 31, 9).getTime()));
  assert.ok(!nightOver(false, off, new Date(2026, 11, 31, 12).getTime()), "already off");
  assert.ok(nightOffAt(new Date(2026, 11, 31, 8).getTime()) - new Date(2026, 11, 31, 8).getTime() > 2 * 3600_000, "turned on at 8 AM: not off an hour later");
});

const row = (id, done, extra = {}) => ({ id, title: id, kind: "install", state: "running", progress: { done, total: 100, unit: "bytes" }, ...extra });

test("sleep after downloads waits for all, gives up after 30 minutes without progress, and any button cancels", () => {
  const armed = { armedAt: 0, lastKey: progressKey([row("a", 10), row("b", 0)]), lastProgressAt: 0 };
  let step = sleepStep(armed, [row("a", 20), row("b", 0)], 60_000, false);
  assert.ok(!step.sleep && step.watch.lastProgressAt === 60_000, "progress keeps it waiting");
  step = sleepStep(step.watch, [row("b", 0)], 120_000, false);
  assert.ok(!step.sleep, "one still to go");
  step = sleepStep(step.watch, [], 130_000, false);
  assert.deepEqual([step.sleep, step.why], [true, "done"]);
  const stuck = sleepStep({ armedAt: 0, lastKey: progressKey([row("b", 5)]), lastProgressAt: 0 }, [row("b", 5)], STALL_MS, false);
  assert.deepEqual([stuck.sleep, stuck.why], [true, "stalled"], "it can't stay on all night");
  const cancelled = sleepStep(armed, [row("a", 10)], 1000, true);
  assert.deepEqual([cancelled.sleep, cancelled.watch], [false, null]);
  assert.ok(!sleepStep(armed, [{ id: "t", title: "Theme", kind: "theme", state: "running" }, row("a", 10)], 1000, false).sleep, "a theme job isn't waited for, but the download is");
});

test("the sleep card's words", () => {
  assert.equal(sleepTitle(2), "Sleeping after 2 downloads");
  assert.equal(timeLeftText(row("a", 0, { speed: 100 / 840 })), "14 min");
  assert.equal(timeLeftText(row("a", 0, { state: "queued" })), "Waiting");
});
