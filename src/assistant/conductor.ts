// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** A conversation with Aster, from the call to the silence that ends it. It goes on by what the listener and the voice
 *  tell, not by its own clock: behind a game Windows slows this page's timers down. */
import { api } from "../api";
import { invoke } from "../asterApi";
import { t } from "../i18n";
import { currentDevice, currentHomeShortcut, currentPadProfile, padHapticsOn } from "../input";
import { gamesRunning, outOfSight, useStore } from "../store";
import { actions, type Outcome } from "./actions";
import { dueAlerts, resumeAlerts } from "./alerts";
import { Answers, type Line } from "./answers";
import { calls, halts, shown, stops, type Alert } from "./clock";
import { decide, type Heard, type Open } from "./decide";
import english from "./en/answers.txt?raw";
import french from "./fr/answers.txt?raw";
import german from "./de/answers.txt?raw";
import spanish from "./es/answers.txt?raw";
import portuguese from "./pt/answers.txt?raw";
import italian from "./it/answers.txt?raw";
import { forgetSent, musicNames, names } from "./names";
import { assistantSettings, downloadAll, followFiles, missingPacks, onSignal, order, packReady, useAssistant, useAssistantFiles, type AssistantLanguage, type Signal } from "./session";
import type { Scene } from "./stage";

const TEXTS: Record<AssistantLanguage, string> = { it: italian, en: english, fr: french, de: german, es: spanish, pt: portuguese };
const spoken = new Map<string, Answers>();
function answersFor(language: AssistantLanguage) {
  let answers = spoken.get(language);
  if (!answers) spoken.set(language, answers = new Answers(TEXTS[language]));
  return answers;
}

class Gone extends Error {}
/** The conversation under way: a new number, and whoever waited for the old one stops. */
let turn = 0, active = false, sayings = 0, scenes = 0, last: Line | null = null, lastSecret = false, used = 0;
let inbox: Signal[] = [];
let waiter: { events: string[]; give: (signal: Signal | null) => void; drop: () => void } | null = null;

const playing = () => gamesRunning(useStore.getState()).length > 0;
/** Orders that nobody needs an answer to. */
const send = (what: Parameters<typeof order>[0]) => { used = Date.now(); void order(what).catch(() => {}); };
const cue = (name: string) => send({ do: "cue", name });
/** The same sound, felt on the pad. */
const feel = (name: "arrive" | "wake" | "bye") => void invoke("assistant_pulse", { cue: name, theme: assistantSettings().theme, felt: padHapticsOn() }).catch(() => {});

function show(act: Scene["act"], more: Omit<Scene, "n" | "act"> = {}) {
  const scene: Scene = { n: ++scenes, act, ...more };
  useAssistant.setState({ scene });
  if (act === "hello") return;
  const call = { device: currentDevice(), profile: currentPadProfile(), home: currentHomeShortcut() };
  // With what is needed there to put these in order, and to decide who draws it (notice_overlay.rs).
  void invoke("notice_overlay_assistant", { state: { ...scene, call, page: Math.floor(performance.timeOrigin), look: performance.now(), seen: !outOfSight() } }).catch(() => {});
}
const clear = () => {
  useAssistant.setState({ scene: null });
  void invoke("notice_overlay_assistant", { state: { act: "gone", n: ++scenes, page: Math.floor(performance.timeOrigin) } }).catch(() => {});
};

/** The next of these signals, or null when none comes in time. */
function next(ms: number, ...events: string[]): Promise<Signal | null> {
  return new Promise((resolve, reject) => {
    const at = inbox.findIndex((signal) => events.includes(signal.event));
    if (at >= 0) { const found = inbox[at]; inbox = inbox.slice(at + 1); return resolve(found); }
    inbox = [];
    const over = () => { window.clearTimeout(handle); waiter = null; };
    const handle = window.setTimeout(() => { over(); resolve(null); }, ms);
    waiter = { events, give: (signal) => { over(); resolve(signal); }, drop: () => { over(); reject(new Gone()); } };
  });
}
/** Whatever it was waiting for, it was sent away meanwhile. */
async function still<T>(work: Promise<T>): Promise<T> {
  const mine = turn;
  const result = await work;
  if (mine !== turn) throw new Gone();
  return result;
}
const pause = (ms: number) => still(new Promise<void>((done) => window.setTimeout(done, ms)));

