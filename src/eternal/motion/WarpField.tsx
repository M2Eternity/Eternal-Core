// Core 1.4.0: the stars of boot, sleep and Warp, on one canvas. A field of stars with a few crimson ones (as in
// Core's starfield) that can fly in from beyond the edges and settle (boot), streak into a point (Warp's hand-off
// to the game), streak out of it (Warp covering a closing game) or slow and dim to black (sleep). Each move runs
// once over its duration and the loop stops; Reduce Motion draws the end at once.
import { useEffect, useRef } from "react";
import { reducedMotion } from "./common";

export type WarpMode = "rest" | "in" | "toCentre" | "fromCentre" | "settle";

type Star = { x: number; y: number; r: number; a: number; color: string; crimson: boolean };

const ease = {
  out: (t: number) => 1 - Math.pow(1 - t, 3),
  in: (t: number) => t * t * t,
  inOut: (t: number) => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
};

function makeStars(width: number, height: number, crimson: number): Star[] {
  const count = Math.round(150 * Math.max(.5, (width * height) / (1920 * 1080)));
  const stars: Star[] = [];
  for (let i = 0; i < count; i++) {
    const layer = Math.random();
    const bright = Math.random() < .3;
    stars.push({
      x: Math.random(), y: Math.random(),
      r: layer < .55 ? 1 : layer < .85 ? 1.4 : 1.9,
      a: bright ? .75 + Math.random() * .25 : .3 + Math.random() * .3,
      color: bright ? "244, 244, 241" : Math.random() < .5 ? "186, 196, 209" : "140, 150, 164",
      crimson: false,
    });
  }
  for (let i = 0; i < crimson; i++) {
    stars.push({ x: Math.random(), y: Math.random(), r: 1.6 + Math.random() * 1.2, a: .9, color: "255, 92, 119", crimson: true });
  }
  return stars;
}

/** Scale of a star's distance from the origin, and the field's opacity, at progress t (0 to 1). */
function pose(mode: WarpMode, t: number): { s: number; alpha: number; dx: number } {
  switch (mode) {
    case "in": return { s: 1 + 1.6 * (1 - ease.out(t)), alpha: Math.min(1, t * 2.4), dx: 0 };
    case "toCentre": return { s: 1 - .72 * ease.in(t), alpha: t < .82 ? 1 : 1 - (t - .82) / .18, dx: 0 };
    case "fromCentre": return { s: .28 + .72 * ease.out(t), alpha: Math.min(1, t * 3), dx: 0 };
    case "settle": return { s: 1, alpha: 1 - ease.inOut(t), dx: -40 * ease.out(t) };
    default: return { s: 1, alpha: 1, dx: 0 };
  }
}

export function WarpField({ mode = "rest", duration = 1200, crimson = 12, originX = .5, originY = .44, className = "", run = 0 }: {
  mode?: WarpMode;
  duration?: number;
  crimson?: number;
  /** Where the stars streak to or from, as a share of the width and height. */
  originX?: number;
  originY?: number;
  className?: string;
  /** Bump to play the same mode again. */
  run?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stars = useRef<Star[]>([]);
  const size = useRef({ width: 0, height: 0, ratio: 1 });

  useEffect(() => {
    const node = canvas.current;
    const context = node?.getContext("2d");
    if (!node || !context) return;
    let frame = 0;
    let last: { s: number; dx: number } | null = null;
    const fit = () => {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const width = node.clientWidth, height = node.clientHeight;
      if (width === size.current.width && height === size.current.height && ratio === size.current.ratio) return;
      size.current = { width, height, ratio };
      node.width = Math.max(1, Math.round(width * ratio));
      node.height = Math.max(1, Math.round(height * ratio));
      if (!stars.current.length) stars.current = makeStars(width, height, crimson);
    };
    const draw = (s: number, alpha: number, dx: number, previous: { s: number; dx: number } | null) => {
      const { width, height, ratio } = size.current;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      if (alpha <= 0) return;
      const ox = originX * width, oy = originY * height;
      context.lineCap = "round";
      for (const star of stars.current) {
        const sx = star.x * width - ox, sy = star.y * height - oy;
        const x = ox + sx * s + dx, y = oy + sy * s;
        if (x < -40 || y < -40 || x > width + 40 || y > height + 40) continue;
        const a = star.a * alpha;
        const fromX = previous ? ox + sx * previous.s + previous.dx : x;
        const fromY = previous ? oy + sy * previous.s : y;
        const moved = Math.hypot(x - fromX, y - fromY);
        if (moved > 1.5) {
          // A streak: from where the star was a moment ago to where it is, fading toward its tail.
          const tailX = x + (fromX - x) * 2.4, tailY = y + (fromY - y) * 2.4;
          const gradient = context.createLinearGradient(x, y, tailX, tailY);
          gradient.addColorStop(0, `rgba(${star.color}, ${a})`);
          gradient.addColorStop(1, `rgba(${star.color}, 0)`);
          context.strokeStyle = gradient;
          context.lineWidth = star.r * 1.3;
          context.beginPath();
          context.moveTo(tailX, tailY);
          context.lineTo(x, y);
          context.stroke();
        } else {
          context.fillStyle = `rgba(${star.color}, ${a})`;
          if (star.crimson) { context.shadowColor = "rgba(255, 92, 119, .8)"; context.shadowBlur = 6; }
          context.beginPath();
          context.arc(x, y, star.r, 0, Math.PI * 2);
          context.fill();
          if (star.crimson) context.shadowBlur = 0;
        }
      }
    };
    fit();
    const still = reducedMotion() || mode === "rest";
    const started = performance.now();
    const tick = () => {
      fit();
      const t = still ? 1 : Math.min(1, (performance.now() - started) / Math.max(1, duration));
      const now = pose(mode, t);
      draw(now.s, now.alpha, now.dx, still ? null : last);
      last = { s: now.s, dx: now.dx };
      if (t < 1) frame = requestAnimationFrame(tick);
      else { frame = 0; draw(now.s, now.alpha, now.dx, null); }
    };
    tick();
    const observer = new ResizeObserver(() => { if (!frame) { fit(); const end = pose(mode, 1); draw(end.s, end.alpha, end.dx, null); } });
    observer.observe(node);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); };
  }, [mode, duration, crimson, originX, originY, run]);

  return <canvas ref={canvas} className={`core-warpfield ${className}`.trim()} aria-hidden="true" />;
}
