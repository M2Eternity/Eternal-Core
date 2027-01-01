// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** The voice assistant's page in Settings: its rows, the examples beside them and the question before a download. */
import { useEffect, useState, type ReactNode } from "react";
import { create } from "zustand";
import { api, isTauri } from "../api";
import { invoke } from "../asterApi";
import { ActionConfirmation } from "../components/ActionConfirmation";
import { Glyph, GlyphText } from "../components/Glyph";
import type { PreferenceOption } from "../components/PreferenceDropdown";
import { errorText, t } from "../i18n";
import { Layer } from "../input";
import { toast } from "../store";
import { byteSize } from "../util";
import { EXAMPLES, WAKE_PHRASE } from "./examples";
import { ASSISTANT_LANGUAGES, LISTENING, assistantMemory, changeAssistant, downloadAll, followFiles, missingPacks, order, stopDownload, useAssistantFiles, useAssistantSettings, type AssistantLanguage, type Ringtone, type SoundTheme } from "./session";
import "./assistant.css";

type Audio = { inputs: { id: string; name: string }[]; outputs: { id: string; name: string }[]; pad: boolean };
/** The PC's devices, and the DualSense's own microphone when it is connected over Bluetooth: Windows does not list it. */
export function useAssistantDevices(active: boolean): Audio {
  const [audio, setAudio] = useState<Audio>({ inputs: [], outputs: [], pad: false });
  useEffect(() => {
    if (!active || !isTauri) return;
    let live = true;
    const read = () => void Promise.all([api.audioEndpoints(), invoke<{ wireless: boolean }>("pad_audio_state").catch(() => ({ wireless: false }))])
      .then(([{ inputs, outputs }, pad]) => { if (live) setAudio({ inputs, outputs, pad: pad.wireless }); }, () => {});
    read();
    const timer = window.setInterval(read, 5000);
    return () => { live = false; window.clearInterval(timer); };
  }, [active]);
  return audio;
}
/** The system's own first; a chosen device that is not connected now keeps its place. */
export function deviceChoices(kind: "input" | "output", audio: Audio, chosen: string): [string, string][] {
  const rows: [string, string][] = [["", t("System device")]];
  if (kind === "input" && (audio.pad || chosen === "dualsense")) rows.push(["dualsense", t("DualSense microphone")]);
  rows.push(...audio[kind === "input" ? "inputs" : "outputs"].map(({ id, name }): [string, string] => [id, name]));
  if (!rows.some(([id]) => id === chosen)) rows.push([chosen, t("Not connected")]);
  return rows;
}

const useAsk = create<{ packs: string[]; then: (() => void) | null; language?: boolean }>(() => ({ packs: [], then: null }));
/** Turns something on at once when its files are here, after a yes to the download when they are not. */
function withPacks(packs: string[], then: () => void, language = false) {
  if (packs.length) useAsk.setState({ packs, then, language }); else then();
}

/** Asked before a download: never more than what is missing. */
export function AssistantQuestion() {
  const { packs, then, language } = useAsk(), here = useAssistantFiles((files) => files.packs);
  if (!packs.length) return null;
  const close = () => useAsk.setState({ packs: [], then: null });
  const size = t("The download is about {size}.", { size: byteSize(here.reduce((sum, pack) => sum + (packs.includes(pack.id) ? pack.left : 0), 0)) });
  return <ActionConfirmation title={t(language ? "Download the voice model?" : packs.includes("ai") ? "Download the voice assistant with AI?" : "Download the voice assistant?")}
    description={language ? `${t("You don’t have the voice model for this language yet.")} ${size}` : size}
    confirmLabel={t("Yes")} cancelLabel={t("No")} showCancel initialAction="confirm" priority={Layer.modal + 1}
    close={close} confirm={() => {
      close();
      // The first time it is on at once, with its download beside it. A new language or the AI only when they are here: until then it works as before.
      const later = language || packs.includes("ai") && !packs.some((pack) => pack !== "ai");
      if (!later) then?.();
      void downloadAll(packs).then((all) => { if (all && later) then?.(); }).catch((error) => toast(errorText(error), "warn"));
    }} />;
}

export const isExample = (id: string) => id.startsWith("ask-");
/** The examples of the subject in focus, each in the person's own bubble. */
export function AssistantExamples({ id }: { id: string }) {
  const { language } = useAssistantSettings();
  return <ul className="assistant-examples" key={id}>{EXAMPLES[language][id]?.map((text, i) => <li key={text} style={{ animationDelay: `${i * 60}ms` }}>{text}</li>)}</ul>;
}

