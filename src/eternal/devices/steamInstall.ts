// Core 1.3.0: pressing Download on a Steam game no longer throws Steam's Install window on screen.
// With Gaming Mode › Steam › "Let Core run Steam updates" on, Core starts the download through Steam in
// the background (src-tauri/src/eternal/steam_install.rs) and its progress shows in Activities; with it
// off, Core says so in one line and leaves Steam where it is. A step that is the player's own (a licence
// agreement, a CD key) brings Steam's window up for them, and Aster's own follower takes it from there.
// 2.2.0: Steam's window comes up only when he presses A on "Steam needs you" (steamRowPress "open").
// 2.3.0 (2.2.0 tour, "high priority"): Steam's Remote Downloads first (Scarlett's way, no window), Steam's own client
// next, and a quiet Steam restart last (src-tauri/src/eternal/steam_install.rs). The row always says why it waits, with
// A to retry, and offers Settings' own Steam sign-in when that's what's missing.
// 2.4.0 (2.3.0 tour, "stuck on starting (this is getting ridiculous)"; plan items 1, 6 and 7): every step shows on the row
// (steamPhase.ts), a row that stays the same for 20 s offers A to check why (the Downloads check, ../downloads), a game in
// the way of the quiet restart can be closed from the row on his press, a start Core couldn't make leaves the row with
// why, and Cancel stops all of Core's work and says what Steam really did ("Steam never had it", "Removed from Steam's
// downloads"). Downloads are not called fixed anywhere: only the check's "Steam is downloading it" says they work.
import { isTauri } from "../../api";
import { t } from "../../i18n";
import { notify } from "../../notifications";
import type { Game } from "../../types";
import { cancelEnd } from "../downloads/rules";
import { noteDownloadTarget, openDownloadsCheck } from "../downloads/check";
import { setSteamPhase, steamPhase, steamRowPress, whenPending, whenStale } from "./steamPhase";


// Several ways of saying each thing, taken in turn, so the same line doesn't come back every time.
// 2.1.0 (2.0.0 tour: two Alan Wake notices at once): no notice while things go to plan. The row says each step; a
// notice comes only when Steam needs him, when it didn't answer or turned the game down, and Aster's own
// "Download complete" at the end. Each kind is said once per download.
const SAY = {
  off: ["I can't start {name} while Steam keeps me out. Turn on Let Core run Steam updates in Settings › Gaming Mode › Steam.",
    "Steam downloads need Let Core run Steam updates (Settings › Gaming Mode › Steam). Then {name} is one press away."],
  unreachable: ["Steam didn't answer for {name}. Press its row to try again.", "No word from Steam about {name}. One more press on its row usually does it."],
  needs_you: ["Steam needs you before {name} can download. Press A on its row and I'll bring Steam up.",
    "{name} is waiting on a word from you in Steam. A on its row opens Steam."],
  failed: ["Steam couldn't start {name}{detail}.", "Steam turned {name} down{detail}."],
  gave_up: ["Steam never took {name}. Press Download to try again.", "{name} didn't make it into Steam's downloads. Another press should do it."],
  unsupported: ["This Steam won't let me start {name} quietly. Restart Steam from Settings › Gaming Mode › Steam, then try again.",
    "Steam isn't taking quiet downloads right now. A restart of Steam (Settings › Gaming Mode › Steam) should fix it for {name}."],
  // 2.3.0
  sign_in: ["{name} needs my Steam sign-in. A on its row takes you to it in Settings.",
    "Sign in to Steam in Settings and {name} can come down quietly. A on its row goes there."],
  restarting: ["Restarting Steam quietly so it picks up {name}. Nothing else was running.",
    "Steam is having a quiet restart to start {name}. Back in a moment."],
  // 2.4.0
  stopped: ["I couldn't start {name}. Its row says why; X there checks every step.",
    "{name} didn't get going. The row has the reason, and X › Check why walks every step."],
} as const;
const turn: Record<string, number> = {};
/** What was said for each download, so a kind is never said twice for the same one. */
const said = new Map<string, Set<string>>();