function hear(signal: Signal) {
  if (signal.event === "level") return;
  if (signal.event === "keys") return useAssistantFiles.setState({ keys: Number(signal.keys ?? 0) });
  if (signal.event === "due") { for (const alert of dueAlerts()) remind(alert); return; }
  // Home, while it rings, the circle over a game, or «Stop» said over what it is saying.
  if (signal.event === "stopped") return dismiss();
  if (signal.event === "pressed" || signal.event === "called") {
    if (takeover) return takeover(signal);
    if (useAssistant.getState().dictating) return;
    if (signal.event === "pressed" && (active || reading())) dismiss();
    else if (!active) void converse();
    return;
  }
  if (signal.event === "gone") forgetSent();
  if (takeover) return takeover(signal);
  if (!active) return;
  if (waiter?.events.includes(signal.event)) waiter.give(signal); else inbox.push(signal);
}

/** Called again while it listens or answers, or sent away: it goes at once. */
export function dismiss() {
  if (!active) { if (reading()) away({ now: true }); return; }
  turn++;
  waiter?.drop();
  void invoke("assistant_think_stop").catch(() => {});
  send({ do: "cancel" }); send({ do: "quiet" });
  end(true);
}

/** After an answer the microphone is closed at once, and the answer can still be read for this long: with the time the
 *  mark takes to go, less than three seconds. */
const READ = 2200;
let readUntil = 0;
const reading = () => Date.now() < readUntil;

/** The quick settings of this PC are read only while somebody talks to Aster. */
let closeSettings: (() => void) | null = null;
async function openSettings(mine: number) {
  const { openSettings: open } = await import("./settingsBridge");
  if (active && mine === turn && !closeSettings) closeSettings = open(() => { if (active) void tellNames(); });
}

function end(now = false, wait = 0) {
  if (!active) return;
  active = false;
  closeSettings?.();
  closeSettings = null;
  inbox = [];
  cue("bye");
  feel("bye");
  send({ do: "rest" });
  away({ now, wait });
}
function away(how: { now?: boolean; wait?: number }) {
  const wait = how.wait ?? 0;
  readUntil = wait ? Date.now() + wait + 300 : 0;
  show("leave", { now: how.now, wait });
  const mine = scenes;
  // The circle and Aster's own buttons still send it away while the answer is there.
  if (!wait) useAssistant.setState({ talking: false });
  else window.setTimeout(() => { if (scenes === mine) useAssistant.setState({ talking: false }); }, wait);
  // The mark goes back by itself; the window over a game is let go after it.
  window.setTimeout(() => {
    if (scenes === mine) clear();
    nextReminder();
  }, wait + 2200);
}

function begin(pulse = true) {
  active = true; inbox = []; last = null; readUntil = 0; turn++;
  useAssistant.setState({ talking: true });
  show("arrive");
  const { appInFront, youtubeSiteOpen, youtubeSiteBackground } = useStore.getState();
  const arrival = outOfSight() || appInFront || youtubeSiteOpen && !youtubeSiteBackground ? "arrive" : "wake";
  cue(arrival);
  if (pulse) feel(arrival);
}

/** The mark is on its way for this long: what a talk needs is got ready after it, or it would hold the drawing back. */
const ARRIVAL = 680;
function prepare(mine: number) {
  window.setTimeout(() => {
    if (!active || mine !== turn) return;
    if (!playing()) send({ do: "warm", off: false });
    void tellNames();
    void musicNames().then(() => { if (active) void tellNames(); });
    void openSettings(mine).catch(() => {});
  }, ARRIVAL);
}

/** The library's names, told while nothing happens: the first sentence of all can hold one. */
export function namesAhead() { if (!active) void tellNames(); }

async function tellNames() {
  const all = await names(assistantSettings().language).catch(() => null);
  if (all) await order({ do: "names", names: all }).catch(forgetSent);
}

/** Says a line, and waits until it is over. The bubble comes with the voice, or alone when nobody can say it. */
async function say(line: Line, how: "done" | "lost" | "ask", secret = false) {
  const id = ++sayings;
  // Said again on request, a private line is still private.
  secret ||= line === last && lastSecret;
  await still(order({ do: "say", id, text: line.text, plain: line.plain ?? null, live: !playing(), keep: !secret }));
  let start: Signal | null;
  do start = await next(25_000, "speaking", "mute", "gone"); while (start && start.event !== "gone" && start.id !== id);
  // Too late: it must not talk over what comes next.
  if (!start) send({ do: "quiet" });
  thinking(false);
  show("speak", { text: assistantSettings().language === "it" ? shown(line.text) : line.text, how });
  if (how !== "ask") cue(how);
  if (start?.event === "speaking") {
    let over: Signal | null;
    do over = await next(Number(start.ms) + 4000, "spoken", "gone"); while (over && over.event !== "gone" && over.id !== id);
  } else await pause(Math.max(1600, line.text.length * 60));
  last = line; lastSecret = secret;
}

