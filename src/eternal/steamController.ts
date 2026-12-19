// Steam Controller: it only works through Steam Input, so when one is connected and Steam is closed,
// Core starts Steam in the background (Settings › Controllers, on by default) or asks once with the
// Steam Controller prompt (devices/Overlay.tsx). Checked every few seconds while Core is on screen;
// once per connection.
import { create } from "zustand";
import { isTauri } from "../api";
import { notify } from "../notifications";
import { t } from "../i18n";
import { eternalSettings } from "./settings";

type State = { present: boolean; steamRunning: boolean };
let handled = false;

export const useSteamPrompt = create<{ open: boolean }>(() => ({ open: false }));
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
  if (!state.present) { handled = false; closeSteamPrompt(); return; }
  if (state.steamRunning) { closeSteamPrompt(); return; }
  if (handled) return;
  handled = true;
  if (eternalSettings().steamControllerStartsSteam) await startSteamForController();
  else useSteamPrompt.setState({ open: true });
}

export function watchSteamController() {
  if (!isTauri) return;
  const run = () => void check().catch((error) => console.warn("[core] steam controller", error));
  window.setTimeout(run, 4000);
  window.setInterval(run, 8000);
}
