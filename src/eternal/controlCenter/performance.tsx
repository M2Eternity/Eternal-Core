// Core's Performance widget (approved 19 Dec, PerfOpen.dc.html): CPU and GPU load, RAM and video memory,
// and Lossless Scaling's state when it runs. Select on the widget pins a compact readout to Core's header;
// Select again unpins it. The opened view adds the Radeon controls Aster's AMD link really offers.
//
// Only figures Windows gives Core without extra tools are shown: CPU, GPU load and RAM from Aster's own
// system monitor, video memory from Windows' counters (src-tauri/src/eternal/performance.rs). Frame rate
// and temperatures need a driver or capture tool Core doesn't have, so they are left out, never guessed.
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo } from "react";
import { AsterIcon } from "../../components/AsterIcon";
import { LOSSLESS_ICON } from "../lossless/lossless";
import { useLossless } from "../lossless/state";
import { useEternal } from "../settings";
import { LEVELS, LEVEL_NAMES, STYLES, STYLE_NAMES, setUpFps, stepOverlay, useFps, useFpsStatus, useLosslessChoice, useOptiChoice, useOverlayLook } from "../perf/state";
import { LosslessMenu, OptiMenu, losslessRowText, optiRowText, useOptiState } from "../perf/menus";
import { create } from "zustand";
import { isTauri } from "../../api";
import { patchAster } from "../../aster";
import { t } from "../../i18n";
import { useInput } from "../../input";
import { toast, useStore } from "../../store";
import { useRadeonControls } from "../../components/amdControls";
import { chooseActiveSession } from "../../components/ControlCenterSession";
import type { Hint } from "../../components/Hints";
import { core } from "../coreApi";
import { useLosslessScaling } from "../lossless/state";
import { CorePanel, type PanelRow, type PanelSection } from "./panel";

declare module "../../types" {
  interface AsterSettings {
    /** Core: the Performance readout pinned to Core's header. */
    corePerformancePinned?: boolean;
  }
}

type Sample = { cpu: number | null; gpu: number | null; memory: number; memoryTotal: number };
type VideoMemory = { used: number | null; total: number | null };
type Reading = { cpu: number | null; gpu: number | null; at: number };
type Feed = {
  cpu: number | null; gpu: number | null;
  ram?: { used: number; total: number };
  vram?: VideoMemory;
  /** The last minute, one reading every two seconds. */
  history: Reading[];
  failed: boolean;
};

const HISTORY = 30;
const EVERY = 2000;
const useFeed = create<Feed>(() => ({ cpu: null, gpu: null, history: [], failed: false }));
let watchers = 0;
let timer: number | undefined;
let reading = false;

async function readOnce() {
  if (reading || document.hidden) return;
  reading = true;
  try {
    const [sample, vram] = await Promise.all([
      invoke<Sample>("system_monitor_sample", { includeProcesses: false }),
      core<VideoMemory>("performance_video_memory").catch(() => undefined),
    ]);
    const finite = (value: number | null | undefined) => value != null && Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : null;
    const cpu = finite(sample.cpu), gpu = finite(sample.gpu);
    useFeed.setState((state) => ({
      cpu, gpu, failed: false, vram,
      ram: sample.memoryTotal > 0 ? { used: sample.memory, total: sample.memoryTotal } : undefined,
      history: [...state.history, { cpu, gpu, at: Date.now() }].slice(-HISTORY),
    }));
  } catch {
    useFeed.setState({ failed: true });
  } finally { reading = false; }
}

/** Reads while something on screen shows the figures (the widget, its page or the pinned readout). */
export function usePerformanceFeed(on: boolean) {
  useEffect(() => {
    if (!on || !isTauri) return;
    watchers++;
    if (watchers === 1) {
      void readOnce();
      timer = window.setInterval(() => void readOnce(), EVERY);
    }
    return () => {
      watchers--;
      if (!watchers) { window.clearInterval(timer); timer = undefined; }
    };
  }, [on]);
  return useFeed();
}

export const usePerformancePinned = () => useStore((s) => !!s.settings?.aster?.corePerformancePinned);
export function togglePerformancePin() {
  const pinned = !!useStore.getState().settings?.aster?.corePerformancePinned;
  void patchAster({ corePerformancePinned: !pinned }).catch(() => toast(t("Could not save settings"), "warn"));
}

