// Core 4.1.0: what Aster 1.4 brought and Core keeps off stays off and out of the page's bundle (asterGuards.ts).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import * as guards from "./asterGuards.ts";
import { storeHidden } from "./storeSwitchRules.ts";

const src = new URL("../", import.meta.url);
const text = (file) => readFileSync(new URL(file, src), "utf8").replace(/\r\n/g, "\n");
// Aster's own files of Hey Aster: they may import each other, and nothing else may import them.
const own = (file) => file.startsWith("assistant/") || ["dictation.ts", "components/AssistantLayer.tsx", "components/SetupAssistant.tsx"].includes(file);

test("nothing of Core's pages imports Hey Aster, so it stays out of the bundle", () => {
  assert.equal(guards.ASTER_ASSISTANT, false);
  const files = readdirSync(src, { recursive: true }).map((file) => String(file).replace(/\\/g, "/")).filter((file) => /\.tsx?$/.test(file) && !own(file));
  assert.ok(files.length > 500);
  for (const file of files) assert.doesNotMatch(text(file), /(?:from|import\()\s*"(?:\.\.?\/)+(?:assistant\/|dictation"|components\/(?:AssistantLayer|SetupAssistant)"|AssistantLayer"|SetupAssistant")/, file);
  assert.match(text("assistant/session.ts"), /export const order = [^\n]*\n  if \(!ASTER_ASSISTANT\) return Promise\.reject/);
});

test("Hydra, Kryoto and Ascendara are hidden whatever the settings say; RecompLauncher isn't", () => {
  const on = { hydra: true, kryoto: true, ascendara: true, recomp: true };
  for (const id of ["hydra", "kryoto", "ascendara", "hydra:game-1"]) assert.equal(storeHidden(on, id), true, id);
  assert.equal(storeHidden(on, "recomp:zelda"), false);
  const rust = readFileSync(new URL("../src-tauri/src/library/launchers.rs", src), "utf8");
  assert.deepEqual([...guards.ASTER_LAUNCHERS_OFF], [...rust.match(/const SOURCES: \[&str; 3\] = \[([^\]]+)\]/)[1].matchAll(/"(\w+)"/g)].map((match) => match[1]), "Rust leaves the same ones unread");
});

test("Hibernate is its own choice beside Sleep, and Sleep still sleeps", () => {
  assert.equal(guards.HIBERNATE_IN_SLEEPS_PLACE, false);
  assert.match(text("components/ShellPowerConfirmation.tsx"), /: \{ sleep, hibernate, \.\.\.rest \};/, "Sleep first");
  assert.match(text("components/WindowDashboard.tsx"), /\["quit", "sleep", "hibernate", "restart", "shutdown"\]/);
  assert.match(text("components/QuickMenu.tsx"), /mode\?\.hibernates \? \[\{ id: "hibernate"/);
  assert.match(text("shellPower.ts"), /if \(action === "hibernate" \|\| HIBERNATE_IN_SLEEPS_PLACE && action === "sleep"/);
});

test("compression has no row, page or watcher; Home + A and Home + B aren't taught; voices lower nothing at first", () => {
  assert.equal(guards.ASTER_COMPRESSION, false);
  const menu = text("components/GameQuickMenu.tsx");
  assert.match(menu, /\.\.\.\(ASTER_COMPRESSION && [^\n]*property-compress/);
  assert.match(menu, /if \(ASTER_COMPRESSION && page === "compression"\)/);
  assert.match(text("App.tsx"), /if \(!ASTER_COMPRESSION\) return;[^\n]*\n[^\n]*\n\s*void import\("\.\/gameCompression"\)/);
  assert.equal(guards.ASTER_HOME_CHORDS, false);
  assert.match(text("components/PadShortcuts.tsx"), /ASTER_HOME_CHORDS \|\| id !== "assistant" && id !== "close"/);
  assert.equal(guards.VOICE_DUCK_AT_FIRST, false);
  assert.match(text("views/Settings.tsx"), /prefs\?\.voiceDuck \?\? VOICE_DUCK_AT_FIRST/);
});

test("every row of Properties has its section, Core's too", () => {
  const menu = text("components/GameQuickMenu.tsx");
  const sections = menu.slice(menu.indexOf("const SECTIONS = ["), menu.indexOf("] as const;", menu.indexOf("const SECTIONS = [")));
  const placed = new Set([...sections.matchAll(/"([\w-]+)"/g)].map((match) => match[1]));
  const rows = new Set([menu, text("eternal/lossless/lossless.tsx"), text("eternal/game/epicOverlay.tsx")].flatMap((file) => [...file.matchAll(/id: "property-([\w-]+)"/g)].map((match) => match[1])));
  assert.ok(rows.has("core-lossless") && rows.has("epic-overlay"));
  for (const row of rows) assert.ok(placed.has(row), row);
});
