// Picture in picture, Core's side (1.4.0, board T13Pip). View + Menu while a video plays in one of Core's
// players (Streaming's mpv, or any video on a Core page: Media, trailers, guide videos Core plays itself)
// moves it into a small window that stays above the game in a corner and never takes the controller
// (src-tauri/src/eternal/pip.rs, the page in PipWindow.tsx). View + Menu again brings it back full screen at the
// same second; holding B on the Control Center's Music card closes it. A song that was playing pauses while
// the video plays and carries on once it closes.
//
// The Control Center's Music card talks to it through two window events (its own src/eternal/media/pip.ts):
//   "core:pip-state"   { active, title, position, duration, playing, corner, size }   sent here on every change
//   "core:pip-command" { cmd }   toggle | play-pause | seek+10 | forward-10 | seek-10 | back-10 | corner | size | close | report
import { api, isTauri } from "../../api";
import { mediaSession } from "../../asterApi";
import { pauseLocalMusicForPreview } from "../../music";
import { t } from "../../i18n";
import { gamesRunning, toast, useStore } from "../../store";
import { core } from "../coreApi";
import { setPipChordHandler } from "./inputHooks";

export type PipCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
export type PipSize = "small" | "medium" | "large";
export type PipSource =
  | { kind: "html"; url: string; at: number; title: string }
  | { kind: "mpv"; url: string; at: number; title: string };
type Report = { position: number; duration: number; playing: boolean; ended?: boolean };

const CORNERS: PipCorner[] = ["bottom-right", "bottom-left", "top-left", "top-right"];
const SIZES: PipSize[] = ["small", "medium", "large"];
const KEY = "core.pip";

type Origin = { kind: "html"; element: HTMLVideoElement } | { kind: "mpv" };
let active: { source: PipSource; origin: Origin; report: Report; resumeMusic?: () => void } | null = null;
let place: { corner: PipCorner; size: PipSize } = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { corner: CORNERS.includes(saved.corner) ? saved.corner : "bottom-right", size: SIZES.includes(saved.size) ? saved.size : "medium" };
  } catch { return { corner: "bottom-right", size: "medium" }; }
})();
let busy = false;

function publish() {
  const detail = active
    ? { active: true, title: active.source.title, position: active.report.position, duration: active.report.duration, playing: active.report.playing,
        corner: place.corner, size: place.size }
    : { active: false };
  window.dispatchEvent(new CustomEvent("core:pip-state", { detail }));
}

/** The video playing on a Core page, if any (the biggest one that is actually playing, with its sound). */
function playingVideo(): HTMLVideoElement | null {
  // Muted ones are backdrops (Home's trailers), not something being watched.
  const videos = [...document.querySelectorAll("video")].filter((video) => !video.paused && !video.ended && !video.muted && video.readyState >= 2
    && video.currentSrc && !video.currentSrc.startsWith("blob:") && video.getBoundingClientRect().width > 160);
  return videos.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0] ?? null;
}

async function playingMpv(): Promise<PipSource | null> {
  try {
    const mpv = await import("../../cinemaMpv");
    const [path, pause, position, title] = await Promise.all([mpv.getText("path"), mpv.getText("pause"), mpv.getText("time-pos"), mpv.getText("media-title")]);
    if (!path || pause === "yes") return null;
    return { kind: "mpv", url: path, at: Number(position) || 0, title: title || t("Video") };
  } catch { return null; }
}

async function pauseMusic(): Promise<(() => void) | undefined> {
  const local = pauseLocalMusicForPreview();
  if (local) return () => void local(400);
  try {
    const session = await mediaSession(undefined, false, "youtubeMusic");
    if (session?.playing) {
      await mediaSession("pause", false, "youtubeMusic");
      return () => void mediaSession("play", false, "youtubeMusic").catch(() => {});
    }
  } catch { /* nothing to pause */ }
  return undefined;
}

async function emitToPip(event: string, payload: unknown) {
  const { emitTo } = await import("@tauri-apps/api/event");
  await emitTo("core-pip", event, payload);
}

/** View + Menu: into the corner, or back to full screen. */
export async function togglePip() {
  if (!isTauri || busy) return;
  if (active) return backToFullScreen();
  busy = true;
  try {
    const element = playingVideo();
    const source: PipSource | null = element
      ? { kind: "html", url: element.currentSrc, at: element.currentTime, title: element.dataset.corePipTitle || document.title || t("Video") }
      : await playingMpv();
    if (!source) { toast(t("Nothing's playing to tuck into a corner.")); return; }
    const origin: Origin = element ? { kind: "html", element } : { kind: "mpv" };
    if (element) element.pause();
    else await import("../../cinemaMpv").then((mpv) => mpv.setProperty("pause", true)).catch(() => {});
    active = { source, origin, report: { position: source.at, duration: 0, playing: true } };
    active.resumeMusic = await pauseMusic();
    await core("pip_place", place);
    publish();
    // The game the player was in goes back in front; the video stays above it.
    const running = gamesRunning(useStore.getState())[0];
    if (running) void api.switchToGame(running.id).catch(() => {});
  } catch (error) {
    active = null;
    toast(t("Picture in picture didn't open."), "warn");
    console.warn("[core] pip", error);
  } finally { busy = false; }
}

