// Core 2.3.0: the controls map (map.ts) keeps his rules (22 Dec): one meaning per button and gesture where a screen can be,
// two hold lengths only, no hold View (but the small pads' L3 stand-in), no B for Home, the flick only on a notice, and
// shortcuts that are always chords (or a back button alone), unique, never a stand-in.
import assert from "node:assert/strict";
import test from "node:test";
import * as map from "./map.ts";

const { MAP, MEANINGS, SCOPES, ALTERNATIVES, scopesOf, buttonsOf } = map;

test("no button, gesture and scope means two things (bar the L2/R2 alternatives)", () => {
  const alternative = (a, b) => ALTERNATIVES.some(([x, y]) => x === a && y === b || x === b && y === a);
  const seen = new Map();
  for (const meaning of MEANINGS) {
    const binding = MAP[meaning];
    for (const button of buttonsOf(binding)) for (const scope of scopesOf(binding)) {
      const key = `${button}|${binding.gesture}|${scope}`;
      const other = seen.get(key);
      assert.ok(!other || alternative(other, meaning), `${key} is both ${other} and ${meaning}`);
      seen.set(key, meaning);
    }
  }
});

test("every meaning has a label and real scopes", () => {
  for (const meaning of MEANINGS) {
    assert.ok(MAP[meaning].label.trim(), meaning);
    for (const scope of scopesOf(MAP[meaning])) assert.ok(SCOPES.includes(scope), `${meaning}: ${scope}`);
  }
});

test("only two hold lengths: 0.6 s and 1 s with a ring", () => {
  assert.deepEqual([...map.HOLD_LENGTHS], [600, 1000]);
  assert.equal(map.HOLD_MS, 600);
  assert.equal(map.CONFIRM_MS, 1000);
  for (const meaning of MEANINGS) {
    const ms = map.holdMsOf(MAP[meaning].gesture);
    assert.ok(ms === 0 || map.HOLD_LENGTHS.includes(ms), `${meaning} holds ${ms} ms`);
  }
});

test("no hold View (Settings is gone from it) and B never means Home", () => {
  for (const meaning of MEANINGS) {
    const binding = MAP[meaning];
    if (binding.button === "view") assert.equal(binding.gesture, "tap", `${meaning} holds View`);
    if (buttonsOf(binding).includes("b")) assert.notEqual(meaning, "home", "B means Home");
  }
  assert.equal(MAP.home.button, "l3");
  assert.equal(MAP.home.gesture, "hold");
  // The one View hold allowed: the small pads' stand-in for hold L3, on pads with no stick click.
  for (const [pad, stands] of Object.entries(map.STAND_INS)) {
    for (const [button, words] of Object.entries(stands)) {
      if (/hold\s*(−|view)/i.test(words)) assert.equal(button, "holdL3", `${pad}: ${button} is a View hold`);
    }
  }
});

test("the flick clears only on a notice; X is options in Activities too", () => {
  assert.deepEqual([...scopesOf(MAP.clear)], ["notice"]);
  assert.equal(MAP.clear.gesture, "flick");
  assert.ok(scopesOf(MAP.options).includes("notice"));
  assert.equal(MAP.options.button, "x");
  assert.equal(MAP.search.button, "y");
  assert.equal(MAP.jarvis.button, "y");
  assert.equal(MAP.jarvis.gesture, "hold");
});

test("meaningOf picks the screen's own alternative, else the list's ends", () => {
  assert.equal(map.meaningOf("lt", "tap", "screen"), "listEnds");
  assert.equal(map.meaningOf("lt", "tap", "screen", (m) => m === "subTabs"), "subTabs");
  assert.equal(map.meaningOf("x", "tap", "notice"), "options");
  assert.equal(map.meaningOf("y", "hold", "screen"), "jarvis");
  assert.equal(map.meaningOf("lb", "tap", "player"), "playerStep");
  assert.equal(map.sideOf("tabs", "rb"), 1);
  assert.equal(map.sideOf("tabs", "lb"), -1);
});

