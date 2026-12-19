// Core's changes to Aster's Settings rows, applied in one place (views/Settings.tsx calls coreSettingsRows
// on the rows of the open section). Adds OLED black, the starfield and Home info to Appearance and a YouTube Music sign-in to
// Accounts, and hides Spotify everywhere (Vonn: YouTube Music is the music service).
import { t } from "../i18n";
import { useServiceLinks } from "../serviceLinks";
import { eternalSettings, setEternal, type EternalSettings } from "./settings";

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
  if (category === "accounts") {
    const linked = useServiceLinks.getState().youtubeMusic;
    insert("acc-stremio", [{ kind: "button", id: "acc-youtubeMusic", icon: "youtubeMusic", label: "YouTube Music",
      detail: linked ? undefined : t("Sign in with your account"), value: linked ? t("Connected") : undefined, run: () => setFlow("youtubeMusic") }], true);
  }
  return out;
}