export const PadCall = () => <span className="assistant-keys"><Glyph b="home" device="pad" size={1.15} /><span>+</span><Glyph b="a" device="pad" size={1.15} /></span>;
/** Ctrl + Alt + A, or with Shift where the first one writes a letter. */
export const KeysCall = ({ keys }: { keys: number }) => <span className="assistant-keys"><GlyphText text="{button}" button={keys === 2 ? ["Ctrl", "Alt", "Shift", "A"] : ["Ctrl", "Alt", "A"]} /></span>;

export type AssistantRow = { kind: "group"; label: string }
  | { kind: "toggle"; id: string; label: string; detail?: string; description?: string; value: boolean; set: (value: boolean) => void }
  | { kind: "slider"; id: string; label: string; value: number; set: (value: number) => void }
  | { kind: "button"; id: string; label: string; description?: string; value?: ReactNode; choices?: { selected: string; options: PreferenceOption[]; choose: (value: string) => void; preview?: (value: string) => void; previewEnd?: () => void }; run: () => void };

const SUBJECTS = [["ask-games", "Games"], ["ask-music", "Music"], ["ask-friends", "Friends"], ["ask-audio", "Audio"], ["ask-search", "Searches and pages"],
  ["ask-alarm", "Timers and alarms"], ["ask-time", "Weather and time"], ["ask-pc", "PC and controller"], ["ask-chat", "Small talk"]] as const;
const THEMES: [SoundTheme, string][] = [["glass", "Glass"], ["drop", "Drop"], ["velvet", "Velvet"]];
const RINGTONES: [Ringtone, string][] = [...THEMES, ["marimba", "Marimba"], ["box", "Music box"], ["bells", "Bells"], ["dawn", "Sunrise"], ["pulse", "Pulse"]];

let sample = 0;
/** Two sounds of a theme, heard while moving over its name. */
function hearTheme(theme: string) {
  window.clearTimeout(sample);
  const cue = (name: string) => void order({ do: "cue", name, theme }).catch(() => {});
  cue("wake");
  sample = window.setTimeout(() => cue("done"), 650);
}

/** A ringtone goes on while its name is in focus, as loud as it will ring, and ends with the list. */
const hearRingtone = (tone: string | null, volume = 0) => void order({ do: "ringtone", ring: tone ? { tone, volume: volume / 100 } : null }).catch(() => {});

