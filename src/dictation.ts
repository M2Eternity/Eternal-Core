// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** Dictation with the voice assistant's own ears: what is said becomes text, on this PC, and is kept nowhere. */
import { useCallback, useEffect, useRef, useState } from "react";
import { assistantSettings, followFiles, onSignal, order, packReady, useAssistant, useAssistantFiles } from "./assistant/session";

/** Aster's keyboard over another program has a window of its own. */
const OUTSIDE = typeof location !== "undefined" && location.search.includes("external-keyboard");

/** One press opens the microphone (`start`); a second one (`finish`) or the end of the sentence closes it; `cancel` forgets
 *  it. `onWords` gets the words while they are said, then the sentence as it ended. */
export function useDictation(onWords: (text: string, done: boolean) => void, search = false) {
  const available = useAssistantFiles((files) => packReady(assistantSettings().language, files));
  const [listening, setListening] = useState(false);
  const latest = useRef(onWords);
  latest.current = onWords;
  const mine = useRef(false);
  /** The rests asked for here, whose answer is not somebody else's. */
  const rests = useRef(0);
  const leave = useCallback(() => {
    if (!mine.current) return;
    mine.current = false;
    setListening(false);
    useAssistant.setState({ dictating: false });
    rests.current++;
    void order({ do: "rest" }).catch(() => {});
  }, []);
  /** «rest» also forgets what was being said. */
  const cancel = leave;
  useEffect(() => {
    followFiles();
    const off = onSignal((signal) => {
      if (signal.event === "gone") rests.current = 0;
      if (signal.event === "resting" && rests.current > 0) { rests.current--; return; }
      if (!mine.current) return;
      if (OUTSIDE && (signal.event === "pressed" || signal.event === "called")) {
        // The assistant, in the main window, takes the microphone.
        mine.current = false;
        setListening(false);
      } else if (signal.event === "words") latest.current(String(signal.text ?? ""), false);
      else if (signal.event === "dictated") { leave(); latest.current(String(signal.text ?? ""), true); }
      else if (signal.event === "silence" || signal.event === "resting" || signal.event === "deaf" || signal.event === "gone") { leave(); latest.current("", true); }
    });
    return () => { off(); leave(); };
  }, [leave]);
  const start = useCallback(() => {
    // The assistant has the microphone: one at a time.
    if (mine.current || useAssistant.getState().talking) return;
    mine.current = true;
    setListening(true);
    useAssistant.setState({ dictating: true });
    order({ do: "dictate", search }).catch(() => { leave(); latest.current("", true); });
  }, [leave, search]);
  const finish = useCallback(() => {
    if (!mine.current) return;
    setListening(false);
    void order({ do: "stop" }).catch(leave);
  }, [leave]);
  return { available, listening, start, finish, cancel };
}
