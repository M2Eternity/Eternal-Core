// Core 4.1.0 (drawing 113): runs what a press on the remote asks for (remoteRules.ts says what). A press never brings Core
// forward and never becomes a key: arrows and OK go into Core's own pages only, and only while Core is in front; over a game
// just volume, what's playing, the lights and the TV.
import { api, isTauri } from "../../api";
import { t } from "../../i18n";
import { dispatch, setCorePadPressed, type Action } from "../../input";
import { gamesRunning, toast, useStore } from "../../store";
import { runShell, runShortcut } from "../controls/shortcuts";
import { core } from "../coreApi";
import { useHomeHub, pressTile, refreshHub } from "../jarvis/homeHub";
import { eternalSettings } from "../settings";
import { allowed, firstScene, mayRun, monitorPress, padPress, stepFor, VOLUME_STEP, type RemoteEvent, type RemoteStep } from "./remoteRules";
import { remotePutDown, remoteTaken } from "./inHand";
import { refreshRemote, useRemote } from "./state";

const log = (line: string) => api.log("info", `[core:remote] ${line}`);
let goTo: (view: string) => void = () => undefined;
/** CoreControls.tsx: App's own way to a page. */
export function setRemoteGoTo(go: (view: string) => void) { goTo = go; }

/** A held arrow or channel button: smooth on screen, though the remote repeats only four times a second. */
const STEP_MS = 110;
const VOLUME_MS = 180;
/** A release that never came (the hub went away) ends it anyway. */
const LONGEST_MS = 20_000;
let running: number | undefined;
function stop() { window.clearInterval(running); running = undefined; }

export function takeRemoteEvent(event: RemoteEvent) {
  const now = useRemote.getState();
  if (event.kind !== "release") useRemote.setState({ last: { ...event, at: Date.now() } });
  if (event.kind === "paired") { void refreshRemote(); return; }
  if (event.front === "core") remoteTaken();
  const step = stepFor(event, eternalSettings().remoteButtons);
  if (event.kind === "press" || event.kind === "release" || step?.run === "stop") stop();
  // On the remote's own page a press shows which button it is and does nothing else, but OK, the arrows and Back still work it.
  if (now.open && !["ok", "up", "down", "left", "right", "back"].includes(event.button)) return;
  if (!step || step.run === "stop") return;
  if (!allowed(step, event.front, now.screen)) return;
  if (step.run === "start") {
    const began = Date.now();
    running = window.setInterval(() => { if (Date.now() - began > LONGEST_MS) stop(); else run(step, true); }, step.action.startsWith("volume") ? VOLUME_MS : STEP_MS);
  }
  run(step, step.run === "start");
}

function run(step: RemoteStep, repeat: boolean) {
  void act(step, repeat).catch((error) => { log(`${step.action} failed: ${error instanceof Error ? error.message : String(error)}`); if (!repeat) toast(t("That button didn't work this time."), "warn"); });
}

async function act(step: RemoteStep, repeat: boolean) {
  const press = padPress(step);
  if (press) {
    if (useRemote.getState().screen === "monitor") {
      const { emitTo } = await import("@tauri-apps/api/event");
      await emitTo("core-dock", "core-dock-pad", { press: monitorPress(press), pad: -1 });
    } else dispatch(press as Action, repeat);
    return;
  }
  const { action, way, button } = step;
  if (action.startsWith("volume:")) { await volume(action === "volume:tv", button === "mute" ? 0 : way); return; }
  if (action.startsWith("scene:")) { await scene(action.slice(6)); return; }
  if (action.startsWith("open:")) { await open(action.slice(5)); return; }
  switch (action) {
    case "media": await runShortcut(button === "play" ? "playPause" : way > 0 ? "nextTrack" : "previousTrack"); return;
    case "playPause": await runShortcut("playPause"); return;
    case "fullPage": dispatch("menu"); return;
    case "controlCenter": dispatch("home"); return;
    case "jarvis": await runShortcut("jarvis"); return;
    case "search": case "home": case "orbit": case "activities": runShell(action); return;
    case "screen": await otherScreen(); return;
    case "tvOff": await tvOff(); return;
    case "suspendTvOff": await suspendThenOff(); return;
  }
}

