// Steam Controller: it only works through Steam Input, so when one is connected and Steam is closed,
// Core starts Steam in the background (Settings › General, on by default) or says in one line that
// Steam is needed. Checked every few seconds while Core is on screen; once per connection.
import { isTauri } from "../api";
import { notify } from "../notifications";
import { t } from "../i18n";
import { eternalSettings } from "./settings";

type State = { present: boolean; steamRunning: boolean };
let handled = false;

async function check() {
  if (document.hidden) return;
  const { invoke } = await import("@tauri-apps/api/core");
  const state = await invoke<State>("plugin:eternal|steam_controller_state");
  if (!state.present) { handled = false; return; }
  if (state.steamRunning || handled) return;
  handled = true;
  if (eternalSettings().steamControllerStartsSteam) {
    try {
      await invoke("plugin:eternal|steam_controller_start_steam");
      notify(t("Starting Steam for your Steam Controller"), "info", "system");
    } catch {
      notify(t("Your Steam Controller needs Steam, and Steam couldn't be started"), "warn", "system");
    }
  } else {
    notify(t("Your Steam Controller works once Steam is running"), "info", "system");
  }
}

export function watchSteamController() {
  if (!isTauri) return;
  const run = () => void check().catch((error) => console.warn("[core] steam controller", error));
  window.setTimeout(run, 4000);
  window.setInterval(run, 8000);
}