test("shortcut defaults are chords, unique, never a single button, Home or a stand-in", () => {
  const combos = map.SHORTCUT_ACTIONS.flatMap((action) => action.defaultCombo ? [action.defaultCombo] : []);
  assert.equal(new Set(combos).size, combos.length);
  assert.ok(combos.length >= 7);
  for (const combo of combos) {
    assert.equal(map.comboProblem(combo), undefined, combo);
    assert.ok(map.parseCombo(combo).buttons.includes("view"), combo);
  }
  assert.equal(map.comboProblem("x"), "single");
  assert.equal(map.comboProblem("view+home"), "home");
  assert.equal(map.comboProblem("view+up"), "standIn");
  assert.equal(map.comboProblem("r4"), undefined);
  assert.equal(map.comboKey({ buttons: ["x", "view"], gesture: "hold" }), "view+x@hold");
  assert.deepEqual(map.parseCombo("view+down@confirm"), { buttons: ["view", "down"], gesture: "confirm" });
  // Picture in picture and (2.5.0) Mute your mic stay on in games; the rest start off there.
  for (const action of map.SHORTCUT_ACTIONS) assert.equal(action.inGames, action.id === "pip" || action.id === "micMute", action.id);
});

test("2.5.0 defaults: play or pause on View + R1; a tap of View + B mutes the mic (over games too), holding it mutes all sound", () => {
  const defaults = map.defaultShortcuts();
  assert.deepEqual(defaults["view+rb"], { action: "playPause", inGames: false });
  assert.deepEqual(defaults["view+b"], { action: "micMute", inGames: true });
  assert.deepEqual(defaults["view+b@confirm"], { action: "mute", inGames: false });
  assert.equal(map.SHORTCUT_ACTIONS.find((action) => action.id === "playPause").label, "Play or pause");
  assert.equal(map.SHORTCUT_ACTIONS.find((action) => action.id === "micMute").label, "Mute your mic");
  // Never View + L1: RetroArch, DuckStation, PCSX2, PPSSPP and Dolphin load the save state on Select + L1.
  for (const combo of Object.keys(defaults)) assert.ok(!combo.startsWith("view+lb"), combo);
  // View + B is the only mic mute.
  assert.deepEqual(Object.entries(defaults).filter(([, entry]) => entry.action === "micMute").map(([combo]) => combo), ["view+b"]);
  // Q4's set stays: previous/next on the triggers, Screenshot on A, picture in picture on Start.
  assert.equal(defaults["view+lt"].action, "previousTrack");
  assert.equal(defaults["view+rt"].action, "nextTrack");
  assert.equal(defaults["view+a"].action, "screenshot");
  assert.equal(defaults["view+menu"].action, "pip");
  // No default sits on a stand-in (View + left/right are L1/R1 on small pads; View + up is R3), and no two share a slot.
  for (const combo of Object.keys(defaults)) assert.ok(!map.STAND_IN_CHORDS.includes(combo.split("@")[0]), combo);
  const slots = Object.keys(defaults).map(map.comboSlot);
  assert.equal(new Set(slots).size, slots.length);
});

test("the Shortcuts page writes a held shortcut as Hold View + B, beside the tap's View + B", () => {
  assert.equal(map.comboWords("view+b"), "View + B");
  assert.equal(map.comboWords("view+b@confirm"), "Hold View + B");
  assert.equal(map.comboWords("view+a@hold"), "Hold View + A");
  assert.equal(map.comboLogWords("view+b"), "View+B tap");
  assert.equal(map.comboLogWords("view+b@confirm"), "View+B hold");
  assert.equal(map.comboSlot("view+b@hold"), map.comboSlot("view+b@confirm"));
  assert.notEqual(map.comboSlot("view+b"), map.comboSlot("view+b@confirm"));
});

test("a saved table gets the new defaults once, only where their combination and action are free", () => {
  const saved = { "view+x": { action: "lastGame", inGames: false }, "view+lb": { action: "jarvis", inGames: false } };
  assert.deepEqual(map.missingDefaults(saved, 0), { "view+rb": { action: "playPause", inGames: false }, "view+b": { action: "micMute", inGames: true } });
  assert.deepEqual(map.missingDefaults({ "view+y": { action: "micMute", inGames: true } }, 0), { "view+rb": { action: "playPause", inGames: false } });
  assert.deepEqual(map.missingDefaults(saved, map.SHORTCUT_DEFAULT_ROUNDS.length - 1), {});
});