const percent = (value: number | null | undefined) => value == null ? "–" : `${Math.round(value)}%`;
const GB = 1024 ** 3;
function memory(used: number | null | undefined, total: number | null | undefined) {
  if (used == null && total == null) return null;
  const size = (bytes: number) => bytes >= 10 * GB ? `${Math.round(bytes / GB)}` : `${Math.round(bytes / GB * 10) / 10}`;
  if (used == null) return t("{size} GB", { size: size(total!) });
  if (total == null) return t("{size} GB", { size: size(used) });
  return t("{used} of {total} GB", { used: Math.round(used / GB * 10) / 10, total: Math.round(total / GB) });
}

function useRunningGame() {
  const running = useStore((s) => s.running);
  const games = useStore((s) => s.games);
  return useMemo(() => chooseActiveSession(running, games), [running, games]);
}

function Trend({ values, label }: { values: (number | null)[]; label: string }) {
  const known = values.map((value, index) => value == null ? null : [index, value] as const).filter((point) => !!point);
  if (known.length < 2) return <span className="core-perf-trend is-empty" aria-hidden="true" />;
  const step = 300 / Math.max(1, HISTORY - 1);
  const offset = (HISTORY - values.length) * step;
  const points = known.map(([index, value]) => `${(offset + index * step).toFixed(1)},${(54 - value * .5).toFixed(1)}`).join(" ");
  return <svg className="core-perf-trend" viewBox="0 0 300 56" preserveAspectRatio="none" role="img" aria-label={label}>
    <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
  </svg>;
}

function losslessText(state: { running: boolean; scaling: boolean }) {
  return state.scaling ? t("Scaling") : t("Open, not scaling");
}

// ---- 1.4.0 (T13Perf): frame rate, the overlay's level and look, and the game's tools ----

/** Which page the opened widget shows: its figures, or a row's settings for the game in front. */
export const usePerfPanel = create<{ panel: "main" | "lossless" | "opti" }>(() => ({ panel: "main" }));

function Mini({ kind }: { kind: string }) {
  return <span className={`core-perf-mini is-${kind}`} aria-hidden="true"><i /></span>;
}

function RowChevron() {
  return <svg className="core-perf-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>;
}

