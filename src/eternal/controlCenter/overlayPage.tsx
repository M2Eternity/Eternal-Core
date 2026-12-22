// Core 2.2.0 (board T21Overlay; his 2.0.0 and 2.1.0 tours: "Performance overlay like in core legacy, should be scrollable
// in the widget", "Settings to skip all launchers before game start if possible"): Now Playing's second page, turned to
// with the right stick. The overlay's levels as Core Legacy listed them (Off, FPS only, FPS and frame time, Full), picked
// on the card: A enters the list, up and down choose, and the level shows at once, live, in its own corner of the screen.
// Under the levels: Corner (where it sits) and Skip launchers (Settings › Library's switch, the same setting), which
// says what it can't skip. Look and colour stay in Start's quick settings.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { patchAster } from "../../aster";
import { t } from "../../i18n";
import { useInput } from "../../input";
import { useHints, type Hint } from "../../components/Hints";
import { toast, useStore } from "../../store";
import { OverlayFigures, type OverlayFrame } from "../perf/Figures";
import "../perf/overlay.css";
import { POSITIONS, POSITION_NAMES, setOverlayLook, useFps, useOverlayLook, type OverlayLevel } from "../perf/state";
import { setGamePrefs, useGamePref } from "../game/prefs";
import { useReducedMotionSetting } from "../shell/marks";
import { setWidgetOwnsPad } from "./controls";
import { usePerformanceFeed } from "./performance";
import { SKIP_NOTE } from "./perfTiles";
import { ICONS } from "./xpanel";
import { overlayRowIds } from "./cc22";

type Choice = OverlayLevel | "off";
type Row = { id: string; title: string; sub: string; level?: Choice };

const LEVEL_ROWS: { level: Choice; title: string; sub: string }[] = [
  { level: "off", title: "Off", sub: "Nothing on screen" },
  { level: "fps", title: "FPS only", sub: "One small number" },
  { level: "graph", title: "FPS and frame time", sub: "With a frame-time line" },
  // 1.4.0's middle level, listed only while it's the one in use, so a saved choice still reads.
  { level: "compact", title: "FPS, CPU and GPU", sub: "Two figures more" },
  { level: "full", title: "Full", sub: "CPU, GPU, memory and frame time" },
];

const saveFailed = () => toast(t("Could not save settings"), "warn");

/** The level in use: Off while the overlay isn't pinned over the game. */
function useLevel(): Choice {
  const pinned = useStore((state) => !!state.settings?.aster?.corePerformancePinned);
  const look = useOverlayLook();
  return pinned ? look.level : "off";
}

function chooseLevel(level: Choice, current: Choice) {
  if (level === current) return;
  if (level === "off") { void patchAster({ corePerformancePinned: false }).catch(saveFailed); return; }
  setOverlayLook("level", level);
  if (current === "off") void patchAster({ corePerformancePinned: true }).catch(saveFailed);
}

function useFrameTimes(frameMs: number | null | undefined) {
  const [history, setHistory] = useState<number[]>([]);
  useEffect(() => { if (frameMs != null && Number.isFinite(frameMs)) setHistory((list) => [...list, frameMs].slice(-48)); }, [frameMs]);
  return history;
}

/** The overlay itself, live, where it will sit on the screen (drawn over the Control Center while the page is up). */
function LivePreview({ host, level }: { host: Document; level: OverlayLevel }) {
  const look = useOverlayLook();
  const feed = usePerformanceFeed(true);
  const { reading, status } = useFps(true);
  const history = useFrameTimes(reading?.frameMs);
  const reduced = useReducedMotionSetting();
  const frame: OverlayFrame = {
    level, style: look.style, position: look.position, colour: look.colour,
    fps: reading?.fps, low: reading?.low, frameMs: reading?.frameMs,
    cpu: feed.cpu, gpu: feed.gpu, ram: feed.ram ? 100 * feed.ram.used / feed.ram.total : null,
    ramUsed: feed.ram?.used, ramTotal: feed.ram?.total, vramUsed: feed.vram?.used, vramTotal: feed.vram?.total,
    history, fpsNote: status && !status.ready ? t("Frame rates need a one-time approval") : null,
  };
  return createPortal(<div className={`core-ovl-preview${reduced ? " is-still" : ""}`} aria-hidden="true">
    <OverlayFigures frame={frame} />
  </div>, host.body);
}

