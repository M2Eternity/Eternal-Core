// Platform edges (Vonn, 1.2.0 tour, signed off for 1.3.0): no store-coloured edge at rest any more (1.2.0's
// version B drew a thin one on every tile). The focus border takes the platform's colour instead: Steam and
// the other PC stores white, Nintendo red, PlayStation blue, Xbox green, VR purple, Sega a lighter blue, other
// retro consoles orange; Epic and GOG black with a thin grey hairline so it shows on black. Core's short white
// line stays under the focused game (theme.css). Complete games in the Library's Complete tab get the Mastery
// edge, an animated six-stone rainbow (family.css). Aster mode keeps Aster's own focus ring.
// Cover.tsx sets `data-core-family` from coreFamily(...) and draws the `core-family-edge` span (Core hooks).
// 1.4.0 (T13Edges): VR-only games are purple; games where VR is optional keep the white edge with a slow purple
// flicker (still white when animations are off); VR tools like SteamVR get no coloured edge at all.
import type { Game } from "../../types";
import { isTool } from "../utilities";
import { isVrGame, isVrOnlyGame, useVrApps } from "../vr";
import "./family.css";

export type CoreFamily = "pc" | "nintendo" | "playstation" | "xbox" | "vr" | "vr-optional" | "sega" | "retro" | "epic" | "gog" | "tool";

const NINTENDO = /^(nes|fds|snes|sfc|n64|gc|ngc|gamecube|wii|wiiu|gb|gbc|gba|nds|ds|3ds|n3ds|switch|virtual-?boy|famicom|nintendo|pokemon-mini)/i;
const PLAYSTATION = /^(ps[1-5x]?|psp|vita|psvita|playstation|psx)/i;
const SEGA = /^(master-?system|sms|mega-?drive|megadrive|genesis|md|saturn|dreamcast|dc|game-?gear|gg|sega|32x|sg-?1000)/i;
const XBOX = /^(xbox)/i;

/** The platform a console id belongs to. */
export function consoleFamily(platform: string): CoreFamily {
  if (NINTENDO.test(platform)) return "nintendo";
  if (PLAYSTATION.test(platform)) return "playstation";
  if (SEGA.test(platform)) return "sega";
  if (XBOX.test(platform)) return "xbox";
  return "retro";
}

/** The family a tile's focus border is drawn in, or nothing for tiles that aren't games of the library (store pages). */
export function coreFamily(game: Game, storeArtwork = false, vr = isVrGame(game), vrOnly = isVrOnlyGame(game)): CoreFamily | undefined {
  if (storeArtwork) return undefined; // the Steam store is parked for its redesign: its tiles stay as they are
  if (game.emulationPlatform) return consoleFamily(game.emulationPlatform);
  if (isTool(game)) return "tool";
  if (vr) return vrOnly ? "vr" : "vr-optional";
  if (game.source === "xbox") return "xbox";
  if (game.source === "epic") return "epic";
  if (game.source === "gog") return "gog";
  return "pc";
}

/** The same as a hook for Cover.tsx: a tile turns purple once Steam's store says its game supports VR. */
export function useCoreFamily(game: Game, storeArtwork: boolean, isLibraryGame: boolean): CoreFamily | undefined {
  const vr = useVrApps((state) => isVrGame(game, state.ids));
  const only = useVrApps((state) => isVrOnlyGame(game, state.only));
  return isLibraryGame ? coreFamily(game, storeArtwork, vr, only) : undefined;
}
