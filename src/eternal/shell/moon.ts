// The Moon (signed off 19 Dec 2026, Moon.dc.html; it replaces the focus lean): the ball on the top bar orb's ring
// follows every focus move in the D-pad's direction, always in front of the ring and the orb. Right and Left
// glide to the ring's right or left end, Down runs along the front of the ring toward its lowest point, Up hops
// over the top of the orb. A short trail of fading ghosts follows it and it settles with a small bounce. At
// rest it sways along the front of the ring and the heart winks now and then (core-orb.css).
//
// Comet touches: a spark leaves the moon for the game you land on when focus moves to a new row, and Play
// sends a spark from the heart into the game with a bigger star.
//
// Web Animations on transforms only, one element per piece; nothing runs while the animations rest (a game in
// front, a video, the window hidden: hold.ts), with reduced motion, or when the top bar orb isn't the orb.
import { coreMarksOn } from "./marks";
import { animationsHeld, useCoreHold } from "./hold";
import { ORB, orbRingPoint } from "./geometry";
import { useStore } from "../../store";
import "./moon.css";

type Point = { x: number; y: number };
type Direction = "up" | "down" | "left" | "right";

const HOME: Point = { x: ORB.ball.cx, y: ORB.ball.cy };
const TOP: Point = { x: 128, y: 30 };
const HOP_LEFT: Point = { x: 62, y: 44 };
const HOP_RIGHT: Point = { x: 196, y: 44 };
const EASE = "cubic-bezier(.45, 0, .25, 1)";
/** How long the moon rests before it starts to sway. */
const SWAY_AFTER = 6000;
const SWAY_MS = 8000;
const GHOST_LAG = 70;

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

let svg: SVGSVGElement | null = null;
let enabled = false;
let swayTimer = 0;
let sway: Animation[] = [];
let moves: Animation[] = [];

const arc = (from: number, to: number, step = 15): Point[] => {
  const points: Point[] = [];
  const count = Math.max(1, Math.ceil(Math.abs(to - from) / step));
  for (let i = 0; i <= count; i++) points.push(orbRingPoint(from + (to - from) * i / count));
  return points;
};
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const offset = (point: Point) => `translate(${(point.x - HOME.x).toFixed(2)}px, ${(point.y - HOME.y).toFixed(2)}px)`;

function parts() {
  if (!svg?.isConnected) return null;
  const ball = svg.querySelector<SVGGElement>(".co-ball-move");
  const body = svg.querySelector<SVGGElement>(".co-ball-body");
  const ghosts = [...svg.querySelectorAll<SVGGElement>(".co-ghost")].sort((a, b) => Number(a.dataset.ghost) - Number(b.dataset.ghost));
  return ball && body ? { ball, body, ghosts } : null;
}

/** Where an element of the moon is now, in the orb's units. */
function placeOf(element: Element): Point {
  const transform = getComputedStyle(element).transform;
  if (!transform || transform === "none") return { ...HOME };
  const matrix = new DOMMatrixReadOnly(transform);
  return { x: HOME.x + matrix.e, y: HOME.y + matrix.f };
}

/** The point on the front of the ring nearest to `point`, as an angle (0° right, 90° front, 180° left). */
function angleOf(point: Point): number {
  let best = 0, nearest = Infinity;
  for (let angle = 0; angle <= 180; angle += 5) {
    const gap = distance(orbRingPoint(angle), point);
    if (gap < nearest) { nearest = gap; best = angle; }
  }
  return best;
}
const onTop = (point: Point) => point.y < 80;

function stopSway() {
  window.clearTimeout(swayTimer);
  swayTimer = 0;
  sway.forEach((animation) => animation.cancel());
  sway = [];
  svg?.removeAttribute("data-swaying");
}

function idle() {
  return !enabled || !svg || reducedMotion() || animationsHeld() || !coreMarksOn();
}

