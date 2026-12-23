// Core 2.3.0: shortcuts (controls.md §3, board T22ControlMap). View (Select) is only the shortcut key: View + a button runs
// a shortcut, never the button's own meaning. input.ts reports every button that joins or leaves a held View (and a back
// button pressed on its own); this module turns them into Core's actions, with the map's two holds (a chord held 0.6 s
// runs its "hold" shortcut, 1 s with a ring for anything final such as Sleep). Over a game Rust reads the same chords
// (src-tauri/src/eternal/shortcuts.rs) for the shortcuts set to work "In games", and asks this module to run them.
//
// Also here: the shell's own actions (Orbit, Home, Activities, Jarvis, Settings) that stand-ins and shortcuts reach, and
// View standing in for L3 on pads with no stick to click (the 8BitDo GameCube and 64; the Wii Remote in ../devices/wiimote.ts).
import { create } from "zustand";
import { isTauri } from "../../api";
import { t } from "../../i18n";
import { dispatch, setCoreChord, setCoreViewAlone, type ChordInput, type CoreChordPhase } from "../../input";
import { toast, useStore } from "../../store";
import { core } from "../coreApi";
import { kindOf } from "../control/menuMap";
import { eternalSettings, setEternal } from "../settings";
import { CONFIRM_MS, comboKey, comboLogWords, createRepeatGuard, defaultShortcuts, HOLD_MS, MUSIC_SHORTCUTS, musicShortcutOff, NO_STICK_CLICK,
  selectTalks, SHORTCUT_ACTIONS, SHORTCUT_DEFAULT_ROUNDS, SHORTCUT_REPEAT_MS, TAP_LIMIT_MS, upgradeShortcuts, type ChordButton,
  type ChordGesture, type ShortcutId } from "./map";
import { cancelSelectTalk, selectTalking, startSelectTalk } from "./selectTalk";

// ---- The shell's own actions ---------------------------------------------------------------------------------------------

export type ShellAction = "orbit" | "home" | "activities" | "activitiesPage" | "jarvis" | "search" | "settings";
const shell: Partial<Record<ShellAction, () => void>> = {};
/** CoreControls registers what each shell action does (it holds App's navigation). */
export function registerShell(actions: Partial<Record<ShellAction, () => void>>) { Object.assign(shell, actions); }
export function runShell(action: ShellAction): boolean {
  const run = shell[action];
  if (!run) return false;
  run();
  return true;
}

// ---- Pads ---------------------------------------------------------------------------------------------------------------

type PadRef = { native?: { vendorId?: number | null; productId?: number | null; name?: string | null }; id?: string };
export function padKind(pad: PadRef): string {
  if (pad.native) return kindOf(pad.native.vendorId, pad.native.productId, pad.native.name);
  const id = pad.id ?? "";
  const vendor = /vendor:?\s*([0-9a-f]{4})/i.exec(id)?.[1];
  const product = /product:?\s*([0-9a-f]{4})/i.exec(id)?.[1];
  return kindOf(vendor ? parseInt(vendor, 16) : null, product ? parseInt(product, 16) : null, id);
}
/** A pad with no stick to click: View is its L3 (tap Orbit, hold Home). */
export const noStickClick = (pad: PadRef) => (NO_STICK_CLICK as readonly string[]).includes(padKind(pad));

// ---- The table ----------------------------------------------------------------------------------------------------------

export type ShortcutTable = Record<string, { action: ShortcutId; inGames: boolean }>;
const KNOWN = new Set<string>(SHORTCUT_ACTIONS.map((action) => action.id));

/** His shortcuts: what he set in Settings › Controllers › Shortcuts, or Core's defaults. */
export function shortcutTable(): ShortcutTable {
  const saved = eternalSettings().shortcuts;
  if (!saved) return defaultShortcuts();
  const out: ShortcutTable = {};
  for (const [combo, entry] of Object.entries(saved)) if (KNOWN.has(entry.action)) out[combo] = { action: entry.action as ShortcutId, inGames: !!entry.inGames };
  return out;
}
export function saveShortcutTable(table: ShortcutTable | null) { return setEternal({ shortcuts: table }); }

// ---- Running a shortcut -------------------------------------------------------------------------------------------------

const log = (line: string, area = "shortcuts") => { void import("../../api").then(({ api }) => api.log("info", `[core:${area}] ${line}`)).catch(() => {}); };

/** Core 2.5.0 (his 2.4.0 tour: View + R2 skipped three songs): one run per shortcut per quarter second, from either reader. */
const repeatGuard = createRepeatGuard();