/** The last word from the window before it goes: where the video got to. */
async function finalReport(): Promise<Report | null> {
  if (!active) return null;
  const { listen } = await import("@tauri-apps/api/event");
  return new Promise<Report | null>((resolve) => {
    let done = false;
    let stop: (() => void) | undefined;
    const finish = (report: Report | null) => { if (done) return; done = true; stop?.(); resolve(report); };
    void listen<Report>("core-pip-final", ({ payload }) => finish(payload), { target: "main" }).then((unlisten) => { stop = unlisten; if (done) unlisten(); });
    void emitToPip("core-pip-command", { cmd: "stop" }).catch(() => finish(null));
    window.setTimeout(() => finish(null), 900);
  });
}

/** Back to full screen at the same second; Core comes in front. */
export async function backToFullScreen() {
  if (!active || busy) return;
  busy = true;
  const was = active;
  try {
    const report = (await finalReport()) ?? was.report;
    active = null;
    await core("pip_close", { front: true });
    if (was.origin.kind === "html") {
      const element = was.origin.element;
      if (element.isConnected) { element.currentTime = report.position; if (!report.ended) void element.play().catch(() => {}); }
    } else {
      const mpv = await import("../../cinemaMpv");
      await mpv.command("seek", [report.position, "absolute"]).catch(() => {});
      if (!report.ended) await mpv.setProperty("pause", false).catch(() => {});
    }
  } finally { busy = false; publish(); }
}

/** Hold B on the Music card: the video stops where it got to and the music carries on. */
export async function closePip() {
  if (!active || busy) return;
  busy = true;
  const was = active;
  try {
    const report = (await finalReport()) ?? was.report;
    active = null;
    await core("pip_close", { front: false });
    if (was.origin.kind === "html" && was.origin.element.isConnected) was.origin.element.currentTime = report.position;
    else if (was.origin.kind === "mpv") await import("../../cinemaMpv").then((mpv) => mpv.command("seek", [report.position, "absolute"])).catch(() => {});
    was.resumeMusic?.();
  } finally { busy = false; publish(); }
}

async function move(change: Partial<typeof place>) {
  place = { ...place, ...change };
  try { localStorage.setItem(KEY, JSON.stringify(place)); } catch { /* kept for this session */ }
  if (active) await core("pip_place", place).catch(() => {});
  publish();
}

function command(cmd: string) {
  switch (cmd) {
    case "report": return publish();
    case "toggle": case "play-pause": return void emitToPip("core-pip-command", { cmd: "play-pause" }).catch(() => {});
    case "seek+10": case "forward-10": return void emitToPip("core-pip-command", { cmd: "seek", by: 10 }).catch(() => {});
    case "seek-10": case "back-10": return void emitToPip("core-pip-command", { cmd: "seek", by: -10 }).catch(() => {});
    case "corner": return void move({ corner: CORNERS[(CORNERS.indexOf(place.corner) + 1) % CORNERS.length] });
    case "size": return void move({ size: SIZES[(SIZES.indexOf(place.size) + 1) % SIZES.length] });
    case "close": return void closePip();
    case "full": return void backToFullScreen();
  }
}

/** Main window only. */
export function watchPip() {
  setPipChordHandler(() => void togglePip());
  window.addEventListener("core:pip-command", (event) => {
    const cmd = (event as CustomEvent<{ cmd?: string }>).detail?.cmd;
    if (typeof cmd === "string") command(cmd);
  });
  if (!isTauri) return;
  void import("@tauri-apps/api/event").then(({ listen }) => {
    // View + Menu while the game is in front (Rust hears it then).
    void listen("core-pip-chord", () => void backToFullScreen(), { target: "main" });
    // The window asks for its video once its page is ready.
    void listen("core-pip-ready", () => { if (active) void emitToPip("core-pip-source", active.source).catch(() => {}); }, { target: "main" });
    void listen<Report>("core-pip-report", ({ payload }) => {
      if (!active) return;
      active.report = payload;
      publish();
      if (payload.ended) void closePip();
    }, { target: "main" });
  });
}
