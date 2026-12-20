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
  /** Aster's own marks and look (its «a», the eye, its Activities pill) instead of Core's. Off by default. */
  asterMode?: boolean;
  /** Orbit: the focused tab opens into a pill with its name. Off = icons only. */
  showTabNames?: boolean;

  /** Vonn's name in the Retro Games Club, as the club's pages show it (no sign-in): marks his row, rank and crowns. */
  clubName?: string;

  /** Settings › Controllers (1.2.0): which buttons the prompts show; "auto" matches the controller in hand. */
  buttonPrompts?: "auto" | "xbox" | "playstation" | "nintendo";
  /** Confirm with the right face button (Nintendo's A) on pads Core reads as Nintendo pads. */
  nintendoSwap?: boolean;
  /** The DualSense light bar: the accent (Core crimson), a fixed colour, or off. */
  lightBar?: "accent" | "cyan" | "purple" | "white" | "off";
  lightBrightness?: "low" | "medium" | "high";
  /** Core reads a Wii Remote on a DolphinBar in mode 4 for moving around (let go while Dolphin runs). */
  wiimote?: boolean;
  /** Keep Steam away from the Wii Remote: the DolphinBar's ids in Steam's controller blacklist. */
  steamIgnoresWiimote?: boolean;
  /** The ids Core itself added to Steam's controller blacklist (the only ones it ever takes out). */
  steamBlacklistAdded?: string[];
  /** Core 1.3.0: per controller ("vendor:product", or "steam-input"), what each physical button does while
   *  moving around Core: button index (standard mapping) → Core action, or "none". Games aren't affected. */
  buttonMaps?: Record<string, Record<string, string>>;
  /** Games that Core scales with Lossless Scaling when their window is in front (game ids). */
  losslessGames?: string[];

  /** Emulation tab: list the RomM server's games that aren't on this PC (Sort and filter › Show). */
  rommServerGames?: boolean;
  /** Live TV: favourite channels (their keys), shown first in the guide. */
  liveTvFavourites?: string[];
  /** Live TV › Sports: pinned teams ("nba:celtics") and leagues ("nba"), whose games come first. */
  liveTvPinnedTeams?: string[];
  liveTvPinnedLeagues?: string[];

  // Core 1.4.0, system (src/eternal/system).
  /** Health: problems also go to Activities (once a day each, never during a game or a stream). */
  healthNotices?: boolean;
  /** Health: the picture and the sound output as they should be (learned the first time, or kept with Y). */
  healthDisplay?: { name: string; width: number; height: number; hz: number; hdr: boolean | null } | null;
  healthSound?: { id: string; name: string } | null;
  /** Health: controllers Core has seen, by name, and when last (ms). */
  healthControllers?: Record<string, number>;
  /** Backup: a folder on the home server (empty = this PC), how many restore points to keep, and what goes in them. */
  backupFolder?: string;
  backupKeep?: number;
  backupSettings?: boolean;
  backupSaves?: boolean;
  backupArtwork?: boolean;
  /** The night of the last update-night save backup (YYYY-MM-DD). */
  backupLastNight?: string;
  /** Home Assistant: its address (the token lives in Credential Manager), what Core shares, what it may ask. */
  haUrl?: string;
  haShare?: Record<"playing" | "music" | "streaming" | "awake" | "controllers", boolean>;
  haAllow?: Record<"movie" | "sleep" | "launch", boolean>;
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
  asterMode: false,
  showTabNames: true,

  clubName: "",

  buttonPrompts: "auto",
  nintendoSwap: false,
  lightBar: "accent",
  lightBrightness: "high",
  wiimote: true,
  steamIgnoresWiimote: false,
  steamBlacklistAdded: [],
  losslessGames: [],
  buttonMaps: {},

  rommServerGames: true,
  liveTvFavourites: [],
  liveTvPinnedTeams: [],
  liveTvPinnedLeagues: [],

  healthNotices: true,
  healthDisplay: null,
  healthSound: null,
  healthControllers: {},
  backupFolder: "",
  backupKeep: 10,
  backupSettings: true,
  backupSaves: true,
  backupArtwork: true,
  backupLastNight: "",
  haUrl: "",
  haShare: { playing: true, music: true, streaming: true, awake: true, controllers: true },
  haAllow: { movie: true, sleep: true, launch: true },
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