export function OverlayPage({ active, priority }: { active: boolean; priority: number }) {
  const current = useLevel();
  const look = useOverlayLook();
  const skip = useGamePref("skipLaunchers");
  const [armed, setArmed] = useState(false);
  const [focus, setFocus] = useState<string>(`level:${current}`);
  const list = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<Document | null>(null);
  useEffect(() => { setHost(anchor.current?.ownerDocument ?? null); }, []);
  useEffect(() => { if (!active) setArmed(false); }, [active]);
  useEffect(() => {
    setWidgetOwnsPad("activity", armed ? { inside: true, busy: false } : null);
    return () => setWidgetOwnsPad("activity", null);
  }, [armed]);

  const rows: Row[] = overlayRowIds(current).map((id) => {
    if (id === "corner") return { id, title: "Corner", sub: "Where it sits" };
    if (id === "skip") return { id, title: "Skip launchers", sub: SKIP_NOTE };
    const level = LEVEL_ROWS.find((row) => `level:${row.level}` === id)!;
    return { id, title: level.title, sub: level.sub, level: level.level };
  });
  const at = Math.max(0, rows.findIndex((row) => row.id === focus));
  const row = rows[at];
  // Keep the focused row in view as the list scrolls in the card.
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-core-row="${CSS.escape(row.id)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [row.id]);
  // Entering the list starts on the level in use.
  useEffect(() => { if (armed) setFocus(`level:${current}`); }, [armed]); // eslint-disable-line react-hooks/exhaustive-deps

  const stepCorner = (direction: -1 | 1) => {
    const next = POSITIONS[(POSITIONS.indexOf(look.position) + direction + POSITIONS.length) % POSITIONS.length];
    setOverlayLook("position", next);
  };
  const press = (target: Row) => {
    if (target.level) return chooseLevel(target.level, current);
    if (target.id === "corner") return stepCorner(1);
    if (target.id === "skip") return void setGamePrefs({ skipLaunchers: !skip }).catch(saveFailed);
  };
  useInput((action, repeat) => {
    if (action === "a") {
      if (repeat) return "silent";
      if (!armed) { setArmed(true); return; }
      press(row);
      return;
    }
    if (!armed) return false;
    if (action === "b") { if (!repeat) setArmed(false); return; }
    if (action === "up" || action === "down") {
      const next = rows[at + (action === "up" ? -1 : 1)];
      if (!next) return "edge";
      setFocus(next.id);
      // A level shows the moment it's chosen.
      if (next.level) chooseLevel(next.level, current);
      return;
    }
    if ((action === "left" || action === "right") && row.id === "corner") { stepCorner(action === "left" ? -1 : 1); return; }
    if (action === "left" || action === "right") return "edge";
    return false;
  }, priority + 2, active);
  const hints: Hint[] = armed
    ? [["dpad", "Choose", true], ["a", row.id === "skip" ? "Switch" : row.id === "corner" ? "Next corner" : "Choose"], ["b", "Back"]]
    : [["a", "Choose a level"], ["r3", "Pages", true], ["menu", "Quick settings"]];
  useHints(hints, priority + 2, active);

  const showing = (level?: Choice) => level === current;
  return <div className={`core-np-ovl${armed ? " is-armed" : ""}`} ref={anchor}>
    <span className="core-np-ovl-label">{t("FPS overlay")}</span>
    <div className="core-np-ovl-list" ref={list}>
      {rows.map((item) => {
        const on = armed && item.id === row.id;
        const value = item.id === "corner" ? t(POSITION_NAMES[look.position]) : item.id === "skip" ? t(skip ? "On" : "Off") : null;
        const icon = item.id === "corner" ? ICONS.corner : item.id === "skip" ? ICONS.skip : null;
        return <div key={item.id} data-core-row={item.id} className={`core-np-ovl-row${on ? " is-focused" : ""}${item.id === "skip" ? " is-tall" : ""}`}>
          {icon ? <span className="core-np-ovl-icon">{icon}</span> : <span className={`core-np-ovl-radio${showing(item.level) ? " is-on" : ""}`} />}
          <span className="core-np-ovl-copy"><strong>{t(item.title)}</strong><small>{t(item.sub)}</small></span>
          {value != null ? <span className="core-vpill">{value}</span>
            : <span className="core-np-ovl-state">{showing(item.level) ? t("Showing") : ""}</span>}
        </div>;
      })}
    </div>
    {active && current !== "off" && host && <LivePreview host={host} level={current} />}
  </div>;
}

/** Two dots for Now Playing's pages (page one: the game; page two: the overlay). */
export function NowPlayingDots({ page, className = "" }: { page: 0 | 1; className?: string }) {
  return <span className={`core-slot-dots core-np-dots ${className}`} aria-label={t("Page {n} of {total}", { n: page + 1, total: 2 })}>
    <i className={page === 0 ? "is-on" : ""} /><i className={page === 1 ? "is-on" : ""} />
  </span>;
}