/** His 2.4.0 table as Core saved it (2.4.0's defaults: Mute all sound on the View + B tap). */
const table240 = () => ({
  "view+menu": { action: "pip", inGames: true }, "view+y": { action: "jarvis", inGames: false }, "view+x": { action: "lastGame", inGames: false },
  "view+a": { action: "screenshot", inGames: false }, "view+a@hold": { action: "record", inGames: false }, "view+b": { action: "mute", inGames: false },
  "view+lt": { action: "previousTrack", inGames: false }, "view+rt": { action: "nextTrack", inGames: false },
  "view+down@confirm": { action: "sleep", inGames: false },
});

test("2.5.0 round: the unedited 2.4.0 Mute moves to holding View + B and Mute your mic takes the tap", () => {
  const { table, notes } = map.upgradeShortcuts(table240(), 0);
  assert.deepEqual(table["view+b"], { action: "micMute", inGames: true });
  assert.deepEqual(table["view+b@confirm"], { action: "mute", inGames: false });
  assert.deepEqual(table["view+rb"], { action: "playPause", inGames: false });
  assert.equal(table["view+lb"], undefined);
  assert.ok(notes.includes("moved mute from view+b to view+b@confirm"), notes.join("; "));
  // The rest of his table is as it was.
  for (const combo of ["view+menu", "view+y", "view+x", "view+a", "view+a@hold", "view+lt", "view+rt", "view+down@confirm"]) {
    assert.deepEqual(table[combo], table240()[combo], combo);
  }
});

test("2.5.0 round: View + B he set himself is left alone and nothing goes on it, tap or hold", () => {
  const saved = { ...table240(), "view+b": { action: "lastGame", inGames: true } };
  delete saved["view+x"];
  const { table } = map.upgradeShortcuts(saved, 0);
  assert.deepEqual(table["view+b"], { action: "lastGame", inGames: true });
  assert.equal(table["view+b@confirm"], undefined);
  assert.ok(!Object.values(table).some((entry) => entry.action === "micMute"));
  // His Mute elsewhere: stays where he put it, and the mic takes the free View + B tap.
  const moved = { ...table240(), "view+y": { action: "mute", inGames: false } };
  delete moved["view+b"];
  const after = map.upgradeShortcuts(moved, 0).table;
  assert.deepEqual(after["view+b"], { action: "micMute", inGames: true });
  assert.deepEqual(after["view+y"], { action: "mute", inGames: false });
  assert.equal(after["view+b@confirm"], undefined);
  // A held View + B of his own (0.6 s): Mute can't move there, so the tap stays Mute and the mic isn't added.
  const held = { ...table240(), "view+b@hold": { action: "settings", inGames: false } };
  const kept = map.upgradeShortcuts(held, 0).table;
  assert.deepEqual(kept["view+b"], { action: "mute", inGames: false });
  assert.deepEqual(kept["view+b@hold"], { action: "settings", inGames: false });
  assert.ok(!Object.values(kept).some((entry) => entry.action === "micMute"));
});

test("2.5.0 round: a test build's Mute your mic on View + L1 is taken back; a mic mute he placed elsewhere stays", () => {
  const testBuild = { ...table240(), "view+rb": { action: "playPause", inGames: false }, "view+lb": { action: "micMute", inGames: true } };
  const { table } = map.upgradeShortcuts(testBuild, 1);
  assert.equal(table["view+lb"], undefined);
  assert.deepEqual(table["view+b"], { action: "micMute", inGames: true });
  assert.deepEqual(table["view+b@confirm"], { action: "mute", inGames: false });
  const his = { ...table240(), "view+x": { action: "micMute", inGames: true } };
  const after = map.upgradeShortcuts(his, 1).table;
  assert.deepEqual(after["view+x"], { action: "micMute", inGames: true });
  assert.deepEqual(after["view+b"], { action: "mute", inGames: false }); // nothing moved for a mic mute that isn't added
  // Rounds already done change nothing.
  assert.deepEqual(map.upgradeShortcuts(table240(), map.SHORTCUT_DEFAULT_ROUNDS.length - 1).table, table240());
});

