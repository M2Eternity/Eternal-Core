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
} as const;
const turn: Record<string, number> = {};

function say(kind: keyof typeof SAY, name: string, detail = "", tone: "info" | "warn" = "info") {
  const lines = SAY[kind];
  const index = (turn[kind] = ((turn[kind] ?? -1) + 1) % lines.length);
  notify(t(lines[index], { name, detail }), tone, "installs");
}

/**
 * Core's way for a Steam game that isn't installed. Answers "started" when Steam took the download (the row
 * stays and follows it), "stop" when it didn't (the caller drops the row), or null to go on Aster's way.
 */
export async function coreSteamInstall(game: Game): Promise<"started" | "stop" | null> {
  if (!isTauri || game.source !== "steam" || game.installed) return null;
  let outcome: Outcome;
  try {
    // invoke directly: coreApi.ts reads the store, and store.ts calls this.
    const { invoke } = await import("@tauri-apps/api/core");
    outcome = await invoke<Outcome>("plugin:eternal|steam_install_background", { id: game.id, name: game.name });
  } catch (error) {
    console.warn("[core] steam install", error);
    return null;
  }
  console.info("[core] steam install", game.id, outcome.state);
  switch (outcome.state) {
    case "started": say("started", game.name); return "started";
    case "queued": say("queued", game.name); return "stop";
    case "off": say("off", game.name); return "stop";
    case "unreachable": say("unreachable", game.name); return "stop";
    // Steam's own window is up for the player's step; Aster's follower waits for the download from here.
    case "needs_you": say("needs_you", game.name); return null;
    case "failed": say("failed", game.name, outcome.detail ? `: ${outcome.detail}` : "", "warn"); return "stop";
    default: return null;
  }
}