function say(kind: keyof typeof SAY, id: string, name: string, detail = "", tone: "info" | "warn" = "info") {
  const done = said.get(id) ?? new Set<string>();
  if (done.has(kind)) return;
  done.add(kind);
  said.set(id, done);
  const lines = SAY[kind];
  const index = (turn[kind] = ((turn[kind] ?? -1) + 1) % lines.length);
  notify(t(lines[index], { name, detail }), tone, "installs");
}

type Step = { id: string; phase: string; ahead?: number; detail?: string; reason?: string; game?: string };
const names = new Map<string, string>();
let listening: Promise<void> | null = null;
/** The store, once loaded (it imports this file, so it is read lazily). */
let storeModule: typeof import("../../store") | null = null;
void import("../../store").then((store) => { storeModule = store; }, () => {});
whenPending((id) => storeModule?.useStore.getState().installs[id]?.state === "pending");
whenStale((id) => void touchRow(id, false));

/** Touches the row so the Library and the game page redraw its words; drops it when the download ended. */
async function touchRow(id: string, drop: boolean) {
  const store = await import("../../store");
  if (drop) return store.dropInstall(id);
  store.useStore.setState((state) => {
    const row = state.installs[id];
    return row && (row.state === "pending" || row.state === "client") ? { installs: { ...state.installs, [id]: { ...row } } } : {};
  });
}

/** 2.0.0: each step of a download Core started (src-tauri/src/eternal/steam_install.rs, `core-steam-install`). */
function listen(): Promise<void> {
  listening ??= import("@tauri-apps/api/event").then(({ listen }) => listen<Step>("core-steam-install", ({ payload }) => {
    const { id, phase } = payload;
    const name = names.get(id) ?? "";
    console.info("[core:downloads] step", id, phase, payload.ahead ?? "", payload.reason ?? "");
    switch (phase) {
      case "steam": case "starting": case "asking": case "accepted": case "app": case "taken": case "disk": case "needs_you":
        if (phase === "needs_you") say("needs_you", id, name);
        setSteamPhase(id, { phase });
        return void touchRow(id, false);
      case "held":
        // 2.3.0: Steam holds it; the row says why, and A tries again.
        setSteamPhase(id, { phase, reason: payload.reason ?? "error", detail: payload.detail });
        return void touchRow(id, false);
      case "blocked":
        // 2.4.0: the quiet restart waits on a game; A closes it (his press) and the restart follows.
        setSteamPhase(id, { phase, detail: payload.detail, game: payload.game });
        return void touchRow(id, false);
      case "restarting": case "sign_in":
        say(phase, id, name);
        setSteamPhase(id, { phase });
        return void touchRow(id, false);
      case "queued":
        // Only ever sent while Steam's own queue lists others ahead of it.
        setSteamPhase(id, payload.ahead ? { phase, ahead: payload.ahead } : { phase: "taken" });
        return void touchRow(id, false);
      case "started": case "running":
        // Steam is on it: Aster's follower (or Steam's remote figures) reports the download itself.
        if (steamPhase(id)?.phase !== "queued" || phase === "running") setSteamPhase(id, null);
        return void touchRow(id, false);
      case "cancelled":
        return;
      case "unreachable":
        // The row stays, saying so, and a press on it tries again.
        setSteamPhase(id, { phase: "no_answer" });
        say("unreachable", id, name, "", "warn");
        return void touchRow(id, false);
      default:
        // 2.4.0: "stopped" (and anything unknown): the row stays with why, A to try again, X to check why.
        setSteamPhase(id, { phase: "stopped", reason: payload.reason ?? phase, detail: payload.detail });
        say("stopped", id, name, "", "warn");
        return void touchRow(id, false);
    }
  })).then(() => undefined, (error) => { listening = null; throw error; });
  return listening;
}