async function open(what: string) {
  if (what === "quickResume") { const { openQuickResumePage } = await import("../resume/open"); openQuickResumePage(); return; }
  useStore.setState({ overlay: null });
  goTo(what === "stremio" ? "streaming" : what);
}

/** Home twice: the remote works on the other screen, like a controller. */
async function otherScreen() {
  const now = useRemote.getState().screen;
  if (now === "tv") {
    const layout = await core<{ lower?: unknown }>("core_second_screen").catch(() => null);
    if (!layout?.lower) { toast(t("There's no second screen on"), "info"); return; }
  }
  const screen = now === "tv" ? "monitor" : "tv";
  useRemote.setState({ screen });
  log(`works on the ${screen} now`);
  toast(screen === "tv" ? t("The remote works on the TV") : t("The remote works on the monitor"), "info");
}

// Steps add up while the TV answers, so a held button never waits in a queue.
let owed = 0, asking = false;
async function volume(tv: boolean, way: 0 | 1 | -1) {
  if (!isTauri) return;
  const { refreshTv, tvDo, useSecond } = await import("../screens/second");
  if (tv && !useSecond.getState().tv) await refreshTv();
  const onTv = tv && !!useSecond.getState().tv?.paired && useSecond.getState().tv?.reachable !== false;
  if (way === 0) {
    if (onTv) await tvDo("mute", !useSecond.getState().tv?.muted); else await runShortcut("mute");
    return;
  }
  if (!onTv) {
    const now = (await api.quickStatus()).volume;
    if (typeof now === "number") await api.setVolume(Math.max(0, Math.min(100, Math.round(now) + way * VOLUME_STEP)));
    return;
  }
  owed += way * VOLUME_STEP;
  if (asking) return;
  asking = true;
  try {
    while (owed) {
      const level = useSecond.getState().tv?.volume;
      if (level === null || level === undefined) { owed = 0; await refreshTv(); return; }
      const to = Math.max(0, Math.min(100, level + owed));
      owed = 0;
      if (to !== level) await tvDo("volume", to);
    }
  } finally { asking = false; owed = 0; }
}

async function scene(id: string) {
  await refreshHub();
  const things = useHomeHub.getState().hub?.entities ?? [];
  const thing = id === "auto" ? firstScene(things) : things.find((one) => one.id === id);
  // No scene of his yet: the small button plays and pauses.
  if (!thing && id === "auto") { await runShortcut("playPause"); return; }
  const full = things.find((one) => one.id === thing?.id);
  if (!mayRun(thing) || !full) { toast(t("Home doesn't have that one any more"), "warn"); return; }
  await pressTile(full);
}

async function tvOff() {
  const { tvDo } = await import("../screens/second");
  try { await tvDo("off"); } catch { toast(t("The TV didn't turn off"), "warn"); }
}

/** Anything that leaves a game suspends it first; a game that can't be stays as it is, and so does the TV. */
async function suspendThenOff() {
  const { canSuspend, suspendGame, isSuspended } = await import("../resume/api");
  const game = [...gamesRunning(useStore.getState())].filter((one) => !isSuspended(one.id)).sort((a, b) => b.startedAt - a.startedAt)[0];
  if (game) {
    const answer = canSuspend(game.id);
    if (!answer.ok) { toast(t("This game can't be suspended, so the TV stays on"), "warn"); return; }
    try { await suspendGame(game.id); } catch { toast(t("The game didn't suspend, so the TV stays on"), "warn"); return; }
  }
  await tvOff();
}

let watching = false;
/** Once, from the remote's layer (RemotePage.tsx). */
export function watchRemote() {
  if (watching || !isTauri) return;
  watching = true;
  setCorePadPressed(remotePutDown);
  window.addEventListener("keydown", remotePutDown, true);
  window.addEventListener("pointerdown", remotePutDown, true);
  void refreshRemote();
  void import("@tauri-apps/api/event").then(({ listen }) => Promise.all([
    listen<RemoteEvent>("core-remote", ({ payload }) => takeRemoteEvent(payload)),
    listen("core-remote-state", () => void refreshRemote()),
  ])).catch(() => undefined);
}
