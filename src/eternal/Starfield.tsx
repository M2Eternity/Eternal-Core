// Core's starfield: a slow field of stars on pure black, drawn behind Aster's background art where
// black shows (Vonn's override, docs/eternal/DESIGN.md). Based on Gemini's corrected component
// (19 Dec 2026), with one drawing loop only, Aster's real game and video state, and Core settings.
import { useEffect, useRef } from "react";
import { useCinemaPlayerOpen } from "../cinemaState";
import { useEternal } from "./settings";
import { useAnimationsHeld, useReportVideo } from "./shell/hold";
import { CanonSky } from "./motion/canon";

export type StarfieldDensity = "sparse" | "medium" | "rich";

interface Star {
  x: number; y: number; radius: number; baseAlpha: number; color: string;
  layer: 0 | 1 | 2; twinkles: boolean; twinklePeriod: number; twinklePhase: number;
}

const DENSITY_COUNTS: Record<StarfieldDensity, number> = { sparse: 38, medium: 105, rich: 210 };
const LAYER_PARALLAX = [0.05, 0.12, 0.22] as const;
const DRIFT_ANGLE_RAD = (15 * Math.PI) / 180;
// px/s at 3840 px wide. Gemini's 0.4 was too slow to see on the TV (about one pixel every five
// seconds on a 1920-wide window); 3 moves a star about 1.5 px a second there, slow but visible.
const DRIFT_SPEED_4K = 3;
const FRAME_INTERVAL_MS = 100; // about 10 fps

function pickStarColor(): string {
  const r = Math.random();
  if (r < 0.7) return Math.random() < 0.5 ? "74, 79, 88" : "113, 121, 133";
  if (r < 0.95) return "186, 196, 209";
  return Math.random() < 0.5 ? "138, 33, 47" : "192, 44, 65";
}

function generateStars(count: number, width: number, height: number): Star[] {
  const stars: Star[] = [];
  for (let i = 0; i < count; i++) {
    const layer = (Math.random() < 0.55 ? 0 : Math.random() < 0.8 ? 1 : 2) as 0 | 1 | 2;
    stars.push({
      x: Math.random() * Math.max(width, 1),
      y: Math.random() * Math.max(height, 1),
      radius: layer === 0 ? 1.0 : layer === 1 ? 1.35 : 1.65,
      baseAlpha: layer === 0 ? 0.22 + Math.random() * 0.12 : layer === 1 ? 0.28 + Math.random() * 0.12 : 0.34 + Math.random() * 0.11,
      color: pickStarColor(),
      layer,
      twinkles: Math.random() < 0.25,
      twinklePeriod: 4500 + Math.random() * 4700,
      twinklePhase: Math.random() * Math.PI * 2,
    });
  }
  return stars;
}

export interface StarfieldProps {
  enabled?: boolean;
  density?: StarfieldDensity;
  /** A game or video is on screen: the loop stops (a still frame stays). */
  paused?: boolean;
  parallaxX?: number;
  parallaxY?: number;
  /** The black the stars sit on (Core's OLED black, or Aster's near-black with OLED off). */
  backdrop?: string;
  className?: string;
}