/** The card on the page of widgets. */
export function PerformancePreview({ active, priority, expand }: { active: boolean; priority: number; expand?: () => void }) {
  const feed = usePerformanceFeed(true);
  const pinned = usePerformancePinned();
  const session = useRunningGame();
  const game = session?.running.detected ? session.game : null;
  const { reading, status } = useFps(true);
  const look = useOverlayLook();
  const lossless = useLossless((state) => state.installed);
  const losslessGames = useEternal("losslessGames");
  const losslessChoice = useLosslessChoice(game?.id);
  const opti = useOptiState(game);
  const optiChoice = useOptiChoice(game?.id);
  const setting = useFpsStatus((state) => state.setting);
  useInput((action, repeat) => {
    if (repeat) return action === "lb" || action === "rb" || action === "lt" || action === "rt" ? "silent" : false;
    if (action === "view") { togglePerformancePin(); return "silent"; }
    if (action === "lb" || action === "rb") return stepOverlay("style", action === "lb" ? -1 : 1) ? "silent" : "edge";
    if (action === "lt" || action === "rt") return stepOverlay("level", action === "lt" ? -1 : 1) ? "silent" : "edge";
    return false;
  }, priority, active);
  if (!isTauri || (feed.failed && feed.cpu == null && feed.gpu == null)) {
    return <div className="cc-widget-state"><p>{t("Performance figures are unavailable")}</p></div>;
  }
  const ram = feed.ram ? Math.round(100 * feed.ram.used / feed.ram.total) : null;
  const open = (panel: "lossless" | "opti") => { usePerfPanel.setState({ panel }); expand?.(); };
  const fpsLine = reading ? <><b>{Math.round(reading.fps)}</b><span className="core-perf-unit"> fps</span></>
    : <><b>{percent(feed.gpu)}</b><span className="core-perf-unit"> {t("GPU")}</span></>;
  const ls = losslessRowText(!!game && losslessGames.includes(game.id), lossless, losslessChoice);
  const op = optiRowText(opti.state, optiChoice);
  const steamApp = game?.source === "steam" && game.steamAppId ? game.steamAppId : null;
  return <div className="core-perf is-14">
    <div className="core-perf-hero">
      <strong>{fpsLine}</strong>
      <span>{`CPU ${percent(feed.cpu)} · GPU ${percent(feed.gpu)}${ram != null ? ` · RAM ${ram}%` : ""}`}</span>
    </div>
    {status && !status.ready && game && <button type="button" className="core-perf-fps-setup" data-cc-widget-control="perf:fps"
      onClick={() => { if (!status.approved) void setUpFps(); }}>
      {status.approved ? t("Frame rates start after the next restart") : setting ? t("Waiting for Windows…") : t("Show the frame rate: approve once")}
    </button>}
    <div className="core-perf-looks">
      <div className="core-perf-look"><span className="core-perf-look-title">{t("Overlay level")}</span>
        <span className="core-perf-chips">{LEVELS.map((level) => <span key={level} className={`core-perf-chip${look.level === level ? " is-on" : ""}`}>
          <Mini kind={level} />{t(LEVEL_NAMES[level])}</span>)}</span></div>
      <div className="core-perf-look"><span className="core-perf-look-title">{t("Style")}</span>
        <span className="core-perf-chips">{STYLES.map((style) => <span key={style} className={`core-perf-chip${look.style === style ? " is-on" : ""}`}>
          <Mini kind={style} />{t(STYLE_NAMES[style])}</span>)}</span></div>
    </div>
    <div className="core-perf-rows">
      <button type="button" className="core-perf-row" data-cc-widget-control="perf:lossless" disabled={!game} onClick={() => open("lossless")}>
        <span className="core-perf-row-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{LOSSLESS_ICON}</svg></span>
        <span className="core-perf-row-copy"><strong>Lossless Scaling</strong><small>{game ? ls.detail : t("Start a game to set it")}</small></span>
        <span className="core-perf-row-state">{game ? ls.value : ""}<RowChevron /></span>
      </button>
      <button type="button" className="core-perf-row" data-cc-widget-control="perf:opti" disabled={!game} onClick={() => open("opti")}>
        <span className="core-perf-row-icon"><AsterIcon name="graphicsCard" /></span>
        <span className="core-perf-row-copy"><strong>OptiScaler</strong><small>{game ? op.detail : t("Start a game to set it")}</small></span>
        <span className="core-perf-row-state">{game ? op.value : ""}<RowChevron /></span>
      </button>
      <button type="button" className="core-perf-row" data-cc-widget-control="perf:input" disabled={!steamApp}
        onClick={() => { if (steamApp) void core("steam_input_open", { appid: steamApp }).catch(() => toast(t("Steam didn't open the controller layout"), "warn")); }}>
        <span className="core-perf-row-icon"><AsterIcon name="gamepad" /></span>
        <span className="core-perf-row-copy"><strong>{t("Controller layout")}</strong><small>{steamApp ? t("Steam Input for this game") : game ? t("For Steam games") : t("Start a game to set it")}</small></span>
        <span className="core-perf-row-state">{steamApp ? t("Open") : ""}<RowChevron /></span>
      </button>
    </div>
    <span className="core-perf-hint">{t(pinned ? "Select takes the overlay off the game" : "Select pins the overlay over the game")}</span>
  </div>;
}

/** Select's hint on the focused Performance card. */
export function usePerformanceHints(focused: boolean): Hint[] {
  const pinned = usePerformancePinned();
  return focused ? [[["lb", "rb"], "Style", true], [["lt", "rt"], "Level", true], ["view", pinned ? "Take off the game" : "Pin over game"]] : [];
}

/** The pinned readout in Core's header: CPU, GPU and RAM, and Lossless Scaling while it scales. */
export function PinnedPerformance() {
  const pinned = usePerformancePinned();
  const feed = usePerformanceFeed(pinned);
  const lossless = useLosslessScaling();
  if (!pinned) return null;
  const ram = feed.ram ? Math.round(100 * feed.ram.used / feed.ram.total) : null;
  return <span className="core-perf-pinned" role="status" aria-label={t("Performance")}>
    <span>CPU {percent(feed.cpu)}</span>
    <span>GPU {percent(feed.gpu)}</span>
    {ram != null && <span>RAM {ram}%</span>}
    {lossless.scaling && <span>{t("Scaling")}</span>}
  </span>;
}

