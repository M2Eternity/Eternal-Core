// Core 4.0.0 (room slice, board M40Night): the two Quick settings tiles' actions, in the main window. Night mode drives the
// films' own night filter (cinemaEngine.ts: Stremio and live TV play through mpv with it) and Core's YouTube page (one
// injected script, monitor_room.rs), and turns itself off in the morning. Sleep after downloads turns the TV off at once and
// sleeps the PC once every download is done and installed (or after 30 minutes without progress); any button cancels.
import { create } from "zustand";
import { isTauri } from "../../../api";
import { saveCinemaEngine } from "../../../cinemaEngine";
import { t } from "../../../i18n";
import { notify } from "../../../notifications";
import { coreLog } from "../../downloads/log";
import { core } from "../../coreApi";
import { eternalSettings, setEternal } from "../../settings";
import { nightOffAt, pendingDownloads, progressKey, type DownloadLike } from "./roomRules.ts";

/** Night mode on or off, everywhere it reaches. On: it goes off by itself at 9 AM. */
export async function setNightMode(on: boolean, why = "tile") {
  await setEternal({ nightMode: on, nightModeOffAt: on ? nightOffAt(Date.now()) : 0 });
  await saveCinemaEngine({ nightMode: on }).catch(() => {});
  if (isTauri) void core<boolean>("core_night_youtube", { on }).catch(() => false);
  coreLog("info", `[core:room] night mode ${on ? "on" : "off"} (${why})`);
}

export const toggleNightMode = () => setNightMode(!eternalSettings().nightMode);

/** The sleep watch as the page sees it; the 30-minute rule lives in Rust too (core_sleep_watch). */
export const useSleepAfter = create<{ armedAt: number | null; tvWasTurnedOff: boolean }>(() => ({ armedAt: null, tvWasTurnedOff: false }));

export async function armSleepAfterDownloads(key: string, pending: number) {
  if (useSleepAfter.getState().armedAt) return;
  useSleepAfter.setState({ armedAt: Date.now(), tvWasTurnedOff: false });
  if (isTauri) void core<string>("core_sleep_watch", { action: "arm", key, pending }).catch(() => "");
  // "The TV turns off at once." Through the TV's own path (lgtv.rs), and only when Core could turn it on again.
  const { tvDo, useSecond } = await import("../second");
  if (useSecond.getState().tv?.paired !== false) {
    await tvDo("off").then(() => useSleepAfter.setState({ tvWasTurnedOff: true }), () => coreLog("info", "[core:room] sleep after downloads: the TV didn't take Turn off"));
  }
}

export async function cancelSleepAfterDownloads(why: string) {
  const { armedAt, tvWasTurnedOff } = useSleepAfter.getState();
  if (!armedAt) return;
  useSleepAfter.setState({ armedAt: null, tvWasTurnedOff: false });
  if (isTauri) void core<string>("core_sleep_watch", { action: "cancel" }).catch(() => "");
  coreLog("info", `[core:room] sleep after downloads: off (${why})`);
  if (tvWasTurnedOff) {
    const { tvDo } = await import("../second");
    void tvDo("on").catch(() => {});
  }
  if (why === "a button") notify(t("Sleep after downloads is off"), "info", "system", false, { detail: t("Core stays awake") });
}

/** The download rows as RoomLayer last saw them (Activities' own rows: Steam, RomM, direct downloads, store installs), so a
 *  tile press can arm the watch without a hook. Read only; nothing here cancels or changes a download. */
export const downloadsNow: { rows: readonly DownloadLike[] } = { rows: [] };

/** The Sleep tile: arms "sleep after downloads", or turns it off again. */
export function toggleSleepAfterDownloads() {
  if (useSleepAfter.getState().armedAt) { void cancelSleepAfterDownloads("the tile"); return; }
  void armSleepAfterDownloads(progressKey(downloadsNow.rows), pendingDownloads(downloadsNow.rows).length);
}
