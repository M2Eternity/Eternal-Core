// Steam's switches in Core's Settings (src-tauri/src/eternal/steam_tools.rs), and the hand-off to
// Steam's own Downloads page when Core can't drive Steam's updates itself.
//
// - "Let Core run Steam updates" creates (or deletes) the empty marker file that makes Steam open the
//   connection Aster drives its downloads through. Steam reads it as it starts, so Core offers a
//   restart, never silently. Vonn flips it; Core never turns it on by itself.
// - "Keep Steam away from the Wii Remote" adds the DolphinBar's ids to Steam's controller blacklist.
//   Steam must be closed for that edit, so Core does it while restarting Steam on Vonn's press, or by
//   itself the next time it finds Steam closed.
import { create } from "zustand";
import { isTauri } from "../../api";
import { errorText, t } from "../../i18n";
import { notify } from "../../notifications";
import { toast } from "../../store";
import { core } from "../coreApi";
import { eternalSettings, setEternal } from "../settings";

export type SteamTools = { installed: boolean; running: boolean; remoteControl: boolean; blacklisted: string[] };
export const useSteamTools = create<{ state: SteamTools | null; restartAsk: null | "remote" | "wiimote"; restarting: boolean }>(
  () => ({ state: null, restartAsk: null, restarting: false }));

export async function refreshSteamTools() {
  if (!isTauri) return;
  try { useSteamTools.setState({ state: await core<SteamTools>("steam_tools_state") }); }
  catch (error) { console.warn("[core] steam tools", error); }
}

export async function setSteamRemoteControl(enabled: boolean) {
  try {
    await core("steam_remote_control_set", { enabled });
    await refreshSteamTools();
    if (useSteamTools.getState().state?.running) useSteamTools.setState({ restartAsk: "remote" });
  } catch (error) {
    toast(errorText(error), "warn");
  }
}

/** The Wii Remote switch: saved at once, applied to Steam while it's closed. */
export async function setSteamIgnoresWiimote(on: boolean) {
  await setEternal({ steamIgnoresWiimote: on });
  await refreshSteamTools();
  if (useSteamTools.getState().state?.running) useSteamTools.setState({ restartAsk: "wiimote" });
  else await applyBlacklist();
}

/** What the blacklist change is now, if one is waiting: add Core's ids, or take out the ones it added. */
function pendingBlacklist(): { add: boolean; ids: string[] } | null {
  const state = useSteamTools.getState().state;
  if (!state?.installed) return null;
  const prefs = eternalSettings();
  if (prefs.steamIgnoresWiimote) {
    return state.blacklisted.length < 2 ? { add: true, ids: ["0x057e/0x0306", "0x057e/0x0330"] } : null;
  }
  const ours = prefs.steamBlacklistAdded.filter((id) => state.blacklisted.includes(id));
  return ours.length ? { add: false, ids: ours } : null;
}

async function recordChanged(change: { add: boolean }, changed: string[]) {
  const before = eternalSettings().steamBlacklistAdded;
  await setEternal({ steamBlacklistAdded: change.add ? [...new Set([...before, ...changed])] : before.filter((id) => !changed.includes(id)) });
}

/** While Steam is closed only. */
async function applyBlacklist() {
  const change = pendingBlacklist();
  if (!change || useSteamTools.getState().state?.running) return;
  try {
    const changed = await core<string[]>("steam_blacklist_set", change);
    await recordChanged(change, changed);
    await refreshSteamTools();
  } catch (error) {
    console.warn("[core] steam blacklist", error);
  }
}

/** Vonn pressed Restart Steam: Steam closes, takes any waiting blacklist change, and starts again in the background. */
export async function restartSteam() {
  useSteamTools.setState({ restartAsk: null, restarting: true });
  notify(t("Restarting Steam"), "info", "system", false, { passing: true });
  const change = pendingBlacklist();
  try {
    const changed = await core<string[]>("steam_restart", change ? { blacklistAdd: change.add, blacklistIds: change.ids } : {});
    if (change) await recordChanged(change, changed);
  } catch (error) {
    toast(errorText(error), "warn");
  } finally {
    useSteamTools.setState({ restarting: false });
    window.setTimeout(() => void refreshSteamTools(), 3000);
  }
}

export function laterSteamRestart() { useSteamTools.setState({ restartAsk: null }); }

export function watchSteamTools() {
  if (!isTauri) return;
  const check = () => { void refreshSteamTools().then(applyBlacklist); };
  window.setTimeout(check, 6000);
  // Steam closed by itself later: the waiting Wii Remote change goes in then.
  window.setInterval(() => { if (!document.hidden && pendingBlacklist()) check(); }, 60_000);
}
