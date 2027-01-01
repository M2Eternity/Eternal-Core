// Run with: node --test src/eternal/emulation/systems33.test.mjs
// Core 3.3.0, board T25Systems: Sega CD, FinalBurn Neo, MS-DOS and ScummVM, and a game both FBNeo and MAME have.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { arcadeTwins, twinKey } from "./arcadeTwins.ts";
import { consoleShortName, consoleTitle, tileName } from "./consoleShort.ts";
import { consoleColors, countLine, lookFits, systemKind } from "./consoleModel.ts";
import { RETROARCH_CORES } from "./coreSetupRules.ts";
import { PS4_WAITS, actionLabel, stateLabel } from "./readinessRules.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const FOUR = ["sega-cd", "fbneo", "dos", "scummvm"];
const game = (id, name, emulationPlatform, more = {}) => ({ id, name, emulationPlatform, installed: true, ...more });

test("a game in both FinalBurn Neo and MAME shows once", () => {
  const games = [game("m1", "Metal Slug", "arcade"), game("f1", "metal  slug", "fbneo"), game("m2", "Pac-Man", "arcade"), game("f2", "1942", "fbneo"),
    game("s", "Metal Slug", "ps1"), game("f3", "Metal Slug (bootleg)", "fbneo")];
  const { hidden, twins } = arcadeTwins(games, {});
  assert.deepEqual([...hidden], ["f1"], "MAME when nothing else tells them apart; another version keeps its tile");
  assert.equal(twins.get("m1").other.id, "f1");
  assert.equal(twins.has("m2"), false);
  // His pick wins, then the one on this PC, then the one he played last.
  assert.deepEqual([...arcadeTwins(games, { [twinKey("Metal Slug")]: "fbneo" }).hidden], ["m1"]);
  assert.deepEqual([...arcadeTwins([game("romm:1", "R-Type", "arcade", { installed: false }), game("f", "R-Type", "fbneo")], {}).hidden], ["romm:1"]);
  assert.deepEqual([...arcadeTwins([game("m", "R-Type", "arcade", { lastPlayed: 5 }), game("f", "R-Type", "fbneo", { lastPlayed: 9 })], {}).hidden], ["m"]);
});

test("the four systems have their names, colours, core, mark and hover colour", () => {
  assert.deepEqual(FOUR.map((id) => consoleShortName(id, "x")), ["Sega CD", "FinalBurn Neo", "MS-DOS", "ScummVM"]);
  assert.deepEqual(FOUR.map(tileName), ["CD", "Neo", "DOS", "Scumm"]);
  assert.equal(tileName("snes"), null);
  assert.equal(consoleTitle("sega-cd", "SEGA CD", "SEGA CD"), "Sega CD");
  assert.equal(consoleTitle("fbneo", "Arcade (FinalBurn Neo)", "x"), "FinalBurn Neo");
  assert.deepEqual(FOUR.map(systemKind), ["RetroArch", "Arcade", "RetroArch", "Point and click"]);
  assert.equal(countLine(0, 14), "14 games on this PC");
  const marks = read("./systemMarks.tsx");
  for (const id of FOUR) {
    assert.ok(RETROARCH_CORES[id]?.core, id);
    assert.notDeepEqual(consoleColors(id), consoleColors("nothing"), id);
    assert.match(marks, new RegExp(`"?${id}"?: <`), id);
  }
  assert.ok(lookFits("sega-cd", "tube") && !lookFits("dos", "tube"));
  // Sega's blue, and orange for the other retro systems (family/index.ts).
  const family = read("../family/index.ts");
  const pattern = (name) => new RegExp(family.match(new RegExp(`const ${name} = /(.+)/i;`))[1], "i");
  assert.match("sega-cd", pattern("SEGA"));
  for (const id of FOUR.slice(1)) assert.doesNotMatch(family, new RegExp(`"${id}"`), `${id} falls to the other retro systems' orange`);
});

test("RomM's platforms, the box library and the BIOS row know them", () => {
  const boxart = read("../../../src-tauri/src/eternal/boxart.rs");
  for (const id of FOUR) assert.match(boxart, new RegExp(`"${id}" => "`), id);
  const romm = read("../../../src-tauri/src/eternal/romm.rs");
  assert.match(romm, /neogeoaes/);
  assert.match(romm, /!\(windows && console\.id == "dos"\)/, "RomM's PC platform is Windows games");
  assert.match(read("../../../src-tauri/src/eternal/aster_guards.rs"), /pub const WEB_BIOS_DOWNLOAD: bool = false;/);
});

test("Core 4.1.0 (tour item 15): every console has a name, a mark for its tab and its bar, and a colour", () => {
  const catalog = read("../../../src-tauri/src/emulation_catalog.rs");
  const consoles = [...catalog.slice(catalog.indexOf("CONSOLES")).matchAll(/^\s+id: "([a-z0-9-]+)",\n\s+name: "([^"]+)"/gm)].map((match) => match[1]).filter((id) => !id.startsWith("fixture"));
  assert.ok(consoles.length >= 28 && consoles.includes("ps4"), consoles.join(" "));
  const mark = read("../../components/EmulationConsoleMark.tsx"), drawn = read("./systemMarks.tsx");
  const names = mark.slice(mark.indexOf("const consoleNames"), mark.indexOf("} as const")), ratios = mark.slice(mark.indexOf("const extendedAspect"), mark.indexOf("export const hasExtendedConsoleLogo"));
  const marks = (file) => existsSync(new URL(`../../../public/emulation-console-marks/${file}`, import.meta.url));
  const says = (text, id) => new RegExp(`(^|[\\s{,])"?${id}"?: `, "m").test(text);
  for (const id of consoles) {
    assert.ok(says(names, id), `${id} has its name`);
    assert.ok(says(ratios, id) && marks(`extended/${id}.svg`), `${id} has its wide mark`);
    assert.ok(says(drawn, id) || marks(`launchbox/${id}.png`), `${id} has its picture`);
    assert.notDeepEqual(consoleColors(id), consoleColors("nothing"), `${id} has its colour`);
    assert.ok(consoleShortName(id, "").length > 1, `${id} has its short name`);
  }
});

test("Core 4.1.0 (tour item 15): PS4 says plainly that it waits for his own PS4's files", () => {
  assert.equal(stateLabel("bios", "ps4"), "Waiting for your PS4's files");
  assert.equal(stateLabel("bios", "ps2"), "BIOS missing");
  assert.equal(actionLabel("bios", true, "ps4"), "What to add", "RomM never has them");
  assert.match(read("./consolePage.tsx"), /ps4Waits\(readiness\) \? t\(PS4_WAITS\)/);
  assert.ok(!PS4_WAITS.includes("BIOS"));
});
