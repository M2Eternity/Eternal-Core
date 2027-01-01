// Core 4.1.0 (drawing 108): what he has, what he could add, and which game file each needs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { pcVersions, regionsOf, suits } from "./pcRules.ts";

const rom = (name, file, id = name) => ({ id, name, console: "n64", regions: regionsOf(file) });
const none = { games: [], roms: [], server: [], shortcuts: [], offers: [], choices: {} };
const recomp = (sourceId, name) => ({ id: `recomp:${sourceId}`, name, source: "recomp", sourceId, recomp: true });

test("a file's name says its region, in the ways dumps are named", () => {
  assert.deepEqual(regionsOf("D:\\roms\\Star Fox 64 (USA) (Rev 1).z64"), ["us"]);
  assert.deepEqual(regionsOf("Super Mario 64 (E) (M3) [!].z64"), ["eu"]);
  assert.deepEqual(regionsOf("Mario Kart 64 (USA, Europe).zip").sort(), ["eu", "us"]);
  assert.deepEqual(regionsOf("mk64.z64"), []);
  assert.deepEqual([suits(["eu"], "us"), suits(["us"], "us"), suits([], "us"), suits(["eu"], null), suits(["world"], "us")], [false, true, null, true, true]);
});

test("yours: RecompLauncher's, the library's and the Start menu's, one tile for each game", () => {
  const { yours, could } = pcVersions({ ...none, roms: [rom("The Legend of Zelda: Majora's Mask", "mm (USA).z64", "mm")], choices: { mm: "2ship2harkinian" },
    games: [recomp("zelda64recomp", "Zelda 64: Recompiled"), { id: "custom:1", name: "2 Ship 2 Harkinian", source: "custom", sourceId: "C:\\2ship\\2ship.exe", recomp: false }, recomp("lbppc", "LittleBigPlanet 3 (LBPPC)"), { id: "steam:1", name: "Hades", source: "steam", sourceId: "1", recomp: false }],
    shortcuts: [{ word: "Ship of Harkinian", path: "soh.lnk" }] });
  assert.deepEqual(yours.map((tile) => [tile.title, tile.versions.map((version) => version.name), tile.at]),
    [["LittleBigPlanet 3", ["LittleBigPlanet 3 (LBPPC)"], 0], ["Majora's Mask", ["Zelda 64: Recompiled", "2 Ship 2 Harkinian"], 1], ["Ocarina of Time", ["Ship of Harkinian"], 0]]);
  assert.ok(!could.some((item) => /Zelda|Ship/.test(item.version)));
});

test("could add: his own file first, then his server, and the wrong one said plainly", () => {
  const { could } = pcVersions({ ...none, roms: [rom("Star Fox 64", "sf (USA).z64"), rom("Mario Kart 64", "mk64.z64"), rom("Super Mario 64", "sm64 (Europe).z64"), rom("Majora's Mask", "mm (Europe).z64")],
    server: [{ name: "Majora's Mask", console: "n64", regions: ["us"] }, { name: "Super Mario 64", console: "n64", regions: ["eu"] }] });
  const state = Object.fromEntries(could.map((item) => [item.version, [item.file, item.have]]));
  assert.deepEqual(state.Starship, ["fits", null]);
  assert.deepEqual(state.SpaghettiKart, ["unsaid", null]);
  assert.deepEqual(state.sm64coopdx, ["wrong", "eu"]);
  assert.deepEqual(state["Zelda 64: Recompiled"], ["server", "eu"]);
  assert.deepEqual(state["Ship of Harkinian"], ["missing", null]);
  assert.equal(could[0].version, "Starship");
});

test("RecompLauncher's other versions show only for games he has, and promise nothing about the file", () => {
  const offer = (id, name, game) => ({ id, name, game, author: "", about: "", cover: null });
  const { could } = pcVersions({ ...none, roms: [rom("Perfect Dark", "pd (Europe).z64"), rom("Star Fox 64", "sf (USA).z64")], offers: [offer("perfect-dark", "Perfect Dark for PC", "Perfect Dark"), offer("other", "Other", "Not His"), offer("starship", "Starship", "Star Fox 64")] });
  const pd = could.find((item) => item.offer === "perfect-dark");
  assert.deepEqual([pd.file, pd.needs], ["unsaid", null]);
  assert.ok(!could.some((item) => item.offer === "other"));
  assert.equal(could.filter((item) => item.version === "Starship").length, 1);
  assert.equal(could.find((item) => item.version === "Starship").offer, "starship");
});

test("only RecompLauncher: the page's code names no other launcher, and its commands are on the eternal plugin", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  for (const file of ["./ForgeHub.tsx", "./pcData.ts"]) assert.doesNotMatch(read(file), /hydra|kryoto|ascendara/i, file);
  for (const command of ["pc_versions", "pc_version_open"]) {
    assert.match(read("../../../../src-tauri/src/eternal/build_support.rs"), new RegExp(`"${command}"`));
    assert.match(read("../../../../src-tauri/src/eternal/mod.rs"), new RegExp(`pc_versions::${command}`));
  }
});
