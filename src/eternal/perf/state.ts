// The Performance widget's state (1.4.0, T13Perf): the overlay's level and look, frame rates from PresentMon,
// and the per-game choices for OptiScaler and Lossless Scaling. Settings live under settings.aster (free JSON).
import { useEffect, useState } from "react";
import { create } from "zustand";
import { isTauri } from "../../api";
import { patchAster } from "../../aster";
import { t } from "../../i18n";
import { toast, useStore } from "../../store";
import { core } from "../coreApi";
import { useLossless } from "../lossless/state";
import { eternalSettings } from "../settings";

export type OverlayLevel = "fps" | "compact" | "full";
export type OverlayStyle = "glass" | "oled" | "transparent";
/** One game's own overlay (Game settings › Performance overlay): hidden for it, or shown at this level while it runs. */
export type GameOverlay = OverlayLevel | "off";
export const LEVELS: OverlayLevel[] = ["fps", "compact", "full"];
export const STYLES: OverlayStyle[] = ["glass", "oled", "transparent"];
export const LEVEL_NAMES: Record<OverlayLevel, string> = { fps: "FPS only", compact: "Compact", full: "Full" };
export const STYLE_NAMES: Record<OverlayStyle, string> = { glass: "Glass", oled: "OLED", transparent: "Transparent" };

export type OptiChoice = { upscaler: "fsr4" | "fsr31" | "xess" | "dlss"; quality: "native" | "quality" | "balanced" | "performance" | "ultra"; framegen: "off" | "fsr" | "xess"; sharpness: number };
export type LosslessChoice = { framegen: "off" | "x2" | "x3" | "x4" | "adaptive"; target: number; flow: number; scaling: "off" | "ls1" | "fsr" };

export const OPTI_DEFAULT: OptiChoice = { upscaler: "fsr31", quality: "quality", framegen: "off", sharpness: 40 };
export const LOSSLESS_DEFAULT: LosslessChoice = { framegen: "x2", target: 60, flow: 75, scaling: "off" };

declare module "../../types" {
  interface AsterSettings {
    /** Core 1.4.0: the performance overlay's level and look (Select pins it: corePerformancePinned). */
    corePerfOverlay?: { level?: OverlayLevel; style?: OverlayStyle; games?: Record<string, GameOverlay> };
    /** Core 1.4.0: OptiScaler's settings per game (game id). Whether it's on is read from the game's folder. */
    coreOptiGames?: Record<string, OptiChoice>;
    /** Core 1.4.0: Lossless Scaling's settings per game, saved as its own profile for that game. */
    coreLosslessChoices?: Record<string, LosslessChoice>;
  }
}

/** The game in front, by its library id. */
const gameInFront = (state = useStore.getState()) => state.running.find((entry) => entry.detected)?.id ?? null;

/** The level shown: the game in front's own (from its Game settings) when it has one, otherwise the widget's. */
export function useOverlayLook() {
  const saved = useStore((state) => state.settings?.aster?.corePerfOverlay);
  const own = useStore((state) => { const game = gameInFront(state); return game ? state.settings?.aster?.corePerfOverlay?.games?.[game] : undefined; });
  return { level: own && own !== "off" ? own : saved?.level ?? "compact" as OverlayLevel, style: saved?.style ?? "glass" as OverlayStyle };
}

/** L2/R2 and LB/RB on the Performance widget. A game in front with its own level gets the change itself, so
 *  its Game settings page shows the same level. */
export function stepOverlay(kind: "level" | "style", direction: -1 | 1) {
  const saved = useStore.getState().settings?.aster?.corePerfOverlay ?? {};
  const game = gameInFront();
  const own = kind === "level" && game ? saved.games?.[game] : undefined;
  const list: string[] = kind === "level" ? LEVELS : STYLES;
  const current = (own && own !== "off" ? own : kind === "level" ? saved.level ?? "compact" : saved.style ?? "glass") as string;
  const next = list[list.indexOf(current) + direction];
  if (!next) return false;
  const change = own && own !== "off" && game ? { games: { ...saved.games, [game]: next as OverlayLevel } } : { [kind]: next };
  void patchAster({ corePerfOverlay: { ...saved, ...change } }).catch(() => toast(t("Could not save settings"), "warn"));
  return true;
}

/** One game's own overlay choice; undefined when it follows the widget. */
export const useGameOverlay = (game?: string | null) =>
  useStore((state) => game ? state.settings?.aster?.corePerfOverlay?.games?.[game] : undefined);

export function saveGameOverlay(game: string, value: GameOverlay | undefined) {
  const saved = useStore.getState().settings?.aster?.corePerfOverlay ?? {};
  const games = { ...saved.games };
  if (value) games[game] = value; else delete games[game];
  return patchAster({ corePerfOverlay: { ...saved, games } });
}

export const useOptiChoice = (game?: string | null) =>
  useStore((state) => (game && state.settings?.aster?.coreOptiGames?.[game]) || OPTI_DEFAULT);
