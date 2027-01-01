// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { rememberActivityOrigin } from "./activityFlights";
import { activityProgress, downloadRate, trackActivityTransfer, type DownloadSample } from "./activityTransfers";
import { isTauri } from "./api";
import { errorText, language, t } from "./i18n";
import { openAsterSettings } from "./settingsRoute";
import { toast } from "./store";

/** The software games need in Windows: `missing` is what this PC does not have, `bytes` what there is to download for it,
 *  `installing` an installation under way, also one this page did not start. */
export type GameTools = { supported: boolean; missing: string[]; bytes: number; restart: boolean; installing: boolean };
export type GameToolsProgress = { phase: "consent" | "download" | "install"; name: string; index: number; count: number; received: number; size: number };
type Outcome = { installed: number; failed: string[]; restartRequired: boolean; canceled: boolean };

const ACTIVITY = "game-tools";

export const useGameTools = create<{ tools: GameTools | null; progress: GameToolsProgress | null }>(() => ({ tools: null, progress: null }));

export async function refreshGameTools() {
  if (!isTauri) return;
  const tools = await invoke<GameTools>("game_tools_status").catch(() => null);
  if (tools) useGameTools.setState({ tools });
}

export const nameList = (names: string[]) => new Intl.ListFormat(language(), { type: "conjunction" }).format(names);

/** What the installation is doing, for its row in Settings and in the RS menu. */
export const gameToolsStep = (progress: GameToolsProgress) => progress.phase === "consent" ? t("Waiting for your permission in the Windows prompt…")
  : progress.phase === "install" ? `${progress.name} · ${progress.index}/${progress.count}` : progress.name;

/** The download is the longer part; every tool put in then moves the bar on. */
export function gameToolsPercent({ phase, received, size, index, count }: GameToolsProgress) {
  if (phase === "consent") return 0;
  if (phase === "download") return size > 0 ? 60 * received / size : 0;
  return 60 + 40 * Math.max(0, index - .5) / Math.max(1, count);
}

/** Downloads and installs what is missing. It goes on in the RS menu, wherever the player is. */
export async function installGameTools() {
  if (useGameTools.getState().progress) return;
  useGameTools.setState({ progress: { phase: "consent", name: "", index: 0, count: 0, received: 0, size: 0 } });
  rememberActivityOrigin(ACTIVITY);
  const began = performance.now();
  let sample: DownloadSample | undefined;
  let speed: number | undefined;
  let stopping = false;
  const row = trackActivityTransfer({ id: ACTIVITY, kind: "batch", state: "queued", icon: "game-tools", title: t("Runtime components"),
    secondary: t("Waiting for your permission in the Windows prompt…"), open: () => openAsterSettings("system", "game-tools") });
  const cancel = { kind: "cancel" as const, run: () => {
    stopping = true;
    row.update({ state: "stopping", secondary: undefined, speed: undefined, action: undefined });
    void invoke("game_tools_cancel");
  } };
  let remove: (() => void) | undefined;
  try {
    remove = await listen<GameToolsProgress>("game-tools-progress", ({ payload }) => {
      useGameTools.setState({ progress: payload });
      if (stopping || payload.phase === "consent") return;
      const downloading = payload.phase === "download";
      const now = { received: payload.received, elapsedMs: performance.now() - began };
      if (!downloading) speed = undefined;
      else if (!sample || now.elapsedMs - sample.elapsedMs >= 1000) {
        speed = downloadRate(sample, now);
        sample = now;
      }
      row.update({ state: downloading ? "running" : "processing", secondary: gameToolsStep(payload), speed, action: cancel,
        progress: downloading ? activityProgress(payload.received, payload.size, "bytes") : activityProgress(payload.index - 1, payload.count, "items") });
    });
    const outcome = await invoke<Outcome>("game_tools_install");
    if (outcome.failed.length) toast(t("Could not install: {list}", { list: nameList(outcome.failed) }), "warn", "system");
    else if (outcome.canceled) return;
    else if (outcome.restartRequired) toast(t("Runtime components installed · restart the PC to finish"), "good", "system");
    else toast(t("Runtime components installed"), "good", "system");
  } catch (error) {
    toast(errorText(error), "warn", "system");
  } finally {
    remove?.();
    row.finish();
    await refreshGameTools();
    useGameTools.setState({ progress: null });
  }
}