let beat = 0;
function thinking(on: boolean) {
  window.clearInterval(beat);
  beat = 0;
  if (!on) return;
  let step = 0;
  beat = window.setInterval(() => cue(`think${step++ % 4}`), 330);
}

/** What was said, or null when nobody spoke. */
async function listenOnce(): Promise<Heard | null> {
  await still(order({ do: "listen" }));
  show("listen");
  for (;;) {
    const signal = await next(60_000, "words", "heard", "silence", "deaf", "gone");
    if (signal?.event === "words") { show("words", { text: String(signal.text ?? "") }); continue; }
    if (signal?.event === "heard") return signal as unknown as Heard;
    if (signal?.event === "deaf") throw new Error("deaf");
    return null;
  }
}

/** The name alone, or the end of it: whoever said it is about to ask. */
const bare = (said: string) => { const words = said.toLowerCase().match(/[\p{L}]+/gu) ?? []; return words.length > 0 && words.length < 3 && !/^(ciao|bye)$/.test(words[0]!) && !/^(theater|later)$/.test(words.at(-1)!) && (calls(said) || /(^|[ae])[sz]?ter$/.test(words.at(-1)!)) && words.slice(0, -1).every((word) => word.length < 5); };
/** What needs the game under Aster awake: it changes the game's window or its picture, closes it, or puts something else
 *  in its place. */
const AWAKE = /^(open|game\.(play|resume|close|install)|lossless|setting|hdr|pc\.(off|hibernate|restart|desktop|home|performance)|search|screenshot)/;
const freeGame = () => playing() ? invoke("assistant_free_game").catch(() => {}) : Promise.resolve();

async function converse() {
  const { language, level } = assistantSettings(), answers = answersFor(language);
  begin();
  const mine = turn;
  try {
    prepare(mine);
    let open: Open | null = null, missed = 0;
    for (;;) {
      const heard = await listenOnce();
      if (!heard) break;
      if (halts(heard.said, language)) return dismiss();
      if (!open && !missed && bare(heard.said)) continue;
      cue("heard");
      show("think", { text: heard.text ?? heard.said });
      thinking(true);
      const step = decide(heard, open, answers, last);
      open = null;
      let done: Outcome, understood = true;
      if (step.kind === "ask") { done = { line: step.line, how: "ask", open: step.open, private: step.open.intent.startsWith("friends.") }; understood = !step.open.again; }
      else if (step.kind === "say") { done = { line: step.line, how: step.how }; understood = step.how !== "lost"; }
      else if (step.kind === "mind") {
        const known = level === "ai" && packReady("ai");
        const answer = known ? await still(invoke<string | null>("assistant_think", { question: step.question, language }).catch(() => null)) : null;
        done = answer ? { line: answers.line("mind", { answer })!, how: "done", private: true } : { line: answers.line(known ? "mind:none" : "nothing")!, how: "lost" };
        understood = known;
      } else {
        const act = actions({ answers, said: heard.said, language });
        if (AWAKE.test(step.intent)) await still(freeGame());
        done = await still(act(step.intent, step.details).catch((): Outcome => {
          api.log("warn", `assistant: ${step.intent} failed`);
          return { line: answers.line("failed")!, how: "lost" };
        }));
      }
      missed = understood ? 0 : missed + 1;
      // Asked to repeat once already: it lets it go.
      if (missed > 1) done = { line: answers.line("mind:none")!, how: "lost" };
      await say(done.line, done.how, done.private);
      if (done.after) { await still(freeGame()); done.after(); }
      // It has answered: it goes on listening only when it needs a reply, or when it asks to repeat. «And you?» at the
      // end of small talk is only a way of speaking.
      open = done.open ?? null;
      if (!open && !(done.how === "lost" && /\?\s*$/.test(done.line.text))) break;
      cue("soft");
    }
    end(false, last ? READ : 0);
  } catch (error) {
    if (error instanceof Gone || mine !== turn) return;
    thinking(false);
    // No microphone, or its process could not start: it says so and goes.
    if (error instanceof Error && error.message === "deaf") await say(answers.line("microphone:none")!, "lost").catch(() => {});
    else api.log("warn", `assistant: ${String(error)}`);
    if (mine === turn) end();
  } finally { if (mine === turn || !active) thinking(false); }
}

