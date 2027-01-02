// After Core 4.1.0: what reaches an emulated game. The pieces have their own Rust tests; these are the joins his PC showed missing.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const rust = (path) => readFileSync(new URL(`../../../src-tauri/src/${path}`, import.meta.url), "utf8").replaceAll("\r\n", "\n"); // Windows checks it out with CRLF

test("an emulated game is set up as one, though the remembered library leaves its console out", () => {
  const before = rust("eternal/emu_players.rs").match(/pub\(crate\) fn before\([\s\S]*?\n}\n/)[0];
  assert.ok(before.indexOf("control::with_console(game)") > 0 && before.indexOf("control::with_console(game)") < before.indexOf("emulation_platform.is_none()"));
  const launcher = rust("launcher.rs");
  assert.ok(launcher.indexOf("emu_players::before(game)") < launcher.indexOf("crate::emulators::game_for_launch(app, game)"), "the stand-in first, the emulator's settings after");
  assert.match(rust("eternal/control/passed.rs"), /source_id\.starts_with\("emu-"\)/);
});

test("Home's shortcuts and Core Control both know an emulator in front", () => {
  const guide = rust("guide.rs");
  assert.match(guide, /let over_game = \(gameplay \|\| emulated\) && !panel_open;/);
  assert.match(guide, /control::tick\(now, control_game, /);
});
