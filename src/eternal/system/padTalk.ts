// Core 4.1.0 (drawing 118, M41DualSense): the DualSense's microphone and speaker without a cable (src-tauri/src/eternal/pad_talk.rs).
// Two switches on the Microphones page, both off at first and shown only when the SDL that is loaded is Core's own build. The
// speaker carries Jarvis's answers and the notices' sounds, near him, in place of the TV; if the pad can't take one (off, a game
// has it), the page plays it as always.
import { create } from "zustand";
import { isTauri } from "../../api";
import { setCoreNoticeSpeaker } from "../../notifications";
import { core } from "../coreApi";
import { eternalSettings } from "../settings";
import { padPcm } from "./micsRules";

export type PadTalk = { ready: boolean; wireless: boolean; taken: "game" | "steam" | null };
export const usePadTalk = create<{ pad: PadTalk | null; saying: boolean }>(() => ({ pad: null, saying: false }));

export async function refreshPadTalk() {
  if (!isTauri) return;
  const pad = await core<PadTalk>("core_pad_talk").catch(() => null);
  if (pad) usePadTalk.setState({ pad });
}

/** A sound made 48 kHz mono, at this volume. */
async function rendered(buffer: AudioBuffer, volume: number): Promise<Float32Array> {
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(buffer.duration * 48_000)), 48_000);
  const source = offline.createBufferSource(), gain = offline.createGain();
  source.buffer = buffer; gain.gain.value = volume;
  source.connect(gain).connect(offline.destination);
  source.start();
  return (await offline.startRendering()).getChannelData(0);
}

export const padSpeaks = () => isTauri && eternalSettings().padSpeaker === true;

/** Plays it on the pad. True once it was heard (or stopped by something newer); false when the pad didn't take it. */
async function onPad(buffer: AudioBuffer, volume: number): Promise<boolean> {
  const pcm = padPcm(await rendered(buffer, volume));
  usePadTalk.setState({ saying: true });
  try { await core<boolean>("core_pad_say", { pcm }); return true; }
  catch { return false; }
  finally { usePadTalk.setState({ saying: false }); }
}

/** One of Jarvis's answers, as the audio home sent it (base64). */
export async function sayOnPad(audio: string): Promise<boolean> {
  if (!padSpeaks()) return false;
  try {
    const bytes = Uint8Array.from(atob(audio), (one) => one.charCodeAt(0));
    return await onPad(await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(bytes.buffer), 1);
  } catch { return false; }
}
/** A notice's sound. Not while Jarvis answers there: his words go first. */
async function noticeOnPad(buffer: AudioBuffer, volume: number): Promise<boolean> {
  return padSpeaks() && !usePadTalk.getState().saying ? onPad(buffer, volume).catch(() => false) : false;
}
/** Once, from MicLayer: the notices' sounds ask the pad first. */
export function watchPadSpeaker() { if (isTauri) setCoreNoticeSpeaker(noticeOnPad); }
export const hushPad = () => { if (usePadTalk.getState().saying) void core("core_pad_hush").catch(() => undefined); };

export type TryEnd = { clear: boolean; played: boolean } | { trouble: string };
/** Three seconds of him, then back from the controller. `playing` is told when the second half begins. */
export async function tryPad(playing: (clear: boolean) => void): Promise<TryEnd> {
  const { listen } = await import("@tauri-apps/api/event");
  const off = await listen<boolean>("core-pad-try", ({ payload }) => playing(payload));
  try { return await core<{ clear: boolean; played: boolean }>("core_pad_try"); }
  catch (error) { return { trouble: String(error).replace(/^Error:\s*/, "") }; }
  finally { off(); }
}

/** What went wrong with a try, in plain words. */
export function tryTrouble(why: string): string {
  return why === "game" ? "A game has the controller. Try once it's closed." : why === "steam" ? "Steam has the controller right now." : why === "muted" ? "Your mic is muted."
    : why === "none" ? "The DualSense isn't on Bluetooth." : why === "silent" ? "Nothing came from its microphone." : "It didn't work this time.";
}