/** The path for one move, from where the moon is now. */
function pathFor(direction: Direction, from: Point): Point[] {
  const top = onTop(from);
  const at = top ? 0 : angleOf(from);
  switch (direction) {
    case "right": return top ? [from, HOP_RIGHT, orbRingPoint(0)] : [from, ...arc(at, 0).slice(1)];
    case "left": return top ? [from, HOP_LEFT, orbRingPoint(180)] : [from, ...arc(at, 180).slice(1)];
    case "down": return top ? [from, HOP_RIGHT, ...arc(0, 90)] : [from, ...arc(at, 90).slice(1)];
    case "up":
      if (top) return [from];
      return at <= 90 ? [from, ...arc(at, 0).slice(1), HOP_RIGHT, TOP] : [from, ...arc(at, 180).slice(1), HOP_LEFT, TOP];
  }
}

function keyframes(points: Point[]): Keyframe[] {
  const lengths = points.slice(1).map((point, i) => distance(points[i], point));
  const total = lengths.reduce((sum, length) => sum + length, 0) || 1;
  let run = 0;
  return points.map((point, i) => {
    if (i > 0) run += lengths[i - 1];
    return { transform: offset(point), offset: i === points.length - 1 ? 1 : run / total };
  });
}

function bounce(body: Element) {
  body.animate([{ scale: "1" }, { scale: "1.35", offset: .4 }, { scale: "1" }], { duration: 260, easing: "ease-out" });
}

/** A focus move: the moon goes the D-pad's way. */
export function moonMove(direction: Direction) {
  if (idle()) return;
  const found = parts();
  if (!found) return;
  const { ball, body, ghosts } = found;
  const from = placeOf(ball);
  const ghostFrom = ghosts.map(placeOf);
  stopSway();
  moves.forEach((animation) => animation.cancel());
  moves = [];
  const path = pathFor(direction, from);
  const length = path.slice(1).reduce((sum, point, i) => sum + distance(path[i], point), 0);
  if (length < 4) {
    // Already there (Right at the right end, Up on top): it stays, with the settle bounce.
    ball.style.transform = offset(from);
    bounce(body);
    scheduleSway();
    return;
  }
  const duration = Math.min(650, 300 + length * 1.1);
  const frames = keyframes(path);
  svg!.setAttribute("data-moving", "");
  const main = ball.animate(frames, { duration, easing: EASE, fill: "forwards" });
  moves.push(main);
  ghosts.forEach((ghost, i) => {
    const own = [{ ...frames[0], transform: offset(ghostFrom[i]) }, ...frames.slice(1)];
    moves.push(ghost.animate(own, { duration, delay: GHOST_LAG * (i + 1), easing: EASE, fill: "both" }));
  });
  main.finished.then(() => {
    bounce(body);
    window.setTimeout(() => { if (moves.includes(main)) svg?.removeAttribute("data-moving"); }, GHOST_LAG * (ghosts.length + 1));
    scheduleSway();
  }, () => {});
}

function scheduleSway() {
  window.clearTimeout(swayTimer);
  swayTimer = window.setTimeout(startSway, SWAY_AFTER);
}

