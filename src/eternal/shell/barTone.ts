// Core 4.1.0 (his 4.0.1 tour 9 and 34; board M41Activities, "A, on a bright picture"): the top bar's two corners take their
// colour from the picture behind them: html[data-core-bar-left] and html[data-core-bar-right], "ink" over a bright one
// (bar-tone.css eases the change). Only the picture changes it, never a press. Home and a game's page have a picture under the
// bar; every other page is black there and stays white. Mounted in the background itself (Starfield.tsx), so it goes with it.
// The picture is read once per picture from a 64 px copy made off the main thread; a playing trailer from a 32 px copy of its
// frame every few seconds. A picture that can't be read stays white.
import { useEffect, useRef, type RefObject } from "react";
import { useStore } from "../../store";
import { loadCors } from "../../util";
import { useAchievementsPage } from "../achievements/open";
import { useActivitiesPage } from "../activities/open";
import { useBacklogLayers } from "../backlog/open";
import { useMediaPage } from "../media/open";
import { useQuickResumePage } from "../resume/open";
import { useCoreOverPage } from "./overPageHook";
import { meanLight, pictureSpot, toneFor, type Rect, type Tone } from "./barToneRules";
import "./bar-tone.css";

type Small = { pixels: Uint8ClampedArray; width: number; height: number; natural: { width: number; height: number } };
const copies = new Map<string, Promise<Small | null>>();
const KEPT = 48;
const SETTLE_MS = 90;
const TRAILER_MS = 3000;

function pixelsOf(source: CanvasImageSource, width: number, height: number, natural: Small["natural"]): Small | null {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(source, 0, 0, width, height);
  return { pixels: context.getImageData(0, 0, width, height).data, width, height, natural };
}

async function readPicture(src: string): Promise<Small | null> {
  try {
    const image = await loadCors(src);
    const natural = { width: image.naturalWidth, height: image.naturalHeight };
    const height = Math.max(1, Math.round(64 * natural.height / natural.width));
    const bitmap = await createImageBitmap(image, { resizeWidth: 64, resizeHeight: height, resizeQuality: "low" });
    try { return pixelsOf(bitmap, 64, height, natural); } finally { bitmap.close(); }
  } catch { return null; }
}
function copyOf(src: string) {
  let copy = copies.get(src);
  if (copy) return copy;
  copy = readPicture(src);
  copies.set(src, copy);
  void copy.then((small) => { if (!small && copies.get(src) === copy) copies.delete(src); });
  if (copies.size > KEPT) { const first = copies.keys().next().value; if (first !== undefined) copies.delete(first); }
  return copy;
}

const rectOf = (nodes: Iterable<Element>): Rect | null => {
  const rects = [...nodes].map((node) => node.getBoundingClientRect()).filter((rect) => rect.width > 0 && rect.height > 0);
  if (!rects.length) return null;
  const left = Math.min(...rects.map((rect) => rect.left)), top = Math.min(...rects.map((rect) => rect.top));
  return { left, top, width: Math.max(...rects.map((rect) => rect.right)) - left, height: Math.max(...rects.map((rect) => rect.bottom)) - top };
};
const CORNERS = [
  ["Left", ".topbar :is(.core-brand, .active-section)"],
  ["Right", ".topbar .status :is(.core-chip.is-shown, .core-score-chip, .topbar-clock)"],
] as const;

/** The newest picture on show in `bg`, where it sits and which part of it is kept. */
function picture(bg: HTMLElement): { src: string; box: Rect; x: number; y: number } | null {
  const layer = [...bg.querySelectorAll<HTMLElement>(":scope > .bg-layer")].at(-1);
  const image = layer?.querySelector<HTMLImageElement>(".aster-hero-image");
  // src, not currentSrc: that one still names the old picture until the new one is in.
  if (image?.src) return { src: image.src, box: image.getBoundingClientRect(), x: .5, y: 0 };
  const flat = layer?.querySelector<HTMLElement>(".bg-image, .bg-soft");
  const style = flat && getComputedStyle(flat);
  const src = style && /^url\("(.+)"\)$/.exec(style.backgroundImage)?.[1];
  if (!flat || !style || !src || layer?.classList.contains("soft")) return null;
  const at = (value: string) => value.endsWith("%") ? parseFloat(value) / 100 : .5;
  return { src, box: flat.getBoundingClientRect(), x: at(style.backgroundPositionX), y: at(style.backgroundPositionY) };
}

const tones: Record<"Left" | "Right", Tone> = { Left: "light", Right: "light" };
function setTone(corner: "Left" | "Right", tone: Tone) {
  tones[corner] = tone;
  const data = document.documentElement.dataset;
  if (tone === "ink") data[`coreBar${corner}`] = "ink"; else delete data[`coreBar${corner}`];
}
function apply(small: Small | null, box: Rect, x: number, y: number) {
  for (const [corner, selector] of CORNERS) {
    const spot = rectOf(document.querySelectorAll(selector));
    const part = small && spot && pictureSpot(spot, box, small.natural, x, y);
    setTone(corner, toneFor(part ? meanLight(small.pixels, small.width, small.height, part) : null, tones[corner]));
  }
}

/** Follows the picture of the background `marker` sits in. */
export function useBarTone(marker: RefObject<HTMLElement | null>) {
  const run = useRef(0);
  // One of Core's own black pages over the picture (the bar stays above it): white again, whatever is under the page.
  const over = useCoreOverPage();
  const pages = [useAchievementsPage((state) => state.open), useActivitiesPage((state) => state.open), useMediaPage((state) => state.open), useQuickResumePage((state) => state.open),
    useBacklogLayers((state) => !!state.journal)];
  // Jarvis's sections put a picture on Home's background and dim it themselves, so the letters stay white over it.
  const jarvis = useStore((state) => state.view === "tonight");
  const covered = over.control || over.forge || pages.includes(true);
  useEffect(() => {
    const bg = marker.current?.closest<HTMLElement>(".bg");
    if (!bg || covered) return;
    let timer = 0, trailer = 0;
    const read = async () => {
      const mine = ++run.current;
      const onPicture = bg.matches(jarvis ? ".bg-page" : ".bg-home, .bg-page") && !bg.hasAttribute("data-core-bare") && !document.documentElement.classList.contains("core-hub-stars");
      const film = onPicture ? bg.querySelector<HTMLVideoElement>(".bg-trailer-layer.is-shown video") : null;
      window.clearTimeout(trailer);
      if (film && film.videoWidth) {
        trailer = window.setTimeout(() => void read(), TRAILER_MS);
        try {
          const small = pixelsOf(film, 32, 18, { width: film.videoWidth, height: film.videoHeight });
          if (small) { apply(small, film.getBoundingClientRect(), .66, .22); return; }
        } catch { /* a film from another site can't be read: the picture under it says */ }
      }
      const shown = onPicture ? picture(bg) : null;
      const small = shown ? await copyOf(shown.src) : null;
      if (mine === run.current) apply(small, shown?.box ?? bg.getBoundingClientRect(), shown?.x ?? .5, shown?.y ?? 0);
    };
    const soon = () => { window.clearTimeout(timer); timer = window.setTimeout(() => void read(), SETTLE_MS); };
    soon();
    const watch = new MutationObserver(soon);
    watch.observe(bg, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "src"] });
    window.addEventListener("resize", soon);
    return () => {
      run.current++;
      watch.disconnect(); window.clearTimeout(timer); window.clearTimeout(trailer);
      window.removeEventListener("resize", soon);
      setTone("Left", "light"); setTone("Right", "light");
    };
  }, [marker, covered, jarvis]);
}