/** Core 2.5.0: the game behind Core's own windows (the Control Center over a game reads chords here): when it's an
 *  emulator, the music shortcuts stay off, since emulators read Select + L2/R2/R1 as their hotkeys. Rust keeps the same rule
 *  over games (shortcuts.rs) and logs it once per game; this logs once per emulator name. */
let musicOffSaid = "";
async function musicOffFor(id: ShortcutId): Promise<string | undefined> {
  if (!isTauri || !MUSIC_SHORTCUTS.includes(id)) return undefined;
  const front = await core<string | null>("shortcuts_front_game").catch(() => null);
  const emulator = musicShortcutOff(id, front);
  if (emulator && musicOffSaid !== emulator) log(`music shortcuts off: ${emulator} is in front`);
  musicOffSaid = emulator ?? "";
  return emulator;
}

/** Runs one of Core's shortcut actions. `where`: "game" when Rust read it over a game. */
export async function runShortcut(id: ShortcutId, where: "core" | "game" = "core") {
  const at = performance.now();
  if (!repeatGuard(id, at)) { log(`${id} (${where}) again within ${SHORTCUT_REPEAT_MS} ms: not run twice`); return; }
  if (where === "core" && await musicOffFor(id)) return;
  log(`${id} (${where}) at ${Math.round(at)} ms`);
  try {
    switch (id) {
      case "pip": { const { corePipChord } = await import("../media/inputHooks"); corePipChord(); return; }
      case "jarvis": {
        // Listening lasts while Y stays down in the chord; over a game (Rust told us) for a few seconds.
        const { startTalking } = await import("./VoicePanel");
        const since = performance.now();
        startTalking(where === "game" ? () => performance.now() - since < GAME_TALK_MS : () => chordNow.has("y"));
        return;
      }
      case "lastGame": await switchToLastGame(); return;
      case "screenshot": case "record": {
        if (!isTauri) return;
        await core("capture_now", { kind: id === "record" ? "clip" : "shot", delayMs: 0 });
        return;
      }
      case "mute": if (isTauri) await core("shortcut_mute"); return;
      case "micMute": {
        // Core 2.5.0 (his "Add all three", 22 Dec): mutes the default recording device, which Discord and Xbox both use. The
        // command is the system slice's (src-tauri/src/eternal/mic.rs); if this build lacks it, say so in the log, nothing else.
        if (!isTauri) return;
        try { await core("core_mic_mute_toggle"); }
        catch (error) { log(`micMute: Core's mic command didn't answer (${error instanceof Error ? error.message : String(error)}); nothing changed`); }
        return;
      }
      // Play or pause (2.5.0 default View + R1, his yes to the 2.4.0 review's Question 4): the music engine's own action, which
      // plays or pauses YouTube Music, a file or a podcast; when nothing is loaded it falls through to the source toggle.
      case "previousTrack": case "nextTrack": case "playPause": {
        if (id === "playPause") { const { musicPlayPause } = await import("../music/player"); if (musicPlayPause()) return; }
        // 2.5.0: an episode in picture in picture takes Next (the next episode) before the music does.
        if (id === "nextTrack") { const { pipTakesNextTrack } = await import("../media/pipPlayer"); if (pipTakesNextTrack()) return; }
        const [{ playerControl }, { useMusic }, { usePodcastPlayer }] = await Promise.all([import("../music/source"), import("../../music"),
          import("../music/podcastPlayer")]);
        const podcast = usePodcastPlayer.getState(), music = useMusic.getState();
        // Whatever plays now; else what's paused (a podcast, then files); else YouTube Music, which answers if it has a song.
        const source = podcast.playing ? "podcast" : music.playing ? "local" : podcast.episode ? "podcast" : music.index >= 0 ? "local" : "youtubeMusic";
        await playerControl({ source, shuffle: false, repeat: "off" }, id === "playPause" ? "toggle" : id === "nextTrack" ? "next" : "previous");
        return;
      }
      case "sleep": { const { sleepPc } = await import("../controlCenter/power"); await sleepPc(); return; }
      case "settings": runShell("settings"); return;
      case "fpsOverlay": { const { togglePerformancePin } = await import("../controlCenter/performance"); togglePerformancePin(); return; }
      case "quickSettings": case "controlCenter": dispatch("home"); return;
      case "activities": runShell("activities"); return;
      case "orbit": runShell("orbit"); return;
      case "home": runShell("home"); return;
    }
  } catch (error) {
    log(`${id} failed: ${error instanceof Error ? error.message : String(error)}`);
    toast(t("That shortcut didn't work this time."), "warn");
  }
}

