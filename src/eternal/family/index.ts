// Family highlight (Gemini's version B, signed off 19 Dec 2026): every game tile carries a calm edge in its
// store's colour at rest; Core's crimson focus and short white line sit on top of it when focused. The
// little store icon at the tile's bottom right goes (theme.css). Colours live in family.css.
import type { Game } from "../../types";
import "./family.css";

export type CoreFamily = "steam" | "xbox" | "epic" | "gog" | "ubisoft" | "amazon" | "ea" | "battlenet" | "itch" | "local";

/** The family a tile is edged in, or nothing for tiles that aren't games of the library (apps, store pages). */
export function coreFamily(game: Game, storeArtwork = false): CoreFamily | undefined {
  if (storeArtwork) return undefined; // the Steam store is parked for its redesign: its tiles stay as they are
  if (game.emulationPlatform || game.source === "custom") return "local";
  return game.source;
}
