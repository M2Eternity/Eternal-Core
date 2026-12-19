// Settings › Controllers preferences that change how Aster's own input layer behaves: the button
// prompts, A/B on Nintendo pads, and the DualSense light bar. Applied through small hooks in
// src/input.ts, src/padProfiles.ts and src/padLight.ts, kept in step with the saved settings.
import { setCorePadPreferences } from "../../input";
import { setCorePadLight } from "../../padLight";
import { setCoreNintendoLabels, type PadProfile } from "../../padProfiles";
import { useStore } from "../../store";
import { eternalSettings, type EternalSettings } from "../settings";
import { useSteamControllerPresent } from "../steamController";

/** Jarvis's cyan and the other fixed light bar colours (Detail preview, 19 Dec). */
export const LIGHT_COLORS: Record<Exclude<NonNullable<EternalSettings["lightBar"]>, "accent" | "off">, string> = {
  cyan: "#22d3ee", purple: "#8b5cf6", white: "#ffffff",
};
const BRIGHTNESS = { low: .25, medium: .55, high: 1 } as const;

const FORCED: Record<"xbox" | "playstation" | "nintendo", PadProfile> = {
  xbox: { family: "xbox", model: "xbox-one", home: "xbox" },
  playstation: { family: "playstation", model: "dualsense", home: "playstation" },
  nintendo: { family: "nintendo", model: "switch-pro", home: "generic" },
};

function scaled(hex: string, factor: number) {
  const value = /^#([0-9a-f]{6})$/i.exec(hex)?.[1];
  if (!value || factor >= 1) return hex;
  return "#" + [0, 2, 4].map((at) => Math.round(parseInt(value.slice(at, at + 2), 16) * factor).toString(16).padStart(2, "0")).join("");
}

let applied = "";
function apply() {
  const prefs = eternalSettings();
  const steamController = useSteamControllerPresent.getState().present;
  const key = [prefs.buttonPrompts, prefs.nintendoSwap, prefs.lightBar, prefs.lightBrightness, steamController].join("|");
  if (key === applied) return;
  applied = key;
  const forced = prefs.buttonPrompts === "auto" ? null : FORCED[prefs.buttonPrompts];
  setCoreNintendoLabels(prefs.nintendoSwap);
  // Core 1.3.0: Steam Input shows a Steam Controller as an Xbox pad ("steam-virtual"); with a real one
  // connected, that pad gets Steam-style prompts (steamGlyph.tsx).
  setCorePadPreferences((profile) => forced ?? (steamController && profile.model === "steam-virtual"
    ? { family: "xbox", model: "core-steam-controller", home: "generic" } : profile), prefs.nintendoSwap);
  setCorePadLight((color) => {
    if (prefs.lightBar === "off") return "#000000";
    const base = prefs.lightBar === "accent" ? color : LIGHT_COLORS[prefs.lightBar];
    return base ? scaled(base, BRIGHTNESS[prefs.lightBrightness]) : base;
  });
}

export function watchPadPreferences() {
  apply();
  useStore.subscribe(apply);
  useSteamControllerPresent.subscribe(apply);
}
