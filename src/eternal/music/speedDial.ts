// Speed dial (Core Legacy's page of six pinned playlists, albums and stations; 1.4.0, the Music card's
// second page). Pins are kept in Core's settings. Anything in Music can pin with `pinToSpeedDial` (the Music
// tab's X, built with the Music tab); one press on a pin plays it.
import { patchAster } from "../../aster";
import { t } from "../../i18n";
import type { Track } from "../../asterApi";
import { startTrack } from "../../music";
import { toast, useStore } from "../../store";
import { youtubeMusicOpen } from "../../youtubeMusic";

export const SPEED_DIAL_SIZE = 6;

export type SpeedDialPin = {
  /** Unique per source: the YouTube Music path, or "local:" + the first track's path. */
  id: string;
  title: string;
  /** "Playlist", "Album", "Station", "Song": shown under the title. */
  kind: "playlist" | "album" | "station" | "track" | "artist";
  art?: string | null;
  source: "youtubeMusic" | "local";
  /** YouTube Music: the item's browse path. */
  path?: string;
  /** Files on this PC: the tracks to queue (at most 200). */
  tracks?: Track[];
};

declare module "../../types" {
  interface AsterSettings {
    /** Core 1.4.0: the Music card's Speed dial, in order. */
    coreSpeedDial?: SpeedDialPin[];
  }
}

const EMPTY: SpeedDialPin[] = [];
export const useSpeedDial = () => useStore((state) => state.settings?.aster?.coreSpeedDial ?? EMPTY);
const current = () => useStore.getState().settings?.aster?.coreSpeedDial ?? [];

function save(pins: SpeedDialPin[]) {
  void patchAster({ coreSpeedDial: pins.slice(0, SPEED_DIAL_SIZE) }).catch(() => toast(t("Could not save settings"), "warn"));
}

export const isPinned = (id: string) => current().some((pin) => pin.id === id);

/** Pins an item (or takes it off when it's already there). A full dial drops its last pin. */
export function pinToSpeedDial(pin: SpeedDialPin) {
  const pins = current();
  if (pins.some((entry) => entry.id === pin.id)) {
    save(pins.filter((entry) => entry.id !== pin.id));
    toast(t("Taken off Speed dial"), "info");
    return false;
  }
  const tracks = pin.tracks?.slice(0, 200);
  save([{ ...pin, ...(tracks ? { tracks } : {}) }, ...pins]);
  toast(t("On Speed dial"), "good");
  return true;
}

export function unpinFromSpeedDial(id: string) { save(current().filter((pin) => pin.id !== id)); }

/** One press: plays the pin. */
export async function playSpeedDial(pin: SpeedDialPin) {
  try {
    if (pin.source === "local") {
      if (!pin.tracks?.length) throw new Error("empty");
      startTrack(pin.tracks, 0);
      return;
    }
    if (!pin.path) throw new Error("no path");
    await youtubeMusicOpen(pin.path);
  } catch {
    toast(t("Couldn't play {name}", { name: pin.title }), "warn");
  }
}

export const speedDialKind = (pin: SpeedDialPin) => t(pin.kind === "playlist" ? "Playlist" : pin.kind === "album" ? "Album"
  : pin.kind === "station" ? "Station" : pin.kind === "artist" ? "Artist" : "Song");
