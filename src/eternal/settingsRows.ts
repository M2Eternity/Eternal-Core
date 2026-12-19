// Core's changes to Aster's Settings rows, applied in one place (views/Settings.tsx calls coreSettingsRows
// on the rows of the open section). Adds OLED black, the starfield and Home info to Appearance and a YouTube Music sign-in to
// Accounts, and hides Spotify everywhere (Vonn: YouTube Music is the music service).
import { t } from "../i18n";
import { useServiceLinks } from "../serviceLinks";
import { eternalSettings, setEternal, type EternalSettings } from "./settings";
import { useCoreSecrets } from "./coreApi";
import { downloadRommPlatform, useRomm } from "./romm";
import { shellLookRows, shellTabRows } from "./shell/settingsRows";

import { coreDeviceRows } from "./devices/controllers";

type CoreRow =
  | { kind: "toggle"; id: string; label: string; detail?: string; value: boolean; set: (value: boolean) => void }
  | { kind: "button"; id: string; label: string; detail?: string; value?: string; icon?: "youtubeMusic"; run: () => void;
      choices?: { selected: string; options: { id: string; label: string }[]; choose: (value: string) => void } }
  | { kind: "group"; label: string };

type AnyRow = { kind: string; id?: string; label?: string };

import { SPOTIFY_HIDDEN } from "./services";
export { SPOTIFY_HIDDEN };
const SPOTIFY_ROW = /^(acc-spotify|spotify-)/;

const HOME_INFO: [keyof EternalSettings, string][] = [
  ["homeHltb", "Time to beat"],
  ["homeAchievements", "Achievements"],
  ["homePlaytime", "Time played"],
  ["homeLastPlayed", "Last played"],
  ["homeCriticScore", "Critic score"],
  ["homeUserScore", "User score"],
  ["homeGenres", "Genres"],
  ["homeStore", "Store icon and name"],
];

const DENSITIES = [["sparse", "Sparse"], ["medium", "Medium"], ["rich", "Rich"]] as const;

function appearanceRows(): CoreRow[] {
  const prefs = eternalSettings();
  return [
    { kind: "toggle", id: "core-oled", label: t("OLED black"), detail: t("A pure black background, best on OLED screens."), value: prefs.oled,
      set: (oled) => void setEternal({ oled }) },
    { kind: "toggle", id: "core-starfield", label: t("Starfield"), detail: t("Slow stars where the background is black. They hold still while a game or video plays."),
      value: prefs.starfield, set: (starfield) => void setEternal({ starfield }) },
    ...(prefs.starfield ? [{ kind: "button", id: "core-starfield-density", label: t("Starfield density"), run: () => {}, choices: {
      selected: prefs.starfieldDensity,
      options: DENSITIES.map(([id, label]) => ({ id, label: t(label) })),
      choose: (value: string) => { if (DENSITIES.some(([id]) => id === value)) void setEternal({ starfieldDensity: value as EternalSettings["starfieldDensity"] }); },
    } } satisfies CoreRow] : []),
    { kind: "group", label: t("Home info") },
    ...HOME_INFO.map(([key, label]): CoreRow => ({ kind: "toggle", id: "core-" + key, label: t(label), value: prefs[key] as boolean,
      set: (value) => void setEternal({ [key]: value }) })),
  ];
}

function rommRows(setFlow: (flow: string) => void): CoreRow[] {
  const secrets = useCoreSecrets.getState().set;
  const url = eternalSettings().rommUrl;
  const { platforms, error, progress } = useRomm.getState();
  const signedIn = !!url && secrets.includes("romm-username") && secrets.includes("romm-password");
  const playable = platforms.filter((platform) => platform.console);
  const rows: CoreRow[] = [
    { kind: "group", label: "RomM" },
    { kind: "button", id: "core-romm-url", label: t("Server address"), value: url || undefined, detail: url ? undefined : t("Your RomM server"), run: () => setFlow("core:romm-url") },
    { kind: "button", id: "core-romm-username", label: t("Username"), value: secrets.includes("romm-username") ? t("Saved") : undefined, run: () => setFlow("core:romm-username") },
    { kind: "button", id: "core-romm-password", label: t("Password"), value: secrets.includes("romm-password") ? t("Saved") : undefined, run: () => setFlow("core:romm-password") },
  ];
  if (signedIn && error) rows.push({ kind: "button", id: "core-romm-status", label: t("Connection"), value: error, run: () => {} });
  if (signedIn && playable.length) rows.push({
    kind: "button", id: "core-romm-download", label: t("Download a console's games"),
    detail: progress?.running ? t("{done} of {total}", { done: String(progress.done), total: String(progress.total) })
      : t("Into Core's RomM folder, added to your emulation folders"),
    run: () => {},
    choices: {
      selected: "",
      options: playable.map((platform) => ({ id: String(platform.id), label: `${platform.name} (${platform.romCount})` })),
      choose: (value) => { const platform = playable.find((entry) => String(entry.id) === value); if (platform) void downloadRommPlatform(platform); },
    },
  });
  return rows;
}

