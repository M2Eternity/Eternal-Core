// Core 1.3.0: pressing Download on a Steam game no longer throws Steam's Install window on screen.
// With Gaming Mode › Steam › "Let Core run Steam updates" on, Core starts the download through Steam in
// the background (src-tauri/src/eternal/steam_install.rs) and its progress shows in Activities; with it
// off, Core says so in one line and leaves Steam where it is. A step that is the player's own (a licence
// agreement, a CD key) brings Steam's window up for them, and Aster's own follower takes it from there.
import { isTauri } from "../../api";
import { t } from "../../i18n";
import { notify } from "../../notifications";
import type { Game } from "../../types";

type Outcome = { state: "started" | "queued" | "off" | "unreachable" | "needs_you" | "failed" | "unsupported"; detail?: string };

// Several ways of saying each thing, taken in turn, so the same line doesn't come back every time.
const SAY = {
  started: ["Downloading {name} through Steam. Progress is in Activities.", "{name} is on its way down. Activities has the progress.",
    "Steam's fetching {name}. I'll keep an eye on it in Activities."],
  queued: ["Steam has {name} in its queue. It'll show in Activities once Steam starts it."],
  off: ["I can't start {name} while Steam keeps me out. Turn on Let Core run Steam updates in Settings › Gaming Mode › Steam.",
    "Steam downloads need Let Core run Steam updates (Settings › Gaming Mode › Steam). Then {name} is one press away."],
  unreachable: ["Steam hasn't opened its door to me yet. Restart Steam from Settings › Gaming Mode › Steam, then try {name} again.",
    "Steam isn't answering me just now. A restart of Steam usually sorts it; then try {name} again."],
  needs_you: ["Steam wants your answer before {name} downloads. Its window is up.", "{name} needs a yes from you in Steam's window first."],
  failed: ["Steam couldn't start {name}{detail}.", "Steam turned {name} down{detail}."],
  unsupported: ["This Steam won't let me start {name} quietly. Restart Steam from Settings › Gaming Mode › Steam, then try again.",
    "Steam isn't taking quiet downloads right now. A restart of Steam (Settings › Gaming Mode › Steam) should fix it for {name}."],
} as const;
const turn: Record<string, number> = {};

function say(kind: keyof typeof SAY, name: string, detail = "", tone: "info" | "warn" = "info") {
  const lines = SAY[kind];
  const index = (turn[kind] = ((turn[kind] ?? -1) + 1) % lines.length);
  notify(t(lines[index], { name, detail }), tone, "installs");
}

/**
 * Core's way for a Steam game that isn't installed. Answers "started" when Steam took the download (the row
 * stays and follows it), "stop" when it didn't (the caller drops the row), or null to go on Aster's way (only
 * outside the app, or for a game that isn't Steam's). 1.4.0: a Steam download never falls back to Aster's
 * install, which brought Steam's own window up; a slow answer counts as queued and is followed once Steam lists it.
 */
export async function coreSteamInstall(game: Game): Promise<"started" | "stop" | null> {
  if (!isTauri || game.source !== "steam" || game.installed) return null;
  let outcome: Outcome;
  try {
    // invoke directly: coreApi.ts reads the store, and store.ts calls this.
    const { invoke } = await import("@tauri-apps/api/core");
    outcome = await invoke<Outcome>("plugin:eternal|steam_install_background", { id: game.id, name: game.name });
  } catch (error) {
    // 1.4.0: never Aster's install, which brings Steam's own window up ("Waiting for Steam").
    console.warn("[core] steam install", error);
    say("unreachable", game.name);
    return "stop";
  }
  console.info("[core] steam install", game.id, outcome.state);
  switch (outcome.state) {
    case "started": say("started", game.name); return "started";
    case "queued": say("queued", game.name); return "stop";
    case "off": say("off", game.name); return "stop";
    case "unreachable": say("unreachable", game.name); return "stop";
    // Steam's small dialog is up for the player's step; Core follows the download once Steam lists it
    // (src-tauri/src/eternal/steam_install.rs), so nothing else opens Steam (1.4.0).
    case "needs_you": say("needs_you", game.name); return "stop";
    case "failed": say("failed", game.name, outcome.detail ? `: ${outcome.detail}` : "", "warn"); return "stop";
    case "unsupported": say("unsupported", game.name); return "stop";
    default: say("queued", game.name); return "stop";
  }
}

const CANCEL = {
  ok: ["{name} is out of Steam's queue.", "Taken {name} off Steam's list. Nothing more comes down."],
  off: ["I can't reach Steam's queue while Let Core run Steam updates is off (Settings › Gaming Mode › Steam)."],
  other: ["Steam wouldn't let go of {name} just now. Try Cancel again in a moment.", "Steam kept {name} in its queue. One more try usually does it."],
} as const;
const cancelTurn: Record<string, number> = {};
function sayCancel(kind: keyof typeof CANCEL, name: string) {
  const lines = CANCEL[kind];
  const index = (cancelTurn[kind] = ((cancelTurn[kind] ?? -1) + 1) % lines.length);
  notify(t(lines[index], { name }), kind === "ok" ? "info" : "warn", "installs");
}

/**
 * 1.4.0 (Vonn's tour: "Can't cancel download"): Cancel on a downloading Steam game takes it out of Steam's own
 * queue through Steam's connection, as Steam's Downloads page does, and Core stops following it. Never opens Steam.
 */
export async function coreSteamCancel(game: Game): Promise<void> {
  let state = "unreachable";
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    state = await invoke<string>("plugin:eternal|steam_download_cancel", { id: game.id });
  } catch (error) {
    console.warn("[core] steam cancel", error);
  }
  console.info("[core] steam cancel", game.id, state);
  sayCancel(state === "ok" ? "ok" : state === "off" ? "off" : "other", game.name);
}