/** Timers and alarms that ended: one at a time, after what Aster is doing. */
const reminders: Alert[] = [];
function remind(alert: Alert) { reminders.push(alert); nextReminder(); }
function nextReminder() {
  if (active || takeover || useAssistant.getState().dictating) return;
  const alert = reminders.shift();
  if (alert) void ring(alert);
}
/** It goes on this long when nobody stops it. */
const RINGS = 3 * 60_000;
/** Aster says what it is and rings, with everything else turned down, until Home is pressed or «Stop» is said. */
async function ring(alert: Alert) {
  const now = assistantSettings(), { enabled, language } = now;
  if (!enabled || !packReady(language)) return;
  const tone = alert.length == null ? { tone: now.alarmTone, volume: now.alarmVolume / 100 } : { tone: now.timerTone, volume: now.timerVolume / 100 };
  const answers = answersFor(language), line = alert.what ? answers.line("timer.done:what", { what: alert.what })! : answers.line(alert.length == null ? "alarm.done" : "timer.done")!;
  begin(false);
  const mine = turn;
  let called = false;
  try {
    await still(order({ do: "ring" }));
    await pause(700);
    await say(line, "done", !!alert.what);
    const until = Date.now() + RINGS;
    while (Date.now() < until) {
      await still(order({ do: "listen", ring: tone }));
      const signal = await next(60_000, "heard", "silence", "deaf", "gone");
      if (signal?.event === "heard") {
        const said = String(signal.said ?? "");
        if (stops(said, language) || stops(String(signal.again ?? ""), language) || signal.intent === "hush" || signal.intent === "timer.cancel") break;
        // «Ehi Aster» alone stops it too, and Aster listens.
        called = calls(said);
        if (called) break;
      } else if (signal?.event !== "silence") {
        // No microphone: it rings all the same, and Home stops it.
        send({ do: "ringtone", ring: tone });
        await pause(4600);
      }
    }
  } catch (error) { if (!(error instanceof Gone)) api.log("warn", `assistant: ring: ${String(error)}`); }
  if (mine !== turn) return;
  end();
  if (called) void converse();
}

/** The first setup's trial takes what is heard for itself. */
let takeover: ((signal: Signal) => void) | null = null;
export function takeSignals(listener: ((signal: Signal) => void) | null) {
  if (listener && active) dismiss();
  takeover = listener;
  if (!listener) nextReminder();
}

/** The greeting when Aster opens: only in its own window, silent, gone by itself. */
export function greet() {
  if (active || useAssistant.getState().scene) return;
  const hour = new Date().getHours();
  show("hello", { text: `${t(hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 18 ? "Good afternoon" : "Good evening")}!` });
}
/** The stage has finished with a scene: the logo is as it was. */
export function stageGone() { if (!active) useAssistant.setState({ scene: null }); }

let told = "", tongue = "";
function tellSettings() {
  const now = assistantSettings(), ready = packReady(now.language);
  const text = JSON.stringify([now, ready]);
  if (text === told || !useAssistantFiles.getState().read) return;
  told = text;
  const { enabled, wake, language, theme, input, output, pause: stops, sense } = now;
  // In another language nobody is listening to this conversation any more.
  if ((!enabled || tongue && tongue !== language) && active) dismiss();
  tongue = language;
  forgetSent();
  void order({ do: "settings", enabled: enabled && ready, wake: wake && enabled && ready, pause: stops, language, theme, input: input || null, output: output || null, sense: sense / 100,
    voice: now.voice / 100, sounds: now.sounds / 100 }).catch(() => { told = ""; });
}

/** A download that was going on when Aster closed goes on by itself, once. */
let resumed = false;
function resume() {
  if (resumed || !useAssistantFiles.getState().read || !useStore.getState().settings) return;
  resumed = true;
  resumeAlerts();
  const { enabled, level } = assistantSettings(), packs = missingPacks(enabled, level);
  if (enabled && packs.length && !useAssistantFiles.getState().running) void downloadAll(packs).catch(() => {});
}

let started = false;
/** From now on Aster answers when it is called. Nothing runs until then, unless «Hey Aster» is on. */
export function start() {
  if (started) return;
  started = true;
  followFiles();
  onSignal(hear);
  // It never rings over a dictation: right after it.
  useAssistant.subscribe((now, before) => { if (before.dictating && !now.dictating) window.setTimeout(nextReminder, 600); });
  useAssistantFiles.subscribe(() => { tellSettings(); resume(); });
  useStore.subscribe((state, before) => {
    if (state.settings !== before.settings) { tellSettings(); resume(); }
    // The voice model leaves the graphics card to the game.
    if (state.running !== before.running && playing() && Date.now() - used < 75_000) send({ do: "warm", off: true });
  });
  tellSettings();
  // Loaded again in the middle of a conversation: nobody is here to end that one.
  clear();
  send({ do: "rest" });
}
