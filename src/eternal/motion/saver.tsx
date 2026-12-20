// Core 1.4.0: the screensaver, rebuilt for Core (T13Saver, signed off 20 Dec). When Aster's resting screen comes
// up (its "is-ambient", after the quiet spell set in Settings), Core shows its own instead of the trailers: the orb
// bounces over the stars, keeping time with the music; once a minute the stars gather into the time, hold with the
// date and weather, and scatter back. Each corner the orb hits today lights a crimson bracket (kept for the day, as
// in Core Legacy); the fourth plays the finale: lines run in from the four corners, the orb glides to the middle,
// opens into the keyhole and the beam fires up the screen in a burst of stars, then it's back to the bounce.
//
// The bounce is planned, not left to chance: from a corner, the orb takes a path of whole legs that ends in another
// corner some 40 to 70 seconds later, so corners come now and then rather than never. Any press wakes it (Aster's
// own wake). Reduce Motion: the orb and the time, still. Settings › General › Screensaver chooses Core's or Aster's.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { dateText, timeText } from "../../clock";
import { t } from "../../i18n";
import { usePlayback } from "../../nowPlaying";
import { useStore } from "../../store";
import { useShellWeather } from "../../components/TopBarWeather";
import { CoreOrb } from "../shell/CoreOrb";
import { Starfield } from "../Starfield";
import { useEternal } from "../settings";
import { lgtvScreensaverOff } from "./lgtv";
import { rem, useCoreMarks, useReducedMotionSetting } from "./common";
import "./motion.css";

// ---- When it shows -------------------------------------------------------------------------------------------

function useAppAmbient(): boolean {
  const [ambient, setAmbient] = useState(false);
  useEffect(() => {
    let observer: MutationObserver | null = null;
    let timer = 0;
    const attach = () => {
      const app = document.querySelector(".app");
      if (!app) { timer = window.setTimeout(attach, 1000); return; }
      const read = () => setAmbient(app.classList.contains("is-ambient"));
      read();
      observer = new MutationObserver(read);
      observer.observe(app, { attributes: true, attributeFilter: ["class"] });
    };
    attach();
    return () => { observer?.disconnect(); window.clearTimeout(timer); };
  }, []);
  return ambient;
}

/** True while Core's screensaver is the one chosen (App.tsx skips Aster's trailers then). */
export function coreSaverChosen(prefs: { eternal?: { saverStyle?: string; asterMode?: boolean } } | undefined): boolean {
  return (prefs?.eternal?.saverStyle ?? "core") === "core" && !prefs?.eternal?.asterMode;
}

export function CoreSaver() {
  const ambient = useAppAmbient();
  const marks = useCoreMarks();
  const style = useEternal("saverStyle");
  if (!ambient || !marks || style !== "core") return null;
  return createPortal(<SaverScene />, document.body);
}

// ---- Corners kept for the day ----------------------------------------------------------------------------------

type Corner = 0 | 1 | 2 | 3; // top left, top right, bottom right, bottom left
const cornerOf = (cx: number, cy: number): Corner => (cy ? (cx ? 2 : 3) : (cx ? 1 : 0)) as Corner;
const STORE_KEY = "core-saver-corners";
const today = () => new Date().toDateString();
function loadCorners(): Corner[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null") as { day: string; hit: Corner[] } | null;
    return saved?.day === today() ? saved.hit : [];
  } catch { return []; }
}
function saveCorners(hit: Corner[]) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify({ day: today(), hit })); } catch { /* storage unavailable */ }
}

// ---- The planned bounce ----------------------------------------------------------------------------------------

type Leg = { t0: number; T: number; a: number; b: number; cx: 0 | 1; cy: 0 | 1 };
const gcd = (x: number, y: number): number => y ? gcd(y, x % y) : x;

/** A path from corner (cx, cy) to another corner: a horizontal legs and b vertical ones in T seconds. Odd legs end
 *  on the far side, so the parities pick the corner; a and b share no factor, so no corner comes sooner. */
function planLeg(t0: number, cx: 0 | 1, cy: 0 | 1, width: number, height: number, avoid: Corner[]): Leg {
  const r = rem();
  const vx = 9.5 * r, vy = 8.2 * r;
  const targets = ([[1, 0], [0, 1], [1, 1]] as const).map(([fx, fy]) => ({ fx, fy, corner: cornerOf(fx ? 1 - cx : cx, fy ? 1 - cy : cy) }));
  const fresh = targets.filter((target) => !avoid.includes(target.corner));
  const pick = (fresh.length ? fresh : targets)[Math.floor(Math.random() * (fresh.length || targets.length))];
  const T = 40 + Math.random() * 30;
  let a = Math.max(1, Math.round(T * vx / Math.max(1, width)));
  let b = Math.max(1, Math.round(T * vy / Math.max(1, height)));
  if ((a % 2) !== pick.fx) a += 1;
  if ((b % 2) !== pick.fy) b += 1;
  while (gcd(a, b) !== 1) b += 2;
  return { t0, T: Math.max(a * width / vx, b * height / vy, 10), a, b, cx, cy };
}

