// Core's Performance widget (approved 19 Dec, PerfOpen.dc.html): CPU and GPU load, RAM and video memory,
// and Lossless Scaling's state when it runs. Select on the widget pins a compact readout to Core's header;
// Select again unpins it. The opened view adds the Radeon controls Aster's AMD link really offers.
//
// Only figures Windows gives Core without extra tools are shown: CPU, GPU load and RAM from Aster's own
// system monitor, video memory from Windows' counters (src-tauri/src/eternal/performance.rs). Frame rate
// and temperatures need a driver or capture tool Core doesn't have, so they are left out, never guessed.
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo } from "react";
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

/** The card on the page of widgets. */
export function PerformancePreview({ active, priority }: { active: boolean; priority: number }) {
  const feed = usePerformanceFeed(true);
  const pinned = usePerformancePinned();
  const session = useRunningGame();
  const lossless = useLosslessScaling();
  useInput((action, repeat) => {
    if (action !== "view" || repeat) return false;
    togglePerformancePin();
    return "silent";
  }, priority, active);
  const vram = memory(feed.vram?.used, feed.vram?.total);
  const ram = feed.ram ? memory(feed.ram.used, feed.ram.total) : null;
  const context = [session?.game.name, lossless.running && t("Lossless Scaling: {state}", { state: losslessText(lossless) })].filter(Boolean).join(" · ");
  if (!isTauri || (feed.failed && feed.cpu == null && feed.gpu == null)) {
    return <div className="cc-widget-state"><p>{t("Performance figures are unavailable")}</p></div>;
  }
  return <div className="core-perf">
    <div className="core-perf-hero">
      <strong>{percent(feed.gpu)}</strong>
      <span>{context ? `${t("GPU load")} · ${context}` : t("GPU load")}</span>
    </div>
    <Trend values={feed.history.map((item) => item.gpu)} label={t("GPU load over the last minute")} />
    <dl className="core-perf-grid">
      <div><dt>CPU</dt><dd>{percent(feed.cpu)}</dd></div>
      <div><dt>GPU</dt><dd>{percent(feed.gpu)}</dd></div>
      {vram && <div><dt>VRAM</dt><dd>{vram}</dd></div>}
      {ram && <div><dt>RAM</dt><dd>{ram}</dd></div>}
    </dl>
    <span className="core-perf-hint">{t(pinned ? "Select unpins it from the header" : "Select pins it to the header")}</span>
  </div>;
}

/** Select's hint on the focused Performance card. */
export function usePerformanceHints(focused: boolean): Hint[] {
  const pinned = usePerformancePinned();
  return focused ? [["view", pinned ? "Unpin" : "Pin to header"]] : [];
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

/** The opened widget. */
export function PerformancePage({ back, priority }: { back: () => void; priority: number }) {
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
      { id: "pin", kind: "toggle", label: t("Pin to header"), detail: t("Select does the same from the widget"), checked: pinned, run: togglePerformancePin },
      ...amd,
      { id: "power", kind: "action", label: t("Power limit"), detail: t("Opens AMD Software"),
        run: () => void core("tool_open", { tool: "amd-software" }).catch(() => toast(t("Could not open AMD Software"), "warn")) },
    ], note: amd.length ? t("Radeon settings apply to every game.") : undefined },
  ];
  return <CorePanel title={t("Performance")} subtitle={subtitle} sections={sections} back={back} priority={priority}
    hints={[["view", pinned ? "Unpin" : "Pin to header"]]}
    onAction={(action) => { if (action !== "view") return false; togglePerformancePin(); return true; }} />;
}
