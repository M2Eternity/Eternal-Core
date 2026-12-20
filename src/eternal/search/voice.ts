// Hold Y to talk (Core 1.4.0, T14Search): Windows' own speech recognition listens (src-tauri/src/eternal/voice.rs);
// words show as they're heard, and letting go searches for them.
import { create } from "zustand";
import { isTauri } from "../../api";
import { core } from "../coreApi";

type Voice = { listening: boolean; words: string; final: string; error: string | null };
export const useVoice = create<Voice>(() => ({ listening: false, words: "", final: "", error: null }));

let unlisten: (() => void) | undefined;
let onDone: ((text: string) => void) | undefined;

export async function startListening(done: (text: string) => void) {
  if (!isTauri || useVoice.getState().listening) return;
  onDone = done;
  useVoice.setState({ listening: true, words: "", final: "", error: null });
  if (!unlisten) {
    const { listen } = await import("@tauri-apps/api/event");
    unlisten = await listen<{ kind: "words" | "phrase" | "done"; text: string }>("core-voice", ({ payload }) => {
      if (payload.kind === "words") useVoice.setState((state) => ({ words: [state.final, payload.text].filter(Boolean).join(" ") }));
      else if (payload.kind === "phrase") useVoice.setState((state) => { const final = [state.final, payload.text].filter(Boolean).join(" "); return { final, words: final }; });
      else {
        const { final, words } = useVoice.getState();
        useVoice.setState({ listening: false });
        const text = (final || words).trim();
        const finish = onDone;
        onDone = undefined;
        if (text) finish?.(text);
      }
    }, { target: "main" });
  }
  try { await core("voice_start"); }
  catch (error) {
    onDone = undefined;
    useVoice.setState({ listening: false, error: String(error) });
    window.setTimeout(() => useVoice.setState((state) => state.error === String(error) ? { error: null } : {}), 6000);
  }
}

export function stopListening() {
  if (!useVoice.getState().listening) return;
  void core("voice_stop").catch(() => {});
}

export function cancelListening() {
  onDone = undefined;
  stopListening();
  useVoice.setState({ listening: false, words: "", final: "" });
}
