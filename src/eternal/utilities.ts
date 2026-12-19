// Steam software that isn't a game. Steam installs these like games, so Aster counts them as a game
// running, which blocks updating Core ("Close the game first") and holds Core's game-time behaviour
// while, say, Lossless Scaling sits in the tray. App ids from their Steam store pages.
import type { Game } from "../types";

export const STEAM_UTILITIES: ReadonlySet<number> = new Set([
  993090,  // Lossless Scaling
  431960,  // Wallpaper Engine
  250820,  // SteamVR
  1905180, // OBS Studio
  365670,  // Blender
  382110,  // Virtual Desktop
  629520,  // Soundpad
]);

export const isSteamUtility = (game: Game) => game.source === "steam" && !!game.steamAppId && STEAM_UTILITIES.has(game.steamAppId);
