// What Jarvis is saying right now, shared by the Jarvis tab and the Control Center's Jarvis widget (the
// Control Center renders from the same page, so one store serves both), plus a Surprise me asked for from
// the widget, which the Jarvis tab picks up when it opens, and his mark's expression (1.3.0).
import { create } from "zustand";

/** Jarvis's mark: resting, listening while you choose, speaking while his words come in, thinking while he picks
 *  (1.4.0), and two one-off moments over any of them: pleased when you take his pick, a wink when Surprise me
 *  lands (T13Jarvis). */
export type JarvisExpression = "rest" | "listening" | "speaking" | "thinking";
export type JarvisMoment = "pleased" | "wink";

type JarvisState = {
  /** The line in Jarvis's bubble, or the last one he said. */
  line: string | null;
  /** When the widget asked for Surprise me (ms), until the Jarvis tab starts it. */
  surpriseAsked: number | null;
  expression: JarvisExpression;
  /** A one-off look played over the expression, then gone. */
  moment: JarvisMoment | null;
};

export const useJarvisState = create<JarvisState>(() => ({ line: null, surpriseAsked: null, expression: "rest", moment: null }));

export function publishJarvisLine(line: string | null) {
  if (line && useJarvisState.getState().line !== line) useJarvisState.setState({ line });
}

export function setJarvisExpression(expression: JarvisExpression) {
  if (useJarvisState.getState().expression !== expression) useJarvisState.setState({ expression });
}

/** How long each moment plays (expression.css). */
const MOMENT_MS: Record<JarvisMoment, number> = { pleased: 950, wink: 1250 };
let momentTimer = 0;

/** Plays one of Jarvis's moments on every mark of his on screen. */
export function playJarvisMoment(moment: JarvisMoment) {
  window.clearTimeout(momentTimer);
  useJarvisState.setState({ moment: null });
  // A frame apart, so the same moment twice in a row starts again.
  requestAnimationFrame(() => {
    useJarvisState.setState({ moment });
    momentTimer = window.setTimeout(() => useJarvisState.setState({ moment: null }), MOMENT_MS[moment]);
  });
}
