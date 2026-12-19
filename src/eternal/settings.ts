// Core's own preferences, kept under settings.aster.eternal (the backend stores `aster` as free JSON,
// so no Rust change is needed). Defaults are Vonn's choices from the 1.0.0 tour (19 Dec 2026).
import { patchAster } from "../aster";
import { useStore } from "../store";

export interface EternalSettings {
  /** Home hero: what shows under the title. */
  homePlaytime?: boolean;
  homeLastPlayed?: boolean;
  homeUserScore?: boolean;
  homeCriticScore?: boolean;
  homeGenres?: boolean;
  homeStore?: boolean;
  homeAchievements?: boolean;
  homeHltb?: boolean;
  /** Pure black canvas (with the starfield once it lands). Off = Aster's near-black dark theme. */
  oled?: boolean;
  /** Slow starfield behind the art, where black shows (Vonn's override of Aster's flat canvas). */
  starfield?: boolean;
  starfieldDensity?: "sparse" | "medium" | "rich";
  /** Start Steam in the background when a Steam Controller connects (it only works through Steam Input). */
  steamControllerStartsSteam?: boolean;
  /** RomM server address, as Vonn enters it (the username and password live in Windows' Credential Manager). */
  rommUrl?: string;
  /** Emulation tab: list the RomM server's games that aren't on this PC (Sort and filter › Show). */
  rommServerGames?: boolean;
  /** Live TV: favourite channels (their keys), shown first in the guide. */
  liveTvFavourites?: string[];
}

export const ETERNAL_DEFAULTS: Required<EternalSettings> = {
  homePlaytime: false,
  homeLastPlayed: false,
  homeUserScore: false,
  homeCriticScore: false,
  homeGenres: false,
  homeStore: false,
  homeAchievements: true,
  homeHltb: true,
  oled: true,
  starfield: true,
  starfieldDensity: "sparse",
  steamControllerStartsSteam: true,
  rommUrl: "",
  rommServerGames: true,
  liveTvFavourites: [],
};

export function eternalSettings(): Required<EternalSettings> {
  return { ...ETERNAL_DEFAULTS, ...(useStore.getState().settings?.aster?.eternal ?? {}) };
}

export function useEternal<K extends keyof EternalSettings>(key: K): Required<EternalSettings>[K] {
  return useStore((s) => s.settings?.aster?.eternal?.[key] ?? ETERNAL_DEFAULTS[key]) as Required<EternalSettings>[K];
}

export function setEternal(change: Partial<EternalSettings>) {
  const current = useStore.getState().settings?.aster?.eternal ?? {};
  return patchAster({ eternal: { ...current, ...change } });
}
