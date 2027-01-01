// Core 2.4.0: one tile per game on his RomM server, not one per region or revision file.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { chosenVersion, groupKey, groupVersions, regionRank, revisionNumber, sameGameKey, versionLabel } from "./versions.ts";

const source = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const file = (id, name, fileName, extra = {}) => ({ id, console: "nds", name, fileName, ...extra });

test("a game's regions and revisions share one tile, his region first", () => {
  const files = [
    file(1, "Pokemon Black", "Pokemon - Black Version (Germany).nds", { matchId: "igdb:7", regions: ["Germany"] }),
    file(2, "Pokemon Black", "Pokemon - Black Version (Japan).nds", { matchId: "igdb:7", regions: ["Japan"] }),
    file(3, "Pokemon Black", "Pokemon - Black Version (USA, Europe).nds", { matchId: "igdb:7", regions: ["USA", "Europe"] }),
    file(4, "Pokemon Black", "Pokemon - Black Version (USA, Europe) (Rev 1).nds", { matchId: "igdb:7", regions: ["USA", "Europe"], revision: "Rev 1" }),
    file(5, "Hades", "Hades.nds"),
  ];
  const groups = [...groupVersions(files).values()];
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].map((entry) => entry.id), [4, 3, 1, 2]);
  assert.equal(chosenVersion(groups[0], undefined).id, 4);
  assert.equal(chosenVersion(groups[0], 2).id, 2, "his Version choice wins");
  assert.equal(chosenVersion(groups[0], 99).id, 4, "a choice that's gone falls back to the best");
});

test("without a database number, the cleaned title groups them, per console", () => {
  const a = file(1, "Super Mario 64", "Super Mario 64 (USA).z64");
  const b = file(2, "Super Mario 64", "Super Mario 64 (Japan).z64");
  assert.equal(groupKey(a), groupKey(b));
  assert.notEqual(groupKey(a), groupKey({ ...a, console: "n64dd" }));
  assert.notEqual(groupKey({ ...a, matchId: "igdb:1" }), groupKey({ ...b, matchId: "igdb:2" }), "two database numbers are two games");
});

test("regions rank USA, World, Europe, Japan, then the rest", () => {
  assert.equal(regionRank(["USA"]), 0);
  assert.equal(regionRank(["World"]), 1);
  assert.equal(regionRank(["Europe"]), 2);
  assert.equal(regionRank(["Germany"]), 2);
  assert.equal(regionRank(["Japan"]), 3);
  assert.equal(regionRank(["Korea"]), 4);
  assert.equal(regionRank(["Japan", "USA"]), 0);
  assert.equal(regionRank([]), 4);
  assert.equal(revisionNumber("Rev 2"), 2);
  assert.equal(revisionNumber("Rev B"), 2);
  assert.equal(revisionNumber("v1.1"), 1.1);
  assert.equal(revisionNumber(null), 0);
});

test("a copy on this PC is found under the forgiving name", () => {
  assert.equal(sameGameKey("Pokémon Black Version"), sameGameKey("Pokemon - Black (USA)"));
  assert.equal(sameGameKey("The Legend of Zelda (USA)"), sameGameKey("Legend of Zelda, The"), );
});

test("the Version row says which file shows", () => {
  assert.equal(versionLabel(file(1, "A", "A (USA) (Rev 1).nds", { regions: ["USA"], revision: "Rev 1" })), "USA · Rev 1");
  assert.equal(versionLabel(file(1, "A", "A (Proto).nds")), "Proto");
});

test("the Library shows one tile per game and Options lists the others", () => {
  const library = source("./rommLibrary.ts");
  assert.match(library, /for \(const \[key, files\] of groupVersions\(games\)\)/);
  assert.match(library, /export function rommVersionChoice/);
  assert.match(source("../game/options.tsx"), /\.\.\.rommVersionItems\(game\)/);
});

test("Core 4.1.0 (tour item 15): a PS4 update stands inside its game, never as a game of its own", () => {
  const game = { id: 1, console: "ps4", name: "Bloodborne", fileName: "CUSA00207 - Bloodborne.pkg", titleId: "CUSA00207" };
  const update = { id: 2, console: "ps4", name: "Bloodborne", fileName: "Bloodborne Update v1.09.pkg", titleId: "CUSA00207", extra: "update", revision: "1.09" };
  const matched = { ...game, matchId: "igdb:7334" };
  for (const files of [[update, game], [update, matched], [{ ...update, titleId: null }, matched]]) {
    const groups = [...groupVersions(files).values()];
    assert.equal(groups.length, 1);
    assert.deepEqual(groups[0].map((file) => file.id), [1, 2], "the tile is the game's");
    assert.equal(versionLabel(groups[0][1]), "Update 1.09");
  }
  // The number tells two games with one name apart.
  assert.equal(groupVersions([game, { ...update, titleId: "CUSA99999", name: "Other" }]).size, 2);
});
