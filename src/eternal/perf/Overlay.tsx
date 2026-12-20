// The page in Core's performance overlay window over games (1.4.0, T13Overlay; src-tauri/src/eternal/
// perf_overlay.rs). It only draws what the window's owner sends each second: three levels (FPS only, Compact,
// Full) in three looks (Glass, OLED, Transparent), at the top left of the game's screen.
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import "./overlay.css";

type Frame = {
  level: "fps" | "compact" | "full"; style: "glass" | "oled" | "transparent";
  fps?: number | null; low?: number | null; frameMs?: number | null;
  cpu?: number | null; gpu?: number | null; ram?: number | null;
  ramUsed?: number | null; ramTotal?: number | null; vramUsed?: number | null; vramTotal?: number | null;
  history: number[]; lossless?: string | null; opti?: string | null; fpsNote?: string | null;
  /** The screen's height against 1080 lines, in physical pixels. */
  scale: number;
};

const pct = (value?: number | null) => value == null ? "–" : `${Math.round(value)}%`;
const GB = 1024 ** 3;
const gb = (used?: number | null, total?: number | null) => used == null || total == null ? "–"
  : `${Math.round(used / GB * 10) / 10} of ${Math.round(total / GB)} GB`;

function Graph({ values }: { values: number[] }) {
  if (values.length < 2) return <svg className="core-ovl-graph" viewBox="0 0 348 60" aria-hidden="true" />;
  const top = Math.max(...values) * 1.15 || 1;
  const step = 348 / 59;
  const offset = (60 - values.length) * step;
  const points = values.map((value, index) => `${(offset + index * step).toFixed(1)},${(58 - value / top * 54).toFixed(1)}`).join(" ");
  return <svg className="core-ovl-graph" viewBox="0 0 348 60" aria-hidden="true">
    <line x1="0" y1="30" x2="348" y2="30" className="core-ovl-mid" />
    <polyline points={points} fill="none" />
  </svg>;
}

export function PerfOverlay() {
  const [frame, setFrame] = useState<Frame | null>(null);
  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    const stop = listen<Frame>("core-perf-overlay", ({ payload }) => setFrame(payload), { target: "core-perf-overlay" });
    return () => { void stop.then((unlisten) => unlisten()); };
  }, []);
  // The window is placed in physical pixels; 16 board pixels at 1080p are 16 × scale of them.
  useEffect(() => {
    if (frame?.scale) document.documentElement.style.fontSize = `${16 * frame.scale / (window.devicePixelRatio || 1)}px`;
  }, [frame?.scale]);
  if (!frame) return null;
  const fps = frame.fps != null ? Math.round(frame.fps) : null;
  const look = `core-ovl is-${frame.style}`;
  if (frame.level === "fps") return <div className={`${look} is-fps`}>
    <b>{fps ?? "–"}</b><span className="k">FPS</span>
    {fps == null && frame.fpsNote && <small>{frame.fpsNote}</small>}
  </div>;
  if (frame.level === "compact") return <div className={`${look} is-compact`}>
    <span><b>{fps ?? "–"}</b> <span className="k">FPS</span></span>
    <span><span className="k">CPU</span> {pct(frame.cpu)}</span>
    <span><span className="k">GPU</span> {pct(frame.gpu)}</span>
    <span><span className="k">RAM</span> {pct(frame.ram)}</span>
    {frame.frameMs != null && <span>{frame.frameMs} <span className="k">MS</span></span>}
  </div>;
  return <div className={`${look} is-full`}>
    <div className="core-ovl-top"><b>{fps ?? "–"}</b><span className="k">FPS</span>
      {frame.low != null ? <span className="core-ovl-low">1% low {Math.round(frame.low)}</span> : frame.fpsNote && <span className="core-ovl-low">{frame.fpsNote}</span>}</div>
    <Graph values={frame.history} />
    <div className="core-ovl-time"><span>Frame time</span><span>{frame.frameMs != null ? `${frame.frameMs} ms` : "–"}</span></div>
    <div className="core-ovl-row"><span className="k">CPU</span><span>{pct(frame.cpu)}</span></div>
    <div className="core-ovl-row"><span className="k">GPU</span><span>{pct(frame.gpu)}</span></div>
    {frame.vramTotal != null && <div className="core-ovl-row"><span className="k">VRAM</span><span>{gb(frame.vramUsed, frame.vramTotal)}</span></div>}
    <div className="core-ovl-row"><span className="k">RAM</span><span>{gb(frame.ramUsed, frame.ramTotal)}</span></div>
    {(frame.lossless || frame.opti) && <div className="core-ovl-rule" />}
    {frame.lossless && <div className="core-ovl-row"><span className="k">LOSSLESS</span><span>{frame.lossless}</span></div>}
    {frame.opti && <div className="core-ovl-row"><span className="k">OPTISCALER</span><span>{frame.opti}</span></div>}
  </div>;
}