export function Starfield({ enabled = true, density = "sparse", paused = false, parallaxX = 0, parallaxY = 0, backdrop = "#000000", className = "" }: StarfieldProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const starsRef = useRef<Star[]>([]);
  const sizeRef = useRef({ width: 0, height: 0 });
  const parallaxRef = useRef({ x: parallaxX, y: parallaxY });
  const pausedRef = useRef(paused);
  const reducedMotionRef = useRef(false);
  const redrawRef = useRef<(() => void) | null>(null);
  /** Starts the one drawing loop when it may run and isn't running. */
  const startRef = useRef<(() => void) | null>(null);
  pausedRef.current = paused;

  // Canvas, stars, resize and the single ~10 fps loop. Rebuilt only when the field is switched or
  // its density changes; pausing and Windows' reduced motion only stop and restart this loop.
  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d", { alpha: false });
    if (!canvas || !ctx) return;
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotionRef.current = motionQuery.matches;
    sizeRef.current = { width: window.innerWidth, height: window.innerHeight };
    starsRef.current = generateStars(DENSITY_COUNTS[density], sizeRef.current.width, sizeRef.current.height);

    const applyCanvasSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      const prev = sizeRef.current;
      if (prev.width > 0 && prev.height > 0) {
        for (const s of starsRef.current) {
          s.x = (s.x * (w / prev.width)) % Math.max(w, 1);
          s.y = (s.y * (h / prev.height)) % Math.max(h, 1);
        }
      }
      sizeRef.current = { width: w, height: h };
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    let lastStepTime = performance.now();
    const draw = (now: number, advance: boolean) => {
      const { width: w, height: h } = sizeRef.current;
      if (w <= 0 || h <= 0) return;
      const moving = advance && !pausedRef.current && !reducedMotionRef.current;
      if (moving) {
        const dtSec = Math.min(Math.max((now - lastStepTime) / 1000, 0), 1);
        const step = DRIFT_SPEED_4K * (w / 3840) * dtSec;
        const vx = Math.cos(DRIFT_ANGLE_RAD) * step;
        const vy = Math.sin(DRIFT_ANGLE_RAD) * step;
        for (const s of starsRef.current) {
          s.x = (s.x + vx + w) % w;
          s.y = (s.y + vy + h) % h;
        }
      }
      lastStepTime = now;
      ctx.fillStyle = backdrop;
      ctx.fillRect(0, 0, w, h);
      const { x: parX, y: parY } = parallaxRef.current;
      for (const s of starsRef.current) {
        const px = (((s.x - parX * LAYER_PARALLAX[s.layer]) % w) + w) % w;
        const py = (((s.y - parY * LAYER_PARALLAX[s.layer]) % h) + h) % h;
        let alpha = s.baseAlpha;
        if (s.twinkles && moving) {
          const wave = 0.5 + 0.5 * Math.sin((now / s.twinklePeriod) * Math.PI * 2 + s.twinklePhase);
          alpha = s.baseAlpha * (0.2 + 0.8 * wave);
        }
        const rOuter = s.radius * 1.8;
        const grad = ctx.createRadialGradient(px, py, 0, px, py, rOuter);
        grad.addColorStop(0, `rgba(${s.color}, ${alpha.toFixed(3)})`);
        grad.addColorStop(0.5, `rgba(${s.color}, ${(alpha * 0.45).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${s.color}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, rOuter, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    let rafId = 0;
    let lastFrameDraw = 0;
    const tick = (now: number) => {
      if (pausedRef.current || reducedMotionRef.current) { rafId = 0; return; }
      if (now - lastFrameDraw >= FRAME_INTERVAL_MS) {
        lastFrameDraw = now;
        draw(now, true);
      }
      rafId = requestAnimationFrame(tick);
    };
    const start = () => {
      if (rafId || pausedRef.current || reducedMotionRef.current) return;
      lastStepTime = performance.now();
      lastFrameDraw = 0;
      rafId = requestAnimationFrame(tick);
    };
    const redraw = () => draw(performance.now(), false);
    startRef.current = start;
    redrawRef.current = redraw;

    applyCanvasSize();
    redraw();
    start();

    const onResize = () => { applyCanvasSize(); redraw(); };
    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
      redraw();
      start();
    };
    window.addEventListener("resize", onResize);
    motionQuery.addEventListener("change", onMotionChange);
    return () => {
      cancelAnimationFrame(rafId);
      rafId = 0;
      window.removeEventListener("resize", onResize);
      motionQuery.removeEventListener("change", onMotionChange);
      startRef.current = null;
      redrawRef.current = null;
    };
  }, [enabled, density, backdrop]);

  // Unpaused: the same loop starts again (it stops by itself while paused).
  useEffect(() => { if (!paused) startRef.current?.(); }, [paused]);

  // Parallax moved while the loop is stopped: one still frame.
  useEffect(() => {
    parallaxRef.current = { x: parallaxX, y: parallaxY };
    if (pausedRef.current || reducedMotionRef.current) redrawRef.current?.();
  }, [parallaxX, parallaxY]);

  if (!enabled) return null;
  return <canvas ref={canvasRef} aria-hidden="true" className={`core-starfield ${className}`.trim()} style={{ background: backdrop }} />;
}

/** The starfield as Core mounts it in Aster's background: settings, plus a pause while a game's window is in
 *  front of Core, a video plays, or the window is hidden (shell/hold.ts; 1.3.0: not merely because a tracked
 *  program runs somewhere). */
export function CoreStarfield() {
  const enabled = useEternal("starfield");
  const density = useEternal("starfieldDensity");
  useReportVideo(useCinemaPlayerOpen());
  const held = useAnimationsHeld();
  const oled = useEternal("oled");
  return <>
    <Starfield enabled={enabled} density={density} paused={held} backdrop={oled ? "#000000" : "#0b0b0c"} />
    <CanonSky />{/* 1.4.0: Canon Events' snow over the stars (motion/canon.tsx) */}
  </>;
}
