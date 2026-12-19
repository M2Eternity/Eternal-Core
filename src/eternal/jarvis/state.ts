// What Jarvis is saying right now, shared by the Jarvis tab and the Control Center's Jarvis widget (the
// Control Center renders from the same page, so one store serves both), plus a Surprise me asked for from
// the widget, which the Jarvis tab picks up when it opens, and his mark's expression (1.3.0).
import { create } from "zustand";

/** Jarvis's mark: resting, listening while you choose, speaking while his words come in. */
export type JarvisExpression = "rest" | "listening" | "speaking";

type JarvisState = {
  /** The line in Jarvis's bubble, or the last one he said. */
  line: string | null;
  /** When the widget asked for Surprise me (ms), until the Jarvis tab starts it. */
  surpriseAsked: number | null;
  expression: JarvisExpression;
};

export const useJarvisState = create<JarvisState>(() => ({ line: null, surpriseAsked: null, expression: "rest" }));

export function publishJarvisLine(line: string | null) {
  if (line && useJarvisState.getState().line !== line) useJarvisState.setState({ line });
}

export function setJarvisExpression(expression: JarvisExpression) {
  if (useJarvisState.getState().expression !== expression) useJarvisState.setState({ expression });
}