/** Quick Resume's last game: suspends the one in front (when it can) and resumes the newest suspended other one. */
async function switchToLastGame() {
  const { suspendedGames, resumeGame, suspendGame, canSuspend } = await import("../resume/api");
  const running = useStore.getState().running.at(-1)?.id;
  const other = suspendedGames().find((game) => game.id !== running);
  if (!other) { toast(t("No other game is waiting in Quick Resume."), "info"); return; }
  if (running && canSuspend(running).ok) await suspendGame(running).catch(() => undefined);
  await resumeGame(other.id);
}

// ---- Reading chords (input.ts) ------------------------------------------------------------------------------------------

/** Settings › Controllers › Shortcuts listens here while it waits for "Press the buttons". */
export const useShortcutRecorder = create<{ listening: boolean; held: ChordButton[]; result: { combo: string } | null }>(() => ({
  listening: false, held: [], result: null,
}));

type Pending = { buttons: ChordButton[]; started: number; timers: number[]; fired: boolean; tap?: () => void };
/** The buttons held in the chord right now (View + Y keeps Jarvis listening while Y stays down). */
const chordNow = new Set<ChordButton>();
/** Over a game Core can't tell when Y is let go: Jarvis listens this long. */
const GAME_TALK_MS = 6000;
let pending: Pending | undefined;
const clearPending = () => { pending?.timers.forEach((timer) => window.clearTimeout(timer)); pending = undefined; };

function keyOf(buttons: readonly ChordButton[], gesture: ChordGesture) { return comboKey({ buttons, gesture }); }

/** One button joined or left the chord. Exported for tests and the Wii Remote's reader. */
export function chordEvent(phase: CoreChordPhase, button: ChordInput | undefined, held: readonly ChordInput[], withView: boolean) {
  const buttons = [...(withView ? ["view"] : []), ...held] as ChordButton[];
  chordNow.clear();
  if (phase !== "end") buttons.forEach((button) => chordNow.add(button));
  // Core 2.5.0: a button joined a View held for Jarvis: Jarvis lets go (nothing is asked) and the shortcut runs as usual.
  if (phase === "press" && withView && button) selectJoined(button);
  const recorder = useShortcutRecorder.getState();
  if (recorder.listening) { record(phase, buttons); return; }
  if (phase !== "press") {
    if (pending && !pending.fired && performance.now() - pending.started <= TAP_LIMIT_MS) pending.tap?.();
    clearPending();
    return;
  }
  clearPending();
  // Stand-ins every pad has (map.ts STAND_IN_CHORDS): View + ↑ is R3 (Activities; held, its page), View + ← / → L1 / R1.
  if (withView && held.length === 1) {
    if (button === "up") { startHold(buttons, () => runShell("activities"), () => runShell("activitiesPage"), HOLD_MS); return; }
    if (button === "left" || button === "right") { dispatch(button === "left" ? "lb" : "rb"); return; }
  }
  const table = shortcutTable();
  const tapKey = keyOf(buttons, "tap"), holdKey = keyOf(buttons, "hold"), confirmKey = keyOf(buttons, "confirm");
  const tap = table[tapKey], hold = table[holdKey], confirm = table[confirmKey];
  if (!tap && !hold && !confirm) { log(`no shortcut on ${tapKey}`); return; }
  const later = hold ?? confirm;
  // 2.5.0: each run says which gesture it was ("View+B tap -> micMute", "View+B hold -> mute").
  const run = (combo: string, id: ShortcutId) => () => { log(`${comboLogWords(combo)} -> ${id}`); void runShortcut(id); };
  if (!later) { run(tapKey, tap!.action)(); return; }
  // A tap waits for the let-go (under the map's tap limit); the hold runs at its length (1 s, with a warning, for a confirm).
  startHold(buttons, tap ? run(tapKey, tap.action) : undefined, run(hold ? holdKey : confirmKey, later.action), hold ? HOLD_MS : CONFIRM_MS,
    confirm && !hold ? SHORTCUT_ACTIONS.find((action) => action.id === confirm.action)?.label : undefined);
}

/** Core 2.5.0: another button joined the View held for Jarvis. */
function selectJoined(button: ChordInput) {
  if (!selectTalking()) return;
  cancelSelectTalk();
  log(`Select joined by ${comboLogWords(button).replace(/ tap$/, "")} -> shortcut, talk cancelled`, "jarvis");
}

