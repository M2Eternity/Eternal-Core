// Core 4.1.0 (drawing 113): whether his remote was the last thing in his hand. The words on screen then say OK and Back, in place of a
// controller's buttons. On its own, so that Glyph.tsx (in every window) brings nothing else with it.
import { create } from "zustand";

export const useInHand = create<{ remote: boolean }>(() => ({ remote: false }));
/** A controller was used again. */
export function remotePutDown() { if (useInHand.getState().remote) useInHand.setState({ remote: false }); }
export function remoteTaken() { if (!useInHand.getState().remote) useInHand.setState({ remote: true }); }
/** "OK" and "Back" while the remote is in his hand, else nothing. */
export const useRemoteWord = (button: string): "OK" | "Back" | null => {
  const remote = useInHand((state) => state.remote);
  return !remote ? null : button === "a" ? "OK" : button === "b" ? "Back" : null;
};