/** 2.4.0: a Try of the Downloads check needs the row on screen so every step shows there. */
export async function showSteamRow(target: { id: string; name: string }) {
  await listen();
  names.set(target.id, target.name);
  const store = await import("../../store");
  if (!store.useStore.getState().installs[target.id]) {
    store.useStore.setState((state) => ({ installs: { ...state.installs, [target.id]: { id: target.id, state: "pending", percent: 0, downloaded: 0, total: 0 } } }));
  }
  setSteamPhase(target.id, { phase: "starting" });
}

async function begin(game: Game): Promise<string> {
  // invoke directly: coreApi.ts reads the store, and store.ts calls this.
  const { invoke } = await import("@tauri-apps/api/core");
  await listen();
  names.set(game.id, game.name);
  noteDownloadTarget({ id: game.id, name: game.name });
  setSteamPhase(game.id, { phase: "starting" });
  return invoke<string>("plugin:eternal|steam_install_begin", { id: game.id, name: game.name });
}

/**
 * Core's way for a Steam game that isn't installed. Answers "started" when Core took the download (the row stays
 * and follows it), "stop" when it can't (the caller drops the row), or null to go on Aster's way (only outside the
 * app, or for a game that isn't Steam's). 1.4.0: a Steam download never falls back to Aster's install, which brought
 * Steam's own window up. 2.0.0 (1.4.0 tour): Core no longer waits on Steam: it starts the download in its own task
 * and returns at once; the row keeps Core's words for each step. 2.1.0: see steamPhase.ts for the words.
 */
export async function coreSteamInstall(game: Game): Promise<"started" | "stop" | null> {
  if (!isTauri || game.source !== "steam" || game.installed) return null;
  said.delete(game.id);
  let answer: string;
  try {
    answer = await begin(game);
  } catch (error) {
    // 1.4.0: never Aster's install, which brings Steam's own window up ("Waiting for Steam").
    console.warn("[core] steam install", error);
    setSteamPhase(game.id, null);
    say("unreachable", game.id, game.name, "", "warn");
    said.delete(game.id);
    return "stop";
  }
  console.info("[core] steam install", game.id, answer);
  if (answer === "accepted") return "started";
  setSteamPhase(game.id, null);
  say(answer === "off" ? "off" : "failed", game.id, game.name, "", "warn");
  said.delete(game.id);
  return "stop";
}

/**
 * 2.1.0: a press on a Steam row Core started (its Activities row, the game page's download tile). Queued behind
 * another download: Start now (Steam's own "download now" for it). Steam didn't answer: tries again. Answers whether
 * the press was the row's. 2.2.0: Steam needs him: Steam comes forward, for this press only.
 */
export function coreSteamRowPress(game: Pick<Game, "id" | "name">): boolean {
  const press = steamRowPress(game.id);
  if (!press) return false;
  if (press === "start") {
    void import("../../store").then((store) => store.resumeSteamTransfer(game.id));
    return true;
  }
  if (press === "check") {
    // 2.4.0: the row stayed the same for 20 s: the Downloads check, for this game.
    openDownloadsCheck({ id: game.id, name: game.name });
    return true;
  }
  if (press === "clear") {
    // 2.4.0: his press closes the game in the way of the quiet restart; Core's start goes on by itself once it's closed.
    const blocker = steamPhase(game.id);
    if (!blocker?.game) { openDownloadsCheck({ id: game.id, name: game.name }); return true; }
    console.info("[core:downloads] closing the game in the way", blocker.game, "for", game.id);
    void import("../resume/api").then(({ closeGame }) => closeGame(blocker.game!, { fully: true, quiet: true }))
      .then(() => notify(t("Closing {game}. {name} starts once it's gone.", { game: blocker.detail ?? t("the game"), name: game.name }), "info", "installs"),
        (error) => { console.warn("[core:downloads] close", error); notify(t("{game} didn't close. Try again, or close it yourself.", { game: blocker.detail ?? t("The game") }), "warn", "installs"); });
    return true;
  }
  if (press === "sign_in") {
    // Settings' own Steam sign-in; once Core is signed in, A tries the download again.
    void import("../../store").then((store) => {
      if (store.useStore.getState().accounts?.steam.connected) void coreSteamRetry(game);
      else store.openSignIn("steam");
    });
    return true;
  }
  if (press === "open") {
    void import("@tauri-apps/api/core").then(({ invoke }) => invoke<string>("plugin:eternal|steam_install_open", { id: game.id }))
      .then((state) => {
        console.info("[core:downloads] open Steam", game.id, state);
        if (state === "failed") notify(t("Steam wouldn't come forward just now. Try A again in a moment."), "warn", "installs");
      }, (error) => console.warn("[core:downloads] open Steam", error));
    return true;
  }
  void coreSteamRetry(game);
  return true;
}

