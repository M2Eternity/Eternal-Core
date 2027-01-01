// Core 4.1.0 (drawings 118 and 110): the DualSense without a cable, and the graphics driver's row.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { padPcm, pcmSamples, rowLine, stateWord } from "./micsRules.ts";
import { updateReady, youHave } from "../devices/amdRules.ts";

const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const t = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, name) => values[name]);
const row = { id: "core:pad", name: "DualSense", kind: "dualsense", live: true, silent: false, muted: false, picked: false, entry: "dualsense", wireless: true, taken: null };

test("the DualSense's row says how it is connected and who has it", () => {
  assert.equal(rowLine(row), "Without a cable");
  assert.equal(rowLine({ ...row, wireless: false }), "On its USB cable");
  assert.equal(stateWord(row, false), "In use");
  assert.equal(stateWord({ ...row, live: false, taken: "game" }, false), "A game has it");
  assert.equal(stateWord({ ...row, live: false, taken: "steam" }, true), "Steam has it");
});

test("a sound for the pad's speaker goes there and back unchanged", () => {
  const back = pcmSamples(padPcm(Float32Array.from([0, 0.5, -0.5, 1, -1, 2])));
  assert.deepEqual([...back].map((one) => Math.round(one * 100) / 100), [0, 0.5, -0.5, 1, -1, 1]);
});

test("both switches start off, and nothing of it shows with a stock SDL", () => {
  assert.match(read("src/eternal/settings.ts"), /padMic: false,\s+padSpeaker: false,/);
  const rust = read("src-tauri/src/eternal/pad_talk.rs");
  assert.match(rust, /pub fn candidate\(\)[\s\S]*?now\.shown/);
  assert.match(rust, /let shown = ready\(\) && wireless\(\) && switch\(app, "padMic"\)/);
  assert.match(rust, /if !ready\(\) \|\| !wireless\(\) \|\| !switch\(&app, "padSpeaker"\)/);
  assert.match(read("src-tauri/src/guide.rs"), /SDL_GetRevision[\s\S]{0,260}pad_talk::sdl_loaded/);
  const marker = /MARKER: &str = "([^"]+)"/.exec(rust)[1];
  assert.ok(read("src-tauri/resources/SDL3-core.patch").includes(`SDL_VENDOR_INFO="${marker}"`) && read("scripts/eternal/build_sdl.py").includes(`MARKER = b"${marker}"`));
  // Aster's own two rows stay hidden, and a call never gets the speaker.
  assert.match(read("src/eternal/asterGuards.ts"), /DUALSENSE_CALL_AUDIO: boolean = false/);
  assert.match(read("src-tauri/src/eternal/aster_guards.rs"), /DUALSENSE_SPEAKER_IN_CALLS: bool = false/);
  // The mute covers it too, before any listener gets a sample.
  assert.match(read("src-tauri/src/pad_audio.rs"), /is_muted\(\) \{ frame\.fill\(0\.0\); \}[^\n]*\n\s*for \(_, ear\)/);
});

test("the graphics driver: what he has, and when Update is offered", () => {
  assert.equal(youHave("26.11.1", "11-20-2026", t), "You have 26.11.1, from November");
  assert.equal(youHave("26.11.1", null, t), "You have 26.11.1");
  assert.equal(youHave(null, "11-20-2026", t), "");
  const newest = { source: "amd", version: "26.12.2", upToDate: false, note: null };
  assert.equal(updateReady(newest, false, false), "26.12.2");
  for (const [one, checking, following] of [[newest, true, false], [newest, false, true], [{ ...newest, upToDate: true }, false, false], [{ ...newest, source: "windows-update" }, false, false], [null, false, false]]) assert.equal(updateReady(one, checking, following), null);
  // Core never downloads or runs AMD's installer: it opens AMD's own app.
  assert.doesNotMatch(read("src-tauri/src/eternal/amd_driver.rs"), /-INSTALL|\.download\(|drivers\.amd\.com\/drivers/);
});
