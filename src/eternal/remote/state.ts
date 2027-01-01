// Core 4.1.0 (drawing 113): the remote's state on the page's side: paired or not, the last button pressed, which screen it works
// on, and whether it was the last thing in his hand (the words on screen then say OK and Back).
import { create } from "zustand";
import { isTauri } from "../../api";
import { core } from "../coreApi";
import type { RemoteEvent } from "./remoteRules";

export type RemoteState = { phase: "off" | "waiting" | "ready"; list: string | null; address: string | null; trouble: "network" | "port" | null; stranger: boolean; blocked: boolean };

export const useRemote = create<{ state: RemoteState | null; last: (RemoteEvent & { at: number }) | null; screen: "tv" | "monitor"; open: boolean; inHand: boolean }>(() =>
  ({ state: null, last: null, screen: "tv", open: false, inHand: false }));

export async function refreshRemote() {
  if (!isTauri) return;
  const state = await core<RemoteState>("remote_state").catch(() => null);
  if (state) useRemote.setState({ state });
}

export async function pairRemote() {
  const state = await core<RemoteState>("remote_pair").catch(() => null);
  if (state) useRemote.setState({ state });
  return state;
}
export const stopPairing = () => core("remote_pair_stop").catch(() => undefined).then(refreshRemote);
export const forgetRemote = () => core("remote_forget").catch(() => undefined).then(refreshRemote);

export function openRemotePage() { useRemote.setState({ open: true }); void refreshRemote(); }
export function closeRemotePage() { useRemote.setState({ open: false }); }

/** input.ts: a controller, the keyboard or the mouse was used: the words go back to its own buttons. */
export function remotePutDown() { if (useRemote.getState().inHand) useRemote.setState({ inHand: false }); }
/** Glyph.tsx: "OK" and "Back" while the remote is in his hand, else nothing. */
export const useRemoteWord = (button: string): "OK" | "Back" | null => {
  const inHand = useRemote((state) => state.inHand);
  return !inHand ? null : button === "a" ? "OK" : button === "b" ? "Back" : null;
};
