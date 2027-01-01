// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** What the assistant's parts share: its settings, what is downloaded, the orders to its process and what comes back. */
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { isTauri } from "../api";
import { patchAster } from "../aster";
import { invoke } from "../asterApi";
import { ASTER_ASSISTANT } from "../eternal/asterGuards"; // Core 4.1.0
import { language as interfaceLanguage } from "../i18n";
import { useStore } from "../store";
import type { Scene } from "./stage";

export type AssistantLanguage = "it" | "en" | "fr" | "de" | "es" | "pt";
export type AssistantSettings = {
  enabled?: boolean;
  /** "ai": what Aster has no answer for is looked up on Wikipedia and answered by a model on this PC. */
  level?: "basic" | "ai";
  language?: AssistantLanguage;
  /** «Hey Aster»; on unless turned off. */
  wake?: boolean;
  /** How easily «Hey Aster» is heard, from 0 to 100. */
  sense?: number;
  /** A game stays still while Aster is over it; on unless turned off. */
  pause?: boolean;
  /** From 0 to 100. */
  voice?: number;
  sounds?: number;
  theme?: SoundTheme;
  /** What an alarm and a timer ring with, and how loud; until they are chosen, with the theme of the other sounds. */
  alarmTone?: Ringtone;
  alarmVolume?: number;
  timerTone?: Ringtone;
  timerVolume?: number;
  /** The mascot's greeting when Aster opens; on unless turned off. */
  hello?: boolean;
  /** A Windows audio device; empty for the system's own, "dualsense" for the controller's microphone. */
  input?: string;
  output?: string;
};
export type SoundTheme = "velvet" | "glass" | "drop";
export type Ringtone = SoundTheme | "box" | "dawn" | "marimba" | "bells" | "pulse";
/** With the sounds very low an alarm is still heard, unless its own volume says so. */
const HEARD = 40;
declare module "../types" { interface AsterSettings { assistant?: AssistantSettings } }

/** The languages it speaks, each with its own name. */
export const ASSISTANT_LANGUAGES: readonly [AssistantLanguage, string][] = [["it", "Italiano"], ["en", "English"], ["fr", "Français"], ["de", "Deutsch"], ["es", "Español"], ["pt", "Português"]];
/** The most memory seen while it listens and speaks: the Italian voice is a bigger model than the others. */
export const assistantMemory = (language: AssistantLanguage) => language === "it" ? 2.1 * 1024 ** 3 : 1.5 * 1024 ** 3;
/** What listening for «Hey Aster» costs, measured: memory, and percent of one core. */
export const LISTENING = { memory: 120 * 1024 ** 2, core: 3 };
/** The interface's own when it speaks it («pt-BR» and «es-419» too), English for everybody else. */
const usual = () => ASSISTANT_LANGUAGES.find(([id]) => id === interfaceLanguage().split("-")[0])?.[0] ?? "en";

export function assistantSettings(prefs = useStore.getState().settings?.aster?.assistant) {
  const theme = prefs?.theme ?? "velvet", sounds = prefs?.sounds ?? 70, rings = Math.max(HEARD, sounds);
  return {
    enabled: prefs?.enabled === true, level: prefs?.level ?? "basic", language: ASSISTANT_LANGUAGES.find(([id]) => id === prefs?.language)?.[0] ?? usual(), wake: prefs?.wake !== false, sense: prefs?.sense ?? 50, pause: prefs?.pause !== false,
    voice: prefs?.voice ?? 85, sounds, theme, hello: prefs?.hello !== false, input: prefs?.input ?? "", output: prefs?.output ?? "",
    alarmTone: prefs?.alarmTone ?? theme, alarmVolume: prefs?.alarmVolume ?? rings, timerTone: prefs?.timerTone ?? theme, timerVolume: prefs?.timerVolume ?? rings,
  } as const;
}
export const useAssistantSettings = () => assistantSettings(useStore((state) => state.settings?.aster?.assistant));
export const changeAssistant = (change: AssistantSettings) =>
  patchAster({ assistant: { ...useStore.getState().settings?.aster?.assistant, ...change } });

export type Pack = { id: string; ready: boolean; bytes: number; left: number };
export type AssistantFiles = { packs: Pack[]; download: { pack: string; received: number; total: number; error: string | null } | null; running: boolean;
  /** 0: the keyboard's shortcut can't be used here; 1: Ctrl + Alt + A; 2: with Shift. */ keys: number };
export const useAssistantFiles = create<AssistantFiles & { read: boolean }>(() => ({ packs: [], download: null, running: false, keys: 1, read: false }));
export const packReady = (id: string, files: AssistantFiles = useAssistantFiles.getState()) => files.packs.some((pack) => pack.id === id && pack.ready);

export const readFiles = () => isTauri
  ? invoke<AssistantFiles>("assistant_files").then((files) => useAssistantFiles.setState({ ...files, read: true }), () => {}) : Promise.resolve();
let following = false;
/** Reads what is on this PC and follows the downloads. */
export function followFiles() {
  if (following || !isTauri) return;
  following = true;
  void listen<AssistantFiles["download"]>("aster-assistant-files", ({ payload }) => useAssistantFiles.setState({ download: payload, running: true })).catch(() => {});
  void readFiles();
}
export const download = (pack: string) => invoke<boolean>("assistant_download", { pack }).finally(readFiles);
/** What still has to be downloaded for the assistant to work like this. */
export const missingPacks = (enabled: boolean, level: "basic" | "ai", language = assistantSettings().language) =>
  [...enabled ? [language] : [], ...level === "ai" ? ["ai"] : []].filter((pack) => !packReady(pack));
/** One after the other: true when they are all here, false when it was stopped. */
export async function downloadAll(packs: string[]) {
  for (const pack of packs) if (!await download(pack)) return false;
  return true;
}
export const stopDownload = () => invoke("assistant_download_stop");
export const removePack = (pack: string) => invoke("assistant_remove", { pack }).finally(readFiles);

/** What the listener and the voice tell. */
export type Signal = { event: string; [detail: string]: unknown };
const listeners = new Set<(signal: Signal) => void>();
let heard = false;
export function onSignal(listener: (signal: Signal) => void) {
  listeners.add(listener);
  if (!heard && isTauri) {
    heard = true;
    void listen<Signal>("aster-assistant", ({ payload }) => { for (const one of [...listeners]) one(payload); }, { target: "main" }).catch(() => { heard = false; });
  }
  return () => { listeners.delete(listener); };
}
let line: Promise<unknown> = Promise.resolve();
/** One after the other, in the order they were given: a «rest» that comes late would close the next conversation. */
export const order = (what: { do: string; [detail: string]: unknown }) => {
  if (!ASTER_ASSISTANT) return Promise.reject(new Error("off in Core")); // Core 4.1.0
  const sent = line.then(() => invoke<void>("assistant_order", { order: what }));
  line = sent.catch(() => {});
  return sent;
};

/** Somebody is using the microphone through Aster: one at a time. */
export const useAssistant = create<{ scene: Scene | null; talking: boolean; dictating: boolean }>(() => ({ scene: null, talking: false, dictating: false }));