/** 2.4.0: X › Check why on a Steam row Core started (Activities, the game page). */
export function coreSteamCheckWhy(game: Pick<Game, "id" | "name">) {
  openDownloadsCheck({ id: game.id, name: game.name });
}

/** 2.3.0: Retry: the download starts again from the first route (Steam's queue is asked to resume a held one). */
function coreSteamRetry(game: Pick<Game, "id" | "name">) {
  said.delete(game.id);
  void begin(game as Game).then((answer) => {
    if (answer === "accepted") return;
    setSteamPhase(game.id, null);
    say(answer === "off" ? "off" : "failed", game.id, game.name, "", "warn");
    void touchRow(game.id, true);
  }, (error) => {
    console.warn("[core] steam install retry", error);
    setSteamPhase(game.id, { phase: "no_answer" });
    void touchRow(game.id, false);
  });
  void touchRow(game.id, false);
}

/** 2.0.0: a row still waiting on Steam (not yet followed) goes when its download is cancelled. */
export function steamRowWaiting(id: string): boolean {
  return !!steamPhase(id);
}

const CANCEL = {
  never: ["Steam never had {name}. The row's gone.", "{name} never reached Steam's downloads. Nothing to remove."],
  removed: ["Removed {name} from Steam's downloads.", "{name} is out of Steam's downloads."],
  kept: ["Steam kept {name} in its downloads. I've stopped my part; its own Downloads page can remove it.",
    "Steam wouldn't let go of {name}. Core stopped; Steam's Downloads page has the rest."],
  unknown: ["Stopped {name}. Steam couldn't be asked about its own record, so check its Downloads page once.",
    "Stopped {name} on Core's side; Steam didn't answer about its own copy."],
  failed: ["Stopped {name} on Core's side. Steam didn't answer just now."],
} as const;
const cancelTurn: Record<string, number> = {};
function sayCancel(kind: keyof typeof CANCEL, name: string) {
  const lines = CANCEL[kind];
  const index = (cancelTurn[kind] = ((cancelTurn[kind] ?? -1) + 1) % lines.length);
  notify(t(lines[index], { name }), kind === "never" || kind === "removed" ? "info" : "warn", "installs");
}

/**
 * 1.4.0 (Vonn's tour: "Can't cancel download"): Cancel on a downloading Steam game takes it out of Steam's own
 * queue through Steam's connection, as Steam's Downloads page does, and Core stops following it. Never opens Steam.
 * 2.4.0 (plan item 7; his photo: "out of Steam's queue" for a game Steam never listed, and a follower still running 22
 * minutes later): Cancel stops all of Core's work for the game and removes the row, saying what Steam really did.
 */
export async function coreSteamCancel(game: Game): Promise<void> {
  let state = "failed";
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    state = await invoke<string>("plugin:eternal|steam_download_cancel", { id: game.id });
  } catch (error) {
    console.warn("[core:downloads] cancel", error);
  }
  console.info("[core:downloads] cancel", game.id, state);
  const end = cancelEnd(state);
  if (end.drop) { setSteamPhase(game.id, null); said.delete(game.id); void touchRow(game.id, true); }
  sayCancel(end.say, game.name);
}