/** At rest: along the front of the ring, end to end and back, eased, with the heart's wink (CSS). */
function startSway() {
  swayTimer = 0;
  if (idle()) return;
  const found = parts();
  if (!found) return;
  const { ball, ghosts } = found;
  const from = placeOf(ball);
  moves.forEach((animation) => animation.cancel());
  moves = [];
  // From the top or the bottom it first goes back to the right end.
  const at = onTop(from) ? -1 : angleOf(from);
  if (at !== 0 && at !== 180) {
    const back = ball.animate(keyframes(onTop(from) ? [from, HOP_RIGHT, orbRingPoint(0)] : [from, ...arc(at, 0).slice(1)]),
      { duration: 900, easing: EASE, fill: "forwards" });
    ghosts.forEach((ghost) => { ghost.style.transform = ""; });
    moves.push(back);
    back.finished.then(() => startSway(), () => {});
    return;
  }
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const frames: Keyframe[] = [{ transform: offset(orbRingPoint(0)), offset: 0 }, { transform: offset(orbRingPoint(0)), offset: .15 }];
  const steps = 12;
  for (let i = 1; i <= steps; i++) frames.push({ transform: offset(orbRingPoint(180 * smooth(i / steps))), offset: .15 + .3 * i / steps });
  frames.push({ transform: offset(orbRingPoint(180)), offset: .6 });
  for (let i = 1; i <= steps; i++) frames.push({ transform: offset(orbRingPoint(180 - 180 * smooth(i / steps))), offset: .6 + .3 * i / steps });
  frames.push({ transform: offset(orbRingPoint(0)), offset: 1 });
  sway = [ball.animate(frames, { duration: SWAY_MS, iterations: Infinity, iterationStart: at === 180 ? .5 : 0, easing: "linear" })];
  svg!.setAttribute("data-swaying", "");
}

/** Puts the moon home at once (the orb became the keyhole, or motion stopped). */
function settleHome() {
  stopSway();
  moves.forEach((animation) => animation.cancel());
  moves = [];
  const found = parts();
  if (!found) return;
  found.ball.style.transform = "";
  found.ghosts.forEach((ghost) => { ghost.style.transform = ""; });
  svg?.removeAttribute("data-moving");
}

/** The top bar orb hands itself to the moon (null when it unmounts), and says whether it is the orb now. */
export function moonTarget(element: SVGSVGElement | null, active: boolean) {
  if (element !== svg) { stopSway(); moves = []; svg = element; }
  const was = enabled;
  enabled = !!element && active;
  if (!enabled) settleHome();
  else if (!was) scheduleSway();
}

// ---- Comet touches ----------------------------------------------------------------------------------------

let layer: HTMLDivElement | null = null;
function cometLayer() {
  if (!layer || !layer.isConnected) {
    layer = document.createElement("div");
    layer.className = "core-comets";
    layer.setAttribute("aria-hidden", "true");
    document.body.append(layer);
  }
  return layer;
}