function legPosition(leg: Leg, time: number, width: number, height: number) {
  const along = (legs: number, start: 0 | 1, span: number) => {
    const p = Math.max(0, Math.min(legs, (time - leg.t0) / leg.T * legs));
    const index = Math.min(legs - 1, Math.floor(p));
    const frac = p - index;
    const f = index % 2 === 0 ? frac : 1 - frac;
    const fromStart = (legs > 0 && p >= legs) ? (legs % 2 ? 1 : 0) : f;
    return (start ? 1 - fromStart : fromStart) * span;
  };
  return { x: along(leg.a, leg.cx, width), y: along(leg.b, leg.cy, height) };
}

// ---- The star clock --------------------------------------------------------------------------------------------

const FONT: Record<string, string[]> = {
  "0": [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
  "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
  "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
  "3": [".###.", "#...#", "....#", "..##.", "....#", "#...#", ".###."],
  "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  "6": [".###.", "#....", "#....", "####.", "#...#", "#...#", ".###."],
  "7": ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
  "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  "9": [".###.", "#...#", "#...#", ".####", "....#", "#...#", ".###."],
  ":": [".", ".", "#", ".", "#", ".", "."],
};
type Dot = { tx: number; ty: number; sx: number; sy: number; crimson: boolean; o: number };

function clockDots(text: string, width: number, height: number, minute: number): { dots: Dot[]; box: { x: number; y: number; w: number; h: number } } {
  const pitch = 2.6 * rem();
  const glyphs = text.split("").filter((ch) => FONT[ch]);
  const total = glyphs.reduce((sum, ch) => sum + (FONT[ch][0].length + 1) * pitch, -pitch);
  // The clock forms a little to one side each minute.
  const drift = ((minute * 37) % 7 - 3) * 2.5 * rem();
  const x0 = width / 2 - total / 2 + drift, y0 = height * .4 - 3 * pitch;
  const dots: Dot[] = [];
  let x = x0;
  for (const ch of glyphs) {
    FONT[ch].forEach((line, row) => line.split("").forEach((cell, column) => {
      if (cell !== "#") return;
      dots.push({ tx: x + column * pitch, ty: y0 + row * pitch, sx: 30 + Math.random() * (width - 60), sy: 30 + Math.random() * (height - 60),
        crimson: dots.length % 7 === 3, o: .35 + Math.random() * .2 });
    }));
    x += (FONT[ch][0].length + 1) * pitch;
  }
  return { dots, box: { x: x0, y: y0, w: total, h: 6 * pitch } };
}

const GATHER = 2300, HOLD = 4000, SCATTER = 2300;
const easeInOut = (k: number) => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;

// ---- The scene ---------------------------------------------------------------------------------------------------

function SaverScene() {
  const reduced = useReducedMotionSetting();
  const clockEvery = useEternal("saverClock");
  const finaleOn = useEternal("saverFinale");
  const nowPlayingOn = useEternal("saverNowPlaying");
  const dimAfter = useEternal("saverDim");
  const tvOffAfter = useEternal("saverTvOff");
  const timeFormat = useStore((state) => state.settings?.aster?.timeFormat);
  const dateFormat = useStore((state) => state.settings?.aster?.dateFormat);
  const weather = useShellWeather();
  const playback = usePlayback(undefined, nowPlayingOn);
  const music = !!playback.playing && !!playback.title;

  const orb = useRef<HTMLDivElement>(null);
  const clock = useRef<HTMLCanvasElement>(null);
  const [hit, setHit] = useState<Corner[]>(loadCorners);
  const [flash, setFlash] = useState<Corner | null>(null);
  const [finale, setFinale] = useState(0);
  const [keyhole, setKeyhole] = useState(false);
  const [clockUp, setClockUp] = useState<{ text: string; date: string } | null>(null);
  const [dim, setDim] = useState(false);
  const hitRef = useRef(hit);
  hitRef.current = hit;

  // Dim over time, and the TV off after a long while (only while it shows Core: lgtv.rs's rule).
  useEffect(() => {
    const timers: number[] = [];
    if (dimAfter > 0) timers.push(window.setTimeout(() => setDim(true), dimAfter * 60_000));
    if (tvOffAfter > 0) timers.push(window.setTimeout(() => void lgtvScreensaverOff(), tvOffAfter * 60_000));
    return () => timers.forEach(window.clearTimeout);
  }, [dimAfter, tvOffAfter]);

  // The bounce, the finale's flight and the star clock, on one loop at about 30 frames a second.
  useEffect(() => {
    const node = orb.current, canvas = clock.current;
    const context = canvas?.getContext("2d");
    if (!node || !canvas || !context) return;
    let frame = 0, lastDraw = 0;
    const size = () => ({ w: window.innerWidth, h: window.innerHeight, s: node.offsetWidth || 11 * rem() });
    const start = performance.now() / 1000;
    let { w, h, s } = size();
    let leg = planLeg(start - 4, 0, 0, w - s, h - s, hitRef.current);
    let flight: { from: { x: number; y: number }; at: number; corner: { x: number; y: number } } | null = null;
    let clockState: { shownAt: number; dots: Dot[]; text: string; minute: number } | null = null;
    let lastMinuteShown = -1;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const fitCanvas = () => {
      canvas.width = Math.round(window.innerWidth * ratio);
      canvas.height = Math.round(window.innerHeight * ratio);
    };
    fitCanvas();
    const place = (x: number, y: number, scale = 1) => { node.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`; };

    const drawClock = (now: number) => {
      const { w: width, h: height } = size();
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      if (!clockState) return;
      const since = now - clockState.shownAt;
      const k = reduced ? 1 : since < GATHER ? easeInOut(since / GATHER) : since < GATHER + HOLD ? 1
        : since < GATHER + HOLD + SCATTER ? 1 - easeInOut((since - GATHER - HOLD) / SCATTER) : 0;
      const dot = .35 * rem();
      for (const d of clockState.dots) {
        const x = d.sx + (d.tx - d.sx) * k, y = d.sy + (d.ty - d.sy) * k;
        const radius = dot * (.45 + .55 * k);
        const alpha = d.o + (1 - d.o) * k;
        context.fillStyle = d.crimson ? `rgba(255, 138, 156, ${alpha})` : `rgba(255, 255, 255, ${alpha})`;
        context.shadowColor = d.crimson ? "rgba(224, 49, 74, .7)" : "rgba(255, 255, 255, .5)";
        context.shadowBlur = 8 * k;
        context.beginPath();
        context.arc(x, y, radius, 0, Math.PI * 2);
        context.fill();
      }
      context.shadowBlur = 0;
    };

    const tick = (ms: number) => {
      frame = requestAnimationFrame(tick);
      if (ms - lastDraw < 32) return;
      lastDraw = ms;
      ({ w, h, s } = size());
      const now = ms / 1000;
      const travelW = Math.max(1, w - s), travelH = Math.max(1, h - s);

      // The star clock: every minute (or five), six seconds in.
      if (clockEvery !== "off") {
        const date = new Date();
        const minute = date.getHours() * 60 + date.getMinutes();
        const due = date.getSeconds() >= 6 && (clockEvery === "1" || minute % 5 === 0) && minute !== lastMinuteShown;
        if (due && !flight) {
          lastMinuteShown = minute;
          const text = timeText(date, timeFormat).replace(/\s?[AaPp]\.?[Mm]\.?$/u, "").replace(/[^\d:]/gu, "").replace(/^0(\d)/u, "$1");
          clockState = { shownAt: ms, dots: clockDots(text, w, h, minute).dots, text, minute };
          setClockUp({ text, date: dateText(date, dateFormat === "system" || !dateFormat ? "weekdayLong" : dateFormat) });
        }
        if (clockState && ms - clockState.shownAt > GATHER + HOLD + 400) setClockUp(null);
        if (clockState && ms - clockState.shownAt > GATHER + HOLD + SCATTER + 200 && !reduced) {
          // Scattered back: they stay as faint stars until the next minute.
          clockState = { ...clockState, shownAt: -1e9 };
        }
      }
      drawClock(ms);

      if (reduced) { place(travelW / 2, travelH * .62); return; }

      // The finale's flight: to the middle, bigger; then back to the corner it came from.
      if (flight) {
        const since = now - flight.at;
        const centre = { x: travelW / 2, y: travelH / 2 };
        const glide = (from: { x: number; y: number }, to: { x: number; y: number }, k: number) =>
          ({ x: from.x + (to.x - from.x) * easeInOut(k), y: from.y + (to.y - from.y) * easeInOut(k) });
        if (since < .25) place(flight.from.x, flight.from.y);
        else if (since < 1.4) { const p = glide(flight.from, centre, (since - .25) / 1.15); place(p.x, p.y, 1 + 1.6 * easeInOut((since - .25) / 1.15)); }
        else if (since < 6.0) place(centre.x, centre.y, 2.6);
        else if (since < 7.4) { const p = glide(centre, flight.corner, (since - 6) / 1.4); place(p.x, p.y, 2.6 - 1.6 * easeInOut((since - 6) / 1.4)); }
        else {
          const cx = flight.corner.x > travelW / 2 ? 1 : 0, cy = flight.corner.y > travelH / 2 ? 1 : 0;
          leg = planLeg(now, cx as 0 | 1, cy as 0 | 1, travelW, travelH, []);
          flight = null;
        }
        return;
      }

      const p = legPosition(leg, now, travelW, travelH);
      place(p.x, p.y);
      if (now - leg.t0 >= leg.T) {
        // A corner: light its bracket; the fourth of the day plays the finale.
        const cx = (leg.a % 2 ? 1 - leg.cx : leg.cx) as 0 | 1, cy = (leg.b % 2 ? 1 - leg.cy : leg.cy) as 0 | 1;
        const corner = cornerOf(cx, cy);
        const next = hitRef.current.includes(corner) ? hitRef.current : [...hitRef.current, corner];
        setFlash(corner);
        window.setTimeout(() => setFlash(null), 1300);
        if (next.length === 4 && finaleOn) {
          flight = { from: p, at: now, corner: { x: cx * travelW, y: cy * travelH } };
          setFinale((count) => count + 1);
          window.setTimeout(() => setKeyhole(true), 1400);
          window.setTimeout(() => setKeyhole(false), 4400);
          window.setTimeout(() => { setHit([]); saveCorners([]); }, 6600);
          setHit(next);
          saveCorners(next);
        } else {
          setHit(next.length === 4 && !finaleOn ? [] : next);
          saveCorners(next.length === 4 && !finaleOn ? [] : next);
          leg = planLeg(now, cx, cy, travelW, travelH, next);
        }
      }
    };
    frame = requestAnimationFrame(tick);
    const resize = () => fitCanvas();
    window.addEventListener("resize", resize);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("resize", resize); };
  }, [reduced, clockEvery, finaleOn, timeFormat, dateFormat]);

  const weatherText = weather ? weather.temperature : "";
  const corners = useMemo(() => (["tl", "tr", "br", "bl"] as const), []);
  return <div className="core-saver" data-dim={dim || undefined} data-clock={clockUp ? "" : undefined} aria-label={t("Screensaver")} role="img">
    <Starfield density="medium" backdrop="#000000" className="core-saver-sky" paused={reduced} />
    <canvas ref={clock} className="core-saver-clock" aria-hidden="true" />
    {clockUp && <div className="core-saver-date">{[clockUp.date, weatherText].filter(Boolean).join(" · ")}</div>}
    {corners.map((name, index) => <span key={name} className={`core-saver-corner is-${name}`}
      data-on={hit.includes(index as Corner) || undefined} data-flash={flash === index || undefined} aria-hidden="true" />)}
    {finale > 0 && !reduced && <SaverFinale key={finale} />}
    <div ref={orb} className="core-saver-orb">
      <CoreOrb mood={music ? "music" : "rest"} form={keyhole ? "keyhole" : "orb"} box="full" className="core-saver-mark" still={reduced} />
    </div>
    {nowPlayingOn && music && <div className="core-saver-np">
      <div className="core-saver-np-text">
        <div className="core-saver-np-title">{playback.title}</div>
        {playback.artist && <div className="core-saver-np-artist">{playback.artist}</div>}
      </div>
    </div>}
  </div>;
}

/** The finale's light: lines from the four corners, the beam up the screen, the burst of stars and the ring. */
function SaverFinale() {
  const sparks = useMemo(() => Array.from({ length: 30 }, (_, index) => {
    const angle = 2 * Math.PI * index / 30 + (Math.random() - .5) * .16;
    const distance = 9 + Math.random() * 11;
    return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance * .75, size: [.25, .3, .38, .5][index % 4], white: index % 3 === 0 };
  }), []);
  return <div className="core-saver-finale" aria-hidden="true">
    <svg className="core-saver-runs" viewBox="0 0 100 100" preserveAspectRatio="none">
      {[[0, 0], [100, 0], [100, 100], [0, 100]].map(([x, y]) => <line key={`${x}${y}`} x1={x} y1={y} x2="50" y2="50" pathLength={1} />)}
    </svg>
    <span className="core-saver-flash" />
    <span className="core-saver-beam" />
    {sparks.map((spark, index) => <i key={index} className={`core-saver-spark${spark.white ? " is-white" : ""}`}
      style={{ "--x": `${spark.x}rem`, "--y": `${spark.y}rem`, width: `${spark.size}rem`, height: `${spark.size}rem` } as CSSProperties} />)}
    <span className="core-saver-ring" />
  </div>;
}