function startHold(buttons: ChordButton[], tap: (() => void) | undefined, held: () => void, ms: number, warn?: string) {
  const entry: Pending = { buttons, started: performance.now(), timers: [], fired: false, tap };
  pending = entry;
  // A hold to confirm says what it's about to do, once the press is past a tap.
  if (warn) entry.timers.push(window.setTimeout(() => { if (pending === entry) toast(t("Keep holding: {what}", { what: t(warn) }), "info"); }, TAP_LIMIT_MS));
  entry.timers.push(window.setTimeout(() => { if (pending !== entry) return; entry.fired = true; held(); }, ms));
}

let recordStarted = 0;
let recordMost: ChordButton[] = [];
function record(phase: CoreChordPhase, buttons: ChordButton[]) {
  if (phase === "press") {
    if (!useShortcutRecorder.getState().held.length) { recordStarted = performance.now(); recordMost = []; }
    if (buttons.length > recordMost.length) recordMost = buttons;
    useShortcutRecorder.setState({ held: buttons });
    return;
  }
  if (phase === "release" && buttons.length > (buttons.includes("view") ? 1 : 0)) { useShortcutRecorder.setState({ held: buttons }); return; }
  const ms = performance.now() - recordStarted;
  const gesture: ChordGesture = ms >= CONFIRM_MS ? "confirm" : ms >= HOLD_MS ? "hold" : "tap";
  useShortcutRecorder.setState({ listening: false, held: [], result: { combo: keyOf(recordMost, gesture) } });
}

// ---- New defaults for a saved table (2.5.0) ------------------------------------------------------------------------------

/** Core 2.5.0: his table may already be saved (Settings › Controllers › Shortcuts), so Core's defaults added since (play or
 *  pause, mute your mic) join it once, where their combination is free, after settings have loaded. Taken off later, they
 *  stay off: shortcutDefaults remembers the round. Round 2 moves Mute all sound from the View + B tap to holding View + B
 *  while it's still Core's there, and puts Mute your mic on the tap; buttons he set himself are never touched. */
function addNewDefaults() {
  const latest = SHORTCUT_DEFAULT_ROUNDS.length - 1;
  const tryOnce = () => {
    if (!useStore.getState().settings) return false;
    const { shortcuts: saved, shortcutDefaults: done } = eternalSettings();
    if ((done ?? 0) >= latest) return true;
    if (!saved) { void setEternal({ shortcutDefaults: latest }); return true; } // Core's defaults already include them
    const { table, notes } = upgradeShortcuts(saved, done ?? 0);
    void setEternal({ shortcuts: table, shortcutDefaults: latest });
    log(`Core's new defaults and his table: ${notes.length ? notes.join("; ") : "nothing to change"}`);
    return true;
  };
  if (tryOnce()) return;
  const stop = useStore.subscribe(() => { if (tryOnce()) stop(); });
}

// ---- Wiring -------------------------------------------------------------------------------------------------------------

let wired = false;
/** Called once (CoreControls): input.ts's View and chord hooks, Rust's in-game shortcuts. */
export function watchShortcuts() {
  if (wired) return;
  wired = true;
  setCoreChord((_pad, phase, button, held, withView) => chordEvent(phase, button, held, withView));
  setCoreViewAlone((pad, phase, button) => {
    // Core 2.5.0: View held alone 1 s talks to Jarvis on Core's own screens (input.ts reads pads only while Core is in
    // front, and asks only for its main page), never on a pad whose held − is Home.
    if (phase === "talk") {
      if (!selectTalks(padKind(pad), "core")) return false;
      startSelectTalk();
      return true;
    }
    if (phase === "joined") { if (button) selectJoined(button); return true; }
    if (!noStickClick(pad)) return false;
    if (phase === "hold") runShell("home");
    return true;
  });
  window.addEventListener("blur", clearPending);
  addNewDefaults();
  if (!isTauri) return;
  void import("@tauri-apps/api/event").then(({ listen }) => listen<{ action: string }>("core-shortcut", ({ payload }) => {
    if (KNOWN.has(payload.action)) void runShortcut(payload.action as ShortcutId, "game");
  }));
  // Rust reads the chords over games: it gets the shortcuts set to work there (picture in picture stays pip.rs's own).
  let sent = "";
  const send = () => {
    const table = shortcutTable();
    // The whole table, each with its "In games"; Rust keeps those that are on (and leaves picture in picture to pip.rs).
    const list = Object.entries(table).map(([combo, entry]) => ({ combo, action: entry.action, inGames: entry.inGames }));
    const key = JSON.stringify(list);
    if (key === sent) return;
    sent = key;
    void core("shortcuts_in_games", { list }).catch((error) => log(`in-game shortcuts not sent: ${String(error)}`));
  };
  send();
  useStore.subscribe(send);
}
