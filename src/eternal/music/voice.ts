// X on Music › Search asks by voice (Core 1.4.0). Core's one listener is built elsewhere (the global search
// with voice); this is the meeting point. A listener answers a "core:voice-request" event by calling
// preventDefault() and, later, `detail.answer(text)` with what was said. Until one is there, Core says so.
import { t } from "../../i18n";
import { toast } from "../../store";

export type VoiceRequest = { scope: "music"; answer: (text: string) => void };

export function askVoice(scope: VoiceRequest["scope"], answer: (text: string) => void) {
  const event = new CustomEvent<VoiceRequest>("core:voice-request", { detail: { scope, answer }, cancelable: true });
  if (window.dispatchEvent(event)) toast(t("Voice is still learning to listen. Y opens the keyboard meanwhile."), "info");
}
