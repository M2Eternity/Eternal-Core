import assert from "node:assert/strict";
import test from "node:test";
import { gameKey, nextService, xboxViews } from "./friendsModel.ts";

const friend = (name, status, game) => ({ key: name, name, status, game, appid: null, avatar: null });
const games = [
  { id: "steam:1", name: "Forza Horizon 5", source: "steam", sourceId: "1" },
  { id: "xbox:f", name: "Forza  Horizon 5™", source: "xbox", sourceId: "f" },
  { id: "xbox:h", name: "Halo", source: "xbox", sourceId: "h", hidden: true },
];

test("an Xbox friend's game is found by its name, first among the Xbox games", () => {
  const [ada, ugo, bea, old] = xboxViews([friend("ada", "online", "Forza Horizon 5"), friend("ugo", "online", "Unknown"), friend("bea", "online", "Halo"),
    friend("old", "offline", "Forza Horizon 5")], games);
  assert.deepEqual([ada.playing, ada.libraryId, ada.title], [true, "xbox:f", "Forza Horizon 5"]);
  assert.deepEqual([ugo.playing, ugo.libraryId, ugo.title], [true, undefined, "Unknown"]);
  // Hidden from the library, its name is not shown either.
  assert.deepEqual([bea.playing, bea.libraryId, bea.title], [true, undefined, ""]);
  assert.deepEqual([old.playing, old.title], [false, ""]);
  assert.equal(gameKey("  DOOM®  Eternal "), "doom eternal");
});

test("the triggers go through the services and stop at the first and the last", () => {
  const services = [{ id: "discord" }, { id: "steam" }, { id: "xbox" }];
  assert.equal(nextService(services, "discord", 1).id, "steam");
  assert.equal(nextService(services, "xbox", -1).id, "steam");
  assert.equal(nextService(services, "discord", -1), undefined);
  assert.equal(nextService(services, "xbox", 1), undefined);
  assert.equal(nextService(services.slice(1), "discord", 1), undefined);
});
