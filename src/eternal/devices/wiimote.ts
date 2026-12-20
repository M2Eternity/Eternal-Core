// The Wii Remote on a DolphinBar in mode 4 (src-tauri/src/eternal/wiimote.rs reads it). Its buttons
// become Aster's own input actions: D-pad to move, A to select, B to go back, Home for Core (the
// Control Center), plus for Options and minus for Orbit. Held D-pad directions repeat like a pad's.
import { create } from "zustand";
import { isTauri } from "../../api";
import { dispatch, type Action } from "../../input";
import { useStore } from "../../store";
import { core } from "../coreApi";
import { eternalSettings } from "../settings";

export type WiimoteStatus = "off" | "searching" | "connected" | "dolphin";
export const useWiimote = create<{ status: WiimoteStatus; pressed: Action[] }>(() => ({ status: "off", pressed: [] }));

const REPEATS = new Set<Action>(["up", "down", "left", "right"]);
const timers = new Map<Action, number>();

function press(action: Action, pressed: boolean) {
  useWiimote.setState((s) => ({ pressed: pressed ? [...s.pressed.filter((a) => a !== action), action] : s.pressed.filter((a) => a !== action) }));
  window.clearTimeout(timers.get(action));
  timers.delete(action);
  if (!pressed) return;
  dispatch(action);
  if (!REPEATS.has(action)) return;
  const again = (delay: number) => timers.set(action, window.setTimeout(() => {
    dispatch(action, true);
    again(110);
  }, delay));
  again(420);
}

let enabled: boolean | null = null;
let pointer: boolean | null = null;
function follow() {
  const prefs = eternalSettings();
  // Core 1.4.0: the IR pointer's switch first, so a remote found next is set up the right way.
  if (prefs.wiimotePointer !== pointer) {
    pointer = prefs.wiimotePointer;
    void core("wiimote_pointer", { enabled: pointer }).catch((error) => console.warn("[core] wii remote pointer", error));
  }
  const next = prefs.wiimote;
  if (next === enabled) return;
  enabled = next;
  void core("wiimote_enable", { enabled: next }).catch((error) => console.warn("[core] wii remote", error));
}

async function pollStatus() {
  if (document.hidden) return;
  try { useWiimote.setState({ status: await core<WiimoteStatus>("wiimote_status") }); } catch { /* not in the app */ }
}

export function watchWiimote() {
  if (!isTauri) return;
  void import("@tauri-apps/api/event").then(({ listen }) => listen<{ action: Action; pressed: boolean }>("core-wiimote",
    ({ payload }) => press(payload.action, payload.pressed)));
  follow();
  useStore.subscribe(follow);
  window.setInterval(() => void pollStatus(), 4000);
}
