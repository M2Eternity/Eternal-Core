// Lossless Scaling's state as Core sees it (src-tauri/src/eternal/lossless.rs): whether it runs, and
// whether Core believes it's scaling (Lossless Scaling toggles on each press of its key, and Core
// counts its own presses). The Performance widget reads useLosslessScaling().
import { create } from "zustand";
import { isTauri } from "../../api";
import { core } from "../coreApi";

export type LosslessState = {
  installed: boolean;
  running: boolean;
  scaling: boolean;
  scalingGame: string | null;
  hotkey: string;
  profileMatchesCore: boolean;
  adminMismatch: boolean;
};

export const useLossless = create<LosslessState>(() => ({
  installed: false, running: false, scaling: false, scalingGame: null, hotkey: "Ctrl+Alt+S", profileMatchesCore: false, adminMismatch: false,
}));

export async function refreshLossless() {
  if (!isTauri) return;
  try { useLossless.setState(await core<LosslessState>("lossless_state")); }
  catch (error) { console.warn("[core] lossless scaling", error); }
}

let polling = 0;
export function watchLosslessState() {
  if (!isTauri || polling) return;
  void refreshLossless();
  polling = window.setInterval(() => { if (!document.hidden) void refreshLossless(); }, 5000);
}

export function useLosslessScaling(): { running: boolean; scaling: boolean } {
  const running = useLossless((s) => s.running);
  const scaling = useLossless((s) => s.scaling);
  return { running, scaling };
}