export function useAssistantRows(active: boolean): AssistantRow[] {
  const now = useAssistantSettings(), files = useAssistantFiles(), audio = useAssistantDevices(active);
  useEffect(followFiles, []);
  const choice = (id: string, label: string, selected: string, options: [string, string][], choose: (value: string) => void, description?: string): AssistantRow =>
    ({ kind: "button", id, label, description, run: () => {}, choices: { selected, options: options.map(([key, name]) => ({ id: key || "system", label: name })), choose: (value) => choose(value === "system" ? "" : value) } });
  const hearing = (row: AssistantRow): AssistantRow => row.kind === "button" && row.choices ? { ...row, choices: { ...row.choices, preview: hearTheme } } : row;
  const ringtone = (id: string, label: string, selected: Ringtone, volume: number, choose: (tone: Ringtone) => void, description: string): AssistantRow => {
    const row = choice(id, label, selected, RINGTONES.map(([tone, name]) => [tone, t(name)]), (tone) => choose(tone as Ringtone), description);
    return row.kind === "button" && row.choices ? { ...row, choices: { ...row.choices, preview: (tone) => hearRingtone(tone, volume), previewEnd: () => hearRingtone(null) } } : row;
  };
  const loading = files.running && files.download && files.download.total ? files.download : null;
  const phrase = WAKE_PHRASE[now.language];
  return [
    { kind: "toggle", id: "assistant-on", label: t("Voice assistant"), value: now.enabled,
      detail: loading ? t("Download: {n}%", { n: Math.floor(loading.received / loading.total * 100) }) : undefined,
      description: t("Talk to Aster to open games, play music, call friends and much more."),
      set: (enabled) => {
        if (enabled) return withPacks(missingPacks(true, now.level), () => void changeAssistant({ enabled, language: now.language }));
        if (files.running) void stopDownload();
        void changeAssistant({ enabled });
      } },
    choice("assistant-language", t("Assistant language"), now.language, ASSISTANT_LANGUAGES.map(([id, name]) => [id, name]),
      (id) => withPacks(missingPacks(now.enabled, "basic", id as AssistantLanguage), () => void changeAssistant({ language: id as AssistantLanguage }), true)),
    choice("assistant-level", t("Assistant level"), now.level, [["basic", t("Voice assistant")], ["ai", t("Voice assistant with AI")]],
      (level) => level === "ai" ? withPacks(missingPacks(now.enabled, "ai"), () => void changeAssistant({ level: "ai" })) : void changeAssistant({ level: "basic" }),
      t(now.level === "ai"
        ? "Commands will still go through Aster. When Aster doesn’t understand what you’re asking, it will pass the question to an AI that runs on your PC and looks for the answer on Wikipedia. The AI will take about 2 GB of RAM for that answer only, then free it. It will need a few seconds and may sometimes be wrong."
        : "Aster recognizes commands and answers the questions it knows, without using AI. It takes about {size} of RAM only during the search and the answer, then frees it.", { size: byteSize(assistantMemory(now.language)) })),
    { kind: "group", label: t("Activation") },
    { kind: "toggle", id: "assistant-wake", label: t("Say “{phrase}”", { phrase }), value: now.wake, set: (wake) => void changeAssistant({ wake }),
      description: t("Aster will activate when you say “{phrase}”. While it listens, it will use about {size} of RAM and {percent}% of a single processor core.", { phrase, size: byteSize(LISTENING.memory), percent: LISTENING.core }) },
    ...(now.wake ? [{ kind: "slider", id: "assistant-sense", label: t("Sensitivity"), value: now.sense, set: (sense: number) => void changeAssistant({ sense }) } as const] : []),
    { kind: "button", id: "assistant-pad", label: t("With the controller"), value: <PadCall />, run: () => {} },
    ...(files.keys ? [{ kind: "button", id: "assistant-keys", label: t("With the keyboard"), value: <KeysCall keys={files.keys} />, run: () => {} } as const] : []),
    { kind: "toggle", id: "assistant-pause", label: t("Pause the game"), value: now.pause, set: (pause) => void changeAssistant({ pause }),
      description: t("While you talk to Aster the game will stay paused, then it will resume where it was. Online games and games with an anti-cheat will keep running.") },
    { kind: "group", label: t("Voice and sounds") },
    { kind: "slider", id: "assistant-voice-volume", label: t("Voice volume"), value: now.voice, set: (voice) => void changeAssistant({ voice }) },
    hearing(choice("assistant-theme", t("Sound theme"), now.theme, THEMES.map(([id, name]) => [id, t(name)]), (theme) => void changeAssistant({ theme: theme as SoundTheme }),
      t("The sounds you hear when Aster is called, has understood, has finished or can’t do something."))),
    { kind: "slider", id: "assistant-sounds-volume", label: t("Sound volume"), value: now.sounds, set: (sounds) => void changeAssistant({ sounds }) },
    { kind: "toggle", id: "assistant-hello", label: t("Aster’s welcome"), value: now.hello, set: (hello) => void changeAssistant({ hello }),
      description: t("When you open Aster, the mascot greets you with a bubble that fits the time of day. The bubble goes away by itself after a few seconds.") },
    { kind: "group", label: t("Timers and alarms") },
    ringtone("assistant-alarm-tone", t("Alarm ringtone"), now.alarmTone, now.alarmVolume, (alarmTone) => void changeAssistant({ alarmTone }), t("The sound you hear when an alarm goes off.")),
    { kind: "slider", id: "assistant-alarm-volume", label: t("Alarm volume"), value: now.alarmVolume, set: (alarmVolume) => void changeAssistant({ alarmVolume }) },
    ringtone("assistant-timer-tone", t("Timer ringtone"), now.timerTone, now.timerVolume, (timerTone) => void changeAssistant({ timerTone }), t("The sound you hear when a timer ends.")),
    { kind: "slider", id: "assistant-timer-volume", label: t("Timer volume"), value: now.timerVolume, set: (timerVolume) => void changeAssistant({ timerVolume }) },
    { kind: "group", label: t("Audio devices") },
    choice("assistant-input", t("Input device"), now.input || "system", deviceChoices("input", audio, now.input), (input) => void changeAssistant({ input })),
    choice("assistant-output", t("Sound output device"), now.output || "system", deviceChoices("output", audio, now.output), (output) => void changeAssistant({ output })),
    { kind: "group", label: t("What you can ask") },
    ...SUBJECTS.map(([id, label]): AssistantRow => ({ kind: "button", id, label: t(label), description: t("For example:"), run: () => {} })),
  ];
}