function centreOf(element: Element | null | undefined): Point | null {
  const rect = element?.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;
  if (rect.bottom < 0 || rect.top > innerHeight || rect.right < 0 || rect.left > innerWidth) return null;
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

/** What has the focus on the page: the last marked item outside the top bar. */
function focusedItem(): Element | null {
  const marked = [...document.querySelectorAll(".app .is-focused")].filter((item) => !item.closest(".topbar") && centreOf(item));
  return marked.at(-1) ?? null;
}

function sparkFly(from: Point, to: Point, big: boolean) {
  const host = cometLayer();
  const dx = to.x - from.x, dy = to.y - from.y;
  // A gentle arc: the spark rises a little before it falls on the target.
  const lift = Math.min(80, Math.hypot(dx, dy) * .18);
  const duration = Math.min(620, 320 + Math.hypot(dx, dy) * .25);
  const sizes = [8, 5, 3];
  const sparks = sizes.map((size, i) => {
    const spark = document.createElement("span");
    spark.className = "core-spark";
    spark.style.width = spark.style.height = `${size / 16}rem`;
    spark.style.left = `${from.x}px`;
    spark.style.top = `${from.y}px`;
    host.append(spark);
    const animation = spark.animate([
      { transform: "translate(-50%, -50%)", opacity: 0 },
      { transform: `translate(calc(${dx * .5}px - 50%), calc(${dy * .5 - lift}px - 50%))`, opacity: 1, offset: .45 },
      { transform: `translate(calc(${dx}px - 50%), calc(${dy}px - 50%))`, opacity: 1, offset: .92 },
      { transform: `translate(calc(${dx}px - 50%), calc(${dy}px - 50%))`, opacity: 0 },
    ], { duration, delay: i * 60, easing: "cubic-bezier(.2, .6, .3, 1)", fill: "both" });
    animation.finished.finally(() => spark.remove()).catch(() => {});
    return animation;
  });
  sparks[0].finished.then(() => starAt(to, big), () => {});
}

function starAt(at: Point, big: boolean) {
  const star = document.createElement("span");
  star.className = "core-comet-star";
  star.style.left = `${at.x}px`;
  star.style.top = `${at.y}px`;
  cometLayer().append(star);
  const scale = big ? 1.9 : 1.1;
  star.animate([
    { transform: "translate(-50%, -50%) scale(0) rotate(0deg)", opacity: 1 },
    { transform: `translate(-50%, -50%) scale(${scale}) rotate(45deg)`, opacity: 1, offset: .32 },
    { transform: "translate(-50%, -50%) scale(0) rotate(90deg)", opacity: 0 },
  ], { duration: big ? 700 : 520, easing: "ease-out" }).finished.finally(() => star.remove()).catch(() => {});
}

function burstAt(at: Point) {
  const host = cometLayer();
  for (let i = 0; i < 5; i++) {
    const spark = document.createElement("span");
    spark.className = "core-spark";
    spark.style.width = spark.style.height = `${(i % 2 ? 3 : 5) / 16}rem`;
    spark.style.left = `${at.x}px`;
    spark.style.top = `${at.y}px`;
    host.append(spark);
    const angle = (i / 5) * Math.PI * 2 + .4;
    const reach = 18 + (i % 3) * 6;
    spark.animate([
      { transform: "translate(-50%, -50%)", opacity: 1 },
      { transform: `translate(calc(${Math.cos(angle) * reach}px - 50%), calc(${Math.sin(angle) * reach}px - 50%))`, opacity: 0 },
    ], { duration: 420, easing: "cubic-bezier(.2, .6, .3, 1)" }).finished.finally(() => spark.remove()).catch(() => {});
  }
}

function orbPart(selector: string): Point | null {
  return svg?.isConnected ? centreOf(svg.querySelector(selector)) : null;
}

/** Landing on a new row: a spark jumps from the moon to the game you land on (a burst at the orb when the
 *  page has no marked item to land on). */
function newRowSpark(before: Point | null) {
  if (idle()) return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (idle()) return;
    const from = orbPart(".co-world");
    if (!from) return;
    const target = centreOf(focusedItem());
    if (target && before && Math.abs(target.y - before.y) < innerHeight * .1) return; // the same row
    if (target) sparkFly(from, target, false);
    else burstAt(from);
  }));
}

/** Called by Aster's input (one hook in src/input.ts) for every move a screen took. */
export function coreNavigated(action: string, repeat = false) {
  if (action !== "up" && action !== "down" && action !== "left" && action !== "right") return;
  moonMove(action);
  if ((action === "up" || action === "down") && !repeat && !idle()) newRowSpark(centreOf(focusedItem()));
}

/** Play: a spark flies from the heart into the game, with a bigger star. */
function launchComet() {
  if (idle()) return;
  const from = orbPart(".co-heart");
  if (!from) return;
  const target = centreOf(focusedItem()) ?? { x: innerWidth / 2, y: innerHeight / 2 };
  sparkFly(from, target, true);
}

export function watchMoon() {
  useCoreHold.subscribe(() => { if (animationsHeld()) { stopSway(); moves.forEach((animation) => animation.pause()); } else {
    moves.forEach((animation) => { if (animation.playState === "paused") animation.play(); });
    if (enabled && !swayTimer && !sway.length) scheduleSway();
  } });
  let launching = useStore.getState().launching?.id ?? null;
  useStore.subscribe((state) => {
    const id = state.launching?.id ?? null;
    if (id && id !== launching) launchComet();
    launching = id;
  });
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", () => { if (reducedMotion()) settleHome(); else scheduleSway(); });
}