test("music shortcuts are off while one of the five emulators is in front", () => {
  for (const exe of ["C:\\RetroArch\\retroarch.exe", "duckstation-qt-x64-ReleaseLTCG.exe", "pcsx2-qt.exe", "PPSSPPWindows64.exe", "D:/Dolphin/Dolphin.exe"]) {
    assert.ok(map.emulatorOf(exe), exe);
    for (const id of ["previousTrack", "nextTrack", "playPause"]) assert.equal(map.musicShortcutOff(id, exe), map.emulatorOf(exe), `${id} ${exe}`);
    assert.equal(map.musicShortcutOff("micMute", exe), undefined);
    assert.equal(map.musicShortcutOff("screenshot", exe), undefined);
  }
  assert.equal(map.emulatorOf("retroarch.exe"), "RetroArch");
  assert.equal(map.musicShortcutOff("nextTrack", "eldenring.exe"), undefined);
  assert.equal(map.musicShortcutOff("nextTrack", null), undefined);
  // Rust keeps the same five (shortcuts.rs EMULATORS).
  assert.deepEqual(map.EMULATOR_PROGRAMS.map(([start]) => start), ["retroarch", "duckstation", "pcsx2", "ppsspp", "dolphin"]);
});

test("Create alone is capture; Create with another button is a combination and takes no picture", () => {
  assert.equal(map.createJoined(true, []), undefined);
  assert.equal(map.createJoined(true, ["rb"]), "rb");
  assert.equal(map.createJoined(true, ["mic", "home"]), undefined);
  assert.equal(map.createJoined(false, ["rb"]), undefined);
});

test("holding Select talks to Jarvis on Core's screens only, never on N64, GameCube or Wii pads", () => {
  assert.equal(map.SELECT_TALK_MS, map.CONFIRM_MS);
  assert.ok(map.selectTalks("dualsense", "core"));
  assert.ok(map.selectTalks("xbox", "core"));
  assert.ok(!map.selectTalks("xbox", "game"));
  for (const kind of ["n64", "gamecube", "wiimote"]) assert.ok(!map.selectTalks(kind, "core"), kind);
});

test("the repeat guard lets the same shortcut run once per quarter second", () => {
  const guard = map.createRepeatGuard();
  assert.equal(map.SHORTCUT_REPEAT_MS, 250);
  assert.ok(guard("nextTrack", 0));
  assert.ok(!guard("nextTrack", 120));
  assert.ok(!guard("nextTrack", 249));
  assert.ok(guard("previousTrack", 130));
  assert.ok(guard("nextTrack", 300));
});

test("L3 and R3 are kept only by his four exceptions, typing first", () => {
  assert.deepEqual(map.SHELL_BUTTON_KEEPERS.map((keeper) => keeper.scope).sort(), ["boot", "fullScreenVideo", "tester", "textEntry"]);
  assert.equal(map.shellButtonKeeper({}), undefined);
  assert.equal(map.shellButtonKeeper({ tester: true, textEntry: true }), "textEntry");
  assert.equal(map.shellButtonKeeper({ boot: true }), "boot");
  assert.equal(map.KEEPER_WORDS.textEntry, "typing");
});

test("hints come from the map", () => {
  assert.deepEqual(map.hint("options"), ["x", "Options"]);
  assert.deepEqual(map.hint("jarvis"), ["y", "Hold: Jarvis"]);
  assert.deepEqual(map.hint("tabs"), [["lb", "rb"], "Tabs"]);
  assert.deepEqual(map.hint("back", "Close"), ["b", "Close"]);
  assert.equal(map.hint("clear")[0], "r3");
  assert.ok(map.usualHint("x", "Options"));
  assert.ok(!map.usualHint("x", "Share"));
});
