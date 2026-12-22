// Steam Controller. Core 2.4.0: Core reads it itself through SDL 3.4 (src-tauri/src/guide.rs), with Steam open or closed, so
// Core no longer starts Steam for it or asks to (his rule: Steam stays silent in the background). What's left is knowing
// whether one is connected, whether Core's own reader has it (`sdl`) and whether Steam runs: Steam's Desktop layout then
// types keys for the same presses, and devices/steamKeys.ts drops those. Checked every few seconds while Core is on screen.
import { create } from "zustand";
import { isTauri } from "../api";
import { notify } from "../notifications";
import { t } from "../i18n";

type State = { present: boolean; steamRunning: boolean; sdl?: boolean };

export const useSteamPrompt = create<{ open: boolean }>(() => ({ open: false }));
/** Core 1.3.0: a real Steam Controller (original or 2026) is connected, by Valve's USB/HID ids. Steam-style
 *  prompts follow it while Steam Input presents it as an Xbox pad (devices/preferences.ts). */
export const useSteamControllerPresent = create<{ present: boolean; steamRunning: boolean; sdl: boolean }>(() => ({ present: false, steamRunning: false, sdl: false }));
export function closeSteamPrompt() { useSteamPrompt.setState({ open: false }); }

export async function startSteamForController() {
  closeSteamPrompt();
  const { invoke } = await import("@tauri-apps/api/core");
  try {
    await invoke("plugin:eternal|steam_controller_start_steam");
    notify(t("Starting Steam for your Steam Controller"), "info", "system");
  } catch {
    notify(t("Your Steam Controller needs Steam, and Steam couldn't be started"), "warn", "system");
  }
}

async function check() {
  if (document.hidden) return;
  const { invoke } = await import("@tauri-apps/api/core");
  const state = await invoke<State>("plugin:eternal|steam_controller_state");
  const known = useSteamControllerPresent.getState();
  const sdl = !!state.sdl;
  if (known.present !== state.present || known.steamRunning !== state.steamRunning || known.sdl !== sdl) useSteamControllerPresent.setState({ present: state.present, steamRunning: state.steamRunning, sdl });
  // 2.4.0: no prompt and no starting Steam: Core reads the controller itself.
  closeSteamPrompt();
}

export function watchSteamController() {
  if (!isTauri) return;
  const run = () => void check().catch((error) => console.warn("[core] steam controller", error));
  window.setTimeout(run, 4000);
  window.setInterval(run, 8000);
}
