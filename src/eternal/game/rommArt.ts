// Core 1.4.0 (board T13BoxArt: "the artwork picker also searches every game in RomM, on this PC or not"): a RomM
// server tile isn't a library game, so Aster's picker had nothing to save to. Core keeps the cover picked for the
// tile (by console and title), shows it on the tile, and gives it to the game once it installs.
import { api } from "../../api";
import { artKey } from "../romm/rommArt";
import { gamePref, setGamePrefs } from "./prefs";

const keyOf = (platform: string, title: string) => `${platform}|${artKey(title)}`;
let changed: (() => void) | undefined;

/** The tiles redraw when a pick changes (rommLibrary.ts registers its publish). */
export function onPickedRommArt(listener: () => void) { changed = listener; }

export function pickedRommArt(platform: string, title: string): string | undefined {
  return gamePref("rommPickedArt")[keyOf(platform, title)];
}

export async function setPickedRommArt(platform: string, title: string, src: string | null) {
  const all = { ...gamePref("rommPickedArt") };
  if (src) all[keyOf(platform, title)] = src; else delete all[keyOf(platform, title)];
  await setGamePrefs({ rommPickedArt: all });
  changed?.();
}

/** The game installed: the tile's picked cover becomes the library game's own, and the tile's note goes. */
export async function carryPickedRommArt(platform: string, title: string, gameId: string) {
  const src = pickedRommArt(platform, title);
  if (!src) return;
  try {
    await api.setArt(gameId, "cover", src);
    const all = { ...gamePref("rommPickedArt") };
    delete all[keyOf(platform, title)];
    await setGamePrefs({ rommPickedArt: all });
    console.info("[core] romm artwork carried over to", gameId);
  } catch (error) {
    console.warn("[core] romm artwork couldn't be carried over", error);
  }
}
