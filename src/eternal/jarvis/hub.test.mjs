// Core 2.5.0, the Jarvis hub (board T24Jarvis): what the source must keep. Run: node --test src/eternal/jarvis/hub.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const tab = read("./JarvisTab.tsx");
const hub = read("./homeHub.ts");
const talk = read("./talk.ts");
const play = read("./Play.tsx");

test("the hub opens on Today, and Today and Talk always show", () => {
  assert.match(tab, /useState<HubSection>\("today"\)/);
  assert.match(tab, /section === "today" && <TodaySection/);
  assert.match(tab, /section === "talk" && <TalkSection/);
  // A new PC with no games: Play may say it has nothing yet, but the hub itself never returns early.
  assert.ok(!/return <main className="tonight tonight-empty"/.test(tab), "no empty page with no way to talk");
});

test("L1/R1 and X go through the controls map; Play's L2/R2 filters too", () => {
  assert.match(tab, /useMeanings\("screen", \{\s*tabs:/);
  assert.match(play, /subTabs: \(side\)/);
  assert.ok(!/=== "(x|y|menu|view|lb|rb|lt|rt)"/.test(tab + play), "no raw button compares");
});

test("locks, the garage and the alarm only ever ask the phone", () => {
  const security = hub.indexOf('if (entity.kind === "security")');
  const call = hub.indexOf('core<HubEntity>("ha_home_call"');
  assert.ok(security > 0 && call > security, "the security branch comes first and returns");
  assert.match(hub.slice(security, call), /ha_home_confirm/);
});

test("what he says stays on this PC and out of the log", () => {
  assert.match(talk, /localStorage/);
  assert.ok(!/setEternal|api\.log|console\./.test(talk), "Talk is never written to the settings file or a log");
  assert.ok(!/api\.log|console\./.test(hub), "the hub's frontend logs nothing about the house");
});

test("no model is named, and the pill says who answers", () => {
  assert.ok(!/claude|opus|haiku|sonnet|gpt/i.test(tab + hub), "Core names no model");
  assert.match(tab, /statusPill\(configured, last\?\.from\)/);
});
