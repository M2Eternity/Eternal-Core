// Core 3.0.0 (Q1, his answer 23 Dec: "1 put in player widget"): full-screen video no longer keeps L3, R3 and Home. Just
// before Core's screens open over a playing video (Orbit, Activities, the Control Center), this fires
// `core:open-over-video`; once every one of Core's screens has closed again, `core:close-over-video`. The media worker
// listens (src/eternal/media/pipPlayer.ts) and moves the video into the Control Center's Player widget and back. This file
// only says when; it never touches the video.
import { useStore } from "../../store";
import { useCoreShell } from "./state";

const log = (line: string) => { void import("../../api").then(({ api }) => api.log("info", `[core:shell] ${line}`)).catch(() => {}); };

/** A full-screen video is playing in Core's window now (Aster's cinema player, which Stremio and Core's media use). CoreControls
 *  hands in App's own answer (setVideoCheck). */
let videoCheck: () => boolean = () => false;
export function setVideoCheck(check: () => boolean) { videoCheck = check; }
export const fullScreenVideoPlaying = () => videoCheck();

/** Pure: whether any of Core's own screens is up over the video. */
export function coreScreensUp(now: { orbit: boolean; controlCenter: boolean; activities: boolean; activitiesPage: boolean }) {
  return now.orbit || now.controlCenter || now.activities || now.activitiesPage;
}

function screensNow() {
  const on = (selector: string) => typeof document !== "undefined" && !!document.querySelector(selector);
  return {
    orbit: useCoreShell.getState().navigationBusy || on(".section-navigation-dialog[open]"),
    controlCenter: useStore.getState().overlay === "menu",
    activities: on(".core-drop-body"),
    activitiesPage: on(".core-activities-page"),
  };
}

let open = false;
let watch = 0;

/** Called just before Core opens a screen over the video (`what` names it for the log). Fires once per stay. */
export function openOverVideo(what: string): boolean {
  if (!fullScreenVideoPlaying() && !open) return false;
  if (!open) {
    open = true;
    log(`${what} over a playing video: the video goes into the Player widget`);
    window.dispatchEvent(new CustomEvent("core:open-over-video", { detail: { what } }));
  }
  const started = performance.now();
  let seen = false;
  window.clearInterval(watch);
  watch = window.setInterval(() => {
    const up = coreScreensUp(screensNow());
    seen ||= up;
    // Gone again: Core's screens closed (or never came up within two seconds, so nothing is left over the video).
    if (up || (!seen && performance.now() - started < 2000)) return;
    window.clearInterval(watch);
    open = false;
    log("Core's screens closed over the video: the video goes back to full screen");
    window.dispatchEvent(new CustomEvent("core:close-over-video"));
  }, 120);
  return true;
}

/** Core is over the video now (between the two events). */
export const overVideo = () => open;