export const useLosslessChoice = (game?: string | null) =>
  useStore((state) => (game && state.settings?.aster?.coreLosslessChoices?.[game]) || LOSSLESS_DEFAULT);

export function saveOptiChoice(game: string, choice: OptiChoice) {
  const all = useStore.getState().settings?.aster?.coreOptiGames ?? {};
  return patchAster({ coreOptiGames: { ...all, [game]: choice } });
}
export function saveLosslessChoice(game: string, choice: LosslessChoice) {
  const all = useStore.getState().settings?.aster?.coreLosslessChoices ?? {};
  return patchAster({ coreLosslessChoices: { ...all, [game]: choice } });
}

// ---- Frame rate (PresentMon) ----

export type FpsStatus = { downloaded: boolean; approved: boolean; ready: boolean; running: boolean };
export type FpsReading = { fps: number; low: number; frameMs: number; pid: number; app: string };

export const useFpsStatus = create<{ status: FpsStatus | null; setting: boolean }>(() => ({ status: null, setting: false }));
export async function refreshFpsStatus() {
  if (!isTauri) return;
  try { useFpsStatus.setState({ status: await core<FpsStatus>("fps_status") }); } catch { /* unknown */ }
}

/** The one-time approval (and PresentMon's download). */
export async function setUpFps() {
  if (useFpsStatus.getState().setting) return;
  useFpsStatus.setState({ setting: true });
  try {
    const status = await core<FpsStatus>("fps_setup");
    useFpsStatus.setState({ status });
    toast(status.ready ? t("Frame rates are on") : t("Approved. Frame rates start after the next restart."), "good");
  } catch (error) {
    toast(t("Frame rates: {error}", { error: error instanceof Error ? error.message : String(error) }), "warn");
  } finally { useFpsStatus.setState({ setting: false }); }
}

/** The game's frame rate, read every second while `on`. */
export function useFps(on: boolean) {
  const [reading, setReading] = useState<FpsReading | null>(null);
  const status = useFpsStatus((state) => state.status);
  useEffect(() => { if (on) void refreshFpsStatus(); }, [on]);
  useEffect(() => {
    if (!on || !isTauri || !status?.ready) { setReading(null); return; }
    let live = true;
    const read = () => void core<FpsReading | null>("fps_reading").then((value) => { if (live) setReading(value); }, () => {});
    read();
    const timer = window.setInterval(read, 1000);
    return () => { live = false; window.clearInterval(timer); };
  }, [on, status?.ready]);
  return { reading, status };
}

// ---- What the overlay says about the game in front ----

const LS_NAMES: Record<LosslessChoice["framegen"], string> = { off: "Off", x2: "×2", x3: "×3", x4: "×4", adaptive: "Adaptive" };
const UPSCALERS: Record<OptiChoice["upscaler"], string> = { fsr4: "FSR 4", fsr31: "FSR 3.1", xess: "XeSS", dlss: "DLSS" };
const QUALITIES: Record<OptiChoice["quality"], string> = { native: "Native", quality: "Quality", balanced: "Balanced", performance: "Performance", ultra: "Ultra perf." };
export const losslessSummary = (choice: LosslessChoice) => choice.framegen === "off" ? t("Frame gen off") : t("Frame gen {mode}", { mode: LS_NAMES[choice.framegen] });
export const optiSummary = (choice: OptiChoice) => `${UPSCALERS[choice.upscaler]} · ${t(QUALITIES[choice.quality])}`;

/** Keeps the overlay window in step with Select's pin, the level, the look and the game in front. */
export function watchPerfOverlay() {
  if (!isTauri) return;
  let last = "";
  const push = () => {
    const state = useStore.getState();
    const aster = state.settings?.aster;
    const game = gameInFront(state);
    // A game's own choice (Game settings) wins while it's in front: off hides it, a level shows it at that level.
    const own = game ? aster?.corePerfOverlay?.games?.[game] : undefined;
    const on = (own ? own !== "off" : !!aster?.corePerformancePinned) && !(aster?.eternal?.asterMode ?? false);
    const lossless = useLossless.getState();
    const scaling = game && (lossless.scalingGame === game || eternalSettings().losslessGames.includes(game));
    const options = {
      on,
      level: own && own !== "off" ? own : aster?.corePerfOverlay?.level ?? "compact",
      style: aster?.corePerfOverlay?.style ?? "glass",
      lossless: scaling && game ? losslessSummary(aster?.coreLosslessChoices?.[game] ?? LOSSLESS_DEFAULT) : null,
      opti: game && aster?.coreOptiGames?.[game] ? optiSummary(aster.coreOptiGames[game]) : null,
    };
    const key = JSON.stringify(options);
    if (key === last) return;
    last = key;
    void core("perf_overlay_set", { options }).catch(() => { last = ""; });
  };
  useStore.subscribe(push);
  useLossless.subscribe(push);
  push();
}