const AMD_ROWS = ["amd:chill", "amd:chill_max", "amd:antilag", "amd:afmf"];

/** The opened widget: its figures, or Lossless Scaling's or OptiScaler's settings for the game in front. */
export function PerformancePage({ back, priority }: { back: () => void; priority: number }) {
  const panel = usePerfPanel((state) => state.panel);
  const session = useRunningGame();
  const game = session?.running.detected ? session.game : null;
  useEffect(() => () => usePerfPanel.setState({ panel: "main" }), []);
  if (panel !== "main" && game) {
    const leave = () => { usePerfPanel.setState({ panel: "main" }); back(); };
    return panel === "opti" ? <OptiMenu game={game} back={leave} priority={priority} /> : <LosslessMenu game={game} back={leave} priority={priority} />;
  }
  return <PerformanceFigures back={back} priority={priority} />;
}

function PerformanceFigures({ back, priority }: { back: () => void; priority: number }) {
  const feed = usePerformanceFeed(true);
  const pinned = usePerformancePinned();
  const session = useRunningGame();
  const lossless = useLosslessScaling();
  const radeon = useRadeonControls(true).filter((control) => AMD_ROWS.includes(control.id))
    .sort((a, b) => AMD_ROWS.indexOf(a.id) - AMD_ROWS.indexOf(b.id));
  const now = Date.now() / 1000;
  const minutes = session ? Math.max(0, Math.floor((now - session.running.startedAt) / 60)) : 0;
  const subtitle = session ? (minutes >= 60
    ? t("{game} · running {h} h {m} min", { game: session.game.name, h: Math.floor(minutes / 60), m: minutes % 60 })
    : t("{game} · running {m} min", { game: session.game.name, m: minutes })) : undefined;
  const vram = memory(feed.vram?.used, feed.vram?.total);
  const ram = feed.ram ? memory(feed.ram.used, feed.ram.total) : null;
  const figures: PanelRow[] = [
    { id: "cpu", kind: "info", label: "CPU", valueText: percent(feed.cpu) },
    { id: "gpu", kind: "info", label: "GPU", valueText: percent(feed.gpu) },
    ...(vram ? [{ id: "vram", kind: "info" as const, label: t("Video memory"), valueText: vram }] : []),
    ...(ram ? [{ id: "ram", kind: "info" as const, label: "RAM", valueText: ram }] : []),
    ...(lossless.running ? [{ id: "lossless", kind: "info" as const, label: "Lossless Scaling", valueText: losslessText(lossless) }] : []),
  ];
  const amd: PanelRow[] = radeon.map((control): PanelRow => control.kind === "toggle"
    ? { id: control.id, kind: "toggle", label: control.label, checked: control.value, run: () => control.set(!control.value),
      detail: control.id === "amd:afmf" && lossless.scaling ? t("Leave it off while Lossless Scaling runs") : undefined }
    : { id: control.id, kind: "level", label: control.id === "amd:chill_max" ? t("Chill frame cap") : control.label,
      value: control.value, max: control.scale.max, valueText: control.scale.text(control.value), adjust: control.adjust });
  const sections: PanelSection[] = [
    { id: "now", title: t("Right now"), rows: figures,
      content: <Trend values={feed.history.map((item) => item.gpu)} label={t("GPU load over the last minute")} /> },
    { id: "settings", title: t("Settings"), rows: [
      { id: "pin", kind: "toggle", label: t("Overlay over the game"), detail: t("Select does the same from the widget"), checked: pinned, run: togglePerformancePin },
      ...amd,
      { id: "power", kind: "action", label: t("Power limit"), detail: t("Opens AMD Software"),
        run: () => void core("tool_open", { tool: "amd-software" }).catch(() => toast(t("Could not open AMD Software"), "warn")) },
    ], note: amd.length ? t("Radeon settings apply to every game.") : undefined },
  ];
  return <CorePanel title={t("Performance")} subtitle={subtitle} sections={sections} back={back} priority={priority}
    hints={[["view", pinned ? "Take off the game" : "Pin over game"]]}
    onAction={(action) => { if (action !== "view") return false; togglePerformancePin(); return true; }} />;
}
