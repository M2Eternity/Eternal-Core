// Core 1.4.0, Game settings › HDR: Windows HDR on or off while one game runs, then back as it was. Uses Aster's
// own display commands (display_modes, set_display_hdr), on the display Aster's display settings use.
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "../../api";
import { useStore } from "../../store";
import { coreGameSettings } from "./prefs";

type Modes = { selectedDisplay: string; displays: { id: string; name: string; hdr: boolean | null }[] };

/** The game whose HDR choice Core applied, and what Windows had before. */
let applied: { game: string; display: string; before: boolean } | null = null;
let known = new Set<string>();

async function hdrState(): Promise<{ display: string; on: boolean } | null> {
  const modes = await invoke<Modes>("display_modes", { display: null }).catch(() => null);
  const display = modes?.displays.find((entry) => entry.id === modes.selectedDisplay);
  return display && display.hdr != null ? { display: display.id, on: display.hdr } : null;
}

async function setHdr(display: string, expected: boolean, enabled: boolean) {
  await invoke("set_display_hdr", { display, expected, enabled }).catch((error) => console.warn("[core] hdr", error));
}

async function started(id: string) {
  const want = coreGameSettings(id).hdr;
  if (!want || applied) return;
  const now = await hdrState();
  if (!now) return;
  const enabled = want === "on";
  if (now.on === enabled) return;
  applied = { game: id, display: now.display, before: now.on };
  console.info("[core] hdr", id, enabled ? "on" : "off", "while it runs");
  await setHdr(now.display, now.on, enabled);
}

async function stopped(id: string) {
  if (applied?.game !== id) return;
  const { display, before } = applied;
  applied = null;
  const now = await hdrState();
  if (now && now.display === display && now.on !== before) await setHdr(display, now.on, before);
}

export function watchGameHdr() {
  if (!isTauri) return;
  useStore.subscribe((state, previous) => {
    if (state.running === previous.running) return;
    const now = new Set(state.running.filter((entry) => entry.detected).map((entry) => entry.id));
    for (const id of now) if (!known.has(id)) void started(id);
    for (const id of known) if (!now.has(id)) void stopped(id);
    known = now;
  });
}