/** Core 1.2.0 Live TV: the channel list (M3U) and the guide (XMLTV), kept as Core secrets. */
function liveTvRows(setFlow: (flow: string) => void): CoreRow[] {
  const secrets = useCoreSecrets.getState().set;
  return [
    { kind: "group", label: t("Live TV") },
    { kind: "button", id: "core-livetv-playlist", label: t("Channel list"), value: secrets.includes("livetv-playlist") ? t("Saved") : undefined,
      detail: secrets.includes("livetv-playlist") ? undefined : t("The address of your M3U playlist"), run: () => setFlow("core:livetv-playlist") },
    { kind: "button", id: "core-livetv-guide", label: t("TV guide"), value: secrets.includes("livetv-guide") ? t("Saved") : undefined,
      detail: secrets.includes("livetv-guide") ? undefined : t("The address of your XMLTV guide"), run: () => setFlow("core:livetv-guide") },
  ];
}

export function coreSettingsRows<R extends AnyRow>(category: string, rows: R[], setFlow: (flow: string) => void): R[] {
  let out = SPOTIFY_HIDDEN
    ? rows.filter((row) => !(row.id && SPOTIFY_ROW.test(row.id)) && !(row.kind === "group" && row.label === "Spotify"))
    : rows;
  const insert = (afterId: string, add: CoreRow[], before = false) => {
    const at = out.findIndex((row) => row.id === afterId);
    if (at < 0) { out = [...out, ...(add as unknown as R[])]; return; }
    const index = before ? at : at + 1;
    out = [...out.slice(0, index), ...(add as unknown as R[]), ...out.slice(index)];
  };
  if (category === "appearance") insert("dim-uninstalled", appearanceRows());
  if (category === "appearance") { insert("tabs", shellTabRows()); insert("core-oled", shellLookRows(), true); } // shell (1.2.0)
  // Settings › Controllers, Steam's switch in Gaming Mode and the Radeon driver in Video (src/eternal/devices).
  // The Steam Controller switch moved from General to Controllers in 1.2.0.
  if (category === "controllers" || category === "gaming" || category === "video") out = [...out, ...(coreDeviceRows(category, setFlow) as unknown as R[])];
  if (category === "emulation") out = [...out, ...(rommRows(setFlow) as unknown as R[])];
  if (category === "cinema") out = [...out, ...(liveTvRows(setFlow) as unknown as R[])];
  if (category === "accounts") {
    const itad = useCoreSecrets.getState().set.includes("itad-key");
    const ggdeals = useCoreSecrets.getState().set.includes("ggdeals-key"); // Core 1.3.0: key-site prices
    out = [...out, ...([{ kind: "group", label: t("Prices") }, { kind: "button", id: "core-itad", label: "IsThereAnyDeal",
      detail: itad ? undefined : t("Add your free API key to see the best price for store games"),
      value: itad ? t("Connected") : undefined, run: () => setFlow("core:itad-key") },
    { kind: "button", id: "core-ggdeals", label: "gg.deals",
      detail: ggdeals ? undefined : t("Add your free API key to see key-site prices too"),
      value: ggdeals ? t("Connected") : undefined, run: () => setFlow("core:ggdeals-key") }] satisfies CoreRow[] as unknown as R[])];
    const clubName = eternalSettings().clubName.trim();
    out = [...out, ...([{ kind: "group", label: t("Retro Games Club") }, { kind: "button", id: "core-club-name", label: t("Your club name"),
      detail: clubName ? undefined : t("As the club's leaderboard shows it, to mark your rank and crowns. No sign-in."),
      value: clubName || undefined, run: () => setFlow("core:club-name") }] satisfies CoreRow[] as unknown as R[])];
    const linked = useServiceLinks.getState().youtubeMusic;
    insert("acc-stremio", [{ kind: "button", id: "acc-youtubeMusic", icon: "youtubeMusic", label: "YouTube Music",
      detail: linked ? undefined : t("Sign in with your account"), value: linked ? t("Connected") : undefined, run: () => setFlow("youtubeMusic") }], true);
  }
  return out;
}
