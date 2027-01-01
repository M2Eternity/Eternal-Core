// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { invoke } from "@tauri-apps/api/core";
import { useSyncExternalStore } from "react";
import { coreMarksOn } from "./eternal/shell/marks"; // Core
import type { GameImprovements, TexturePack } from "./emulator";
import type { Game } from "./types";

/*
 * What an emulated game's menu offers besides the usual entries: «Emulation», when its emulator keeps settings
 * per game, and «Enhancements», when there are patches, codes or a Texture Pack for it. Finding out reads the
 * game's file and sometimes a list from the network, so the two tiles came in after the menu was open and moved
 * the others (Andrea, 29 Dec). The answer is asked for while the game is still selected and remembered from one
 * session to the next: the menu opens with its tiles already in place.
 */

type Tiles = { settings: boolean; enhancements: boolean };
type Answer = { texture?: TexturePack; choices?: GameImprovements };

const KEY = "aster.emulatedMenu";
/** How long a game stays selected before it is asked about: running through the covers asks nothing. */
const REST = 180;
/** How long the menu of a game never asked about waits for its first answer. */
const PATIENCE = 200;

const tiles = new Map<string, Tiles>((() => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, number>;
    return Object.entries(saved).map(([id, bits]): [string, Tiles] => [id, { settings: !!(bits & 1), enhancements: !!(bits & 2) }]);
  } catch { return []; }
})());
const answers = new Map<string, Answer>();
const running = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export const isEmulated = (game: Pick<Game, "source" | "sourceId" | "kind">) =>
  game.source === "custom" && game.kind !== "app" && game.sourceId.startsWith("emu-");

function remember(id: string, next: Tiles) {
  const known = tiles.get(id);
  if (known?.settings === next.settings && known.enhancements === next.enhancements) return;
  tiles.set(id, next);
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...tiles].map(([game, { settings, enhancements }]) =>
      [game, (settings ? 1 : 0) + (enhancements ? 2 : 0)]))));
  } catch { /* storage unavailable */ }
}

export const emulatedTiles = (id: string): Tiles => tiles.get(id) ?? { settings: false, enhancements: false };

/** Reads everything about one game. A part that can't be read now keeps what was known of it. */
export function askEmulatedMenu(id: string): Promise<void> {
  const under = running.get(id);
  if (under) return under;
  const work = (async () => {
    const { emulationTexturePack, gameHasImprovements, gameHasTexturePack, gameImprovements } = await import("./emulator");
    const known = answers.get(id);
    const web = !coreMarksOn(); // Core 3.3.0: a game's options read nothing from the web; Forge does when he opens the cheats there
    const [settings, texture, choices] = await Promise.all([
      invoke("emulator_game_settings", { game: id }).then(() => true, () => false).then((has) => {
        // The quick answer doesn't wait for the lists.
        remember(id, { settings: has, enhancements: emulatedTiles(id).enhancements });
        listeners.forEach((listener) => listener());
        return has;
      }),
      web ? emulationTexturePack(id).catch(() => undefined) : undefined,
      web ? gameImprovements(id).catch(() => undefined) : undefined,
    ]);
    const answer: Answer = { texture: texture ?? known?.texture, choices: choices ?? known?.choices };
    answers.set(id, answer);
    const found = gameHasTexturePack(answer.texture) || gameHasImprovements(answer.choices);
    remember(id, { settings, enhancements: found || ((!texture || !choices) && emulatedTiles(id).enhancements) });
    listeners.forEach((listener) => listener());
  })().finally(() => running.delete(id));
  running.set(id, work);
  return work;
}

/** The last answer for a game, followed while its menu is open. */
export const useEmulatedAnswer = (id: string) => useSyncExternalStore(subscribe, () => answers.get(id));

/** What the menu has to wait for before it opens; nothing for a game already known. */
export function emulatedMenuReady(game: Game): Promise<unknown> | undefined {
  if (!isEmulated(game) || tiles.has(game.id)) return;
  return Promise.race([askEmulatedMenu(game.id).catch(() => {}), new Promise((done) => window.setTimeout(done, PATIENCE))]);
}

let resting: number | undefined;
/** Called with the game that has just been selected. */
export function prepareEmulatedMenu(game: Game | undefined) {
  window.clearTimeout(resting);
  if (!game || !isEmulated(game) || tiles.has(game.id)) return;
  resting = window.setTimeout(() => void askEmulatedMenu(game.id).catch(() => {}), REST);
}
