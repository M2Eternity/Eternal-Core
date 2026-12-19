// What Jarvis is saying right now, shared by the Jarvis tab and the Control Center's Jarvis widget (the
// Control Center renders from the same page, so one store serves both), plus a Surprise me asked for from
// the widget, which the Jarvis tab picks up when it opens.
import { create } from "zustand";

type JarvisState = {
  /** The line in Jarvis's bubble, or the last one he said. */
  line: string | null;
  /** When the widget asked for Surprise me (ms), until the Jarvis tab starts it. */
  surpriseAsked: number | null;
};

export const useJarvisState = create<JarvisState>(() => ({ line: null, surpriseAsked: null }));

export function publishJarvisLine(line: string | null) {
  if (line && useJarvisState.getState().line !== line) useJarvisState.setState({ line });
}
