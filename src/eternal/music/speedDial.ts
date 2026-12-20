// Speed dial (Core Legacy's page of six pinned playlists, albums and stations; 1.4.0): one list, kept in Core's
// settings (settings.aster.coreSpeedDial), shown both as the Control Center Music card's second page and as the
// Music tab's Speed dial shelf. The Music tab's X pins with `toggleSpeedDial`; one press on a pin plays it, the
// same way from either place (src/eternal/music/catalog.ts playEntry).
import { useMemo } from "react";
import { patchAster } from "../../aster";
import { t } from "../../i18n";
import type { Track } from "../../asterApi";
import { toast, useStore } from "../../store";
import { playEntry, tracksFor, type MusicEntry } from "./catalog";
import type { MusicRef, MusicSource } from "./state";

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
  /** The Music tab's words for it: the line under the title, and where it came from (PC, UP, YT). */
  subtitle?: string;
  from?: MusicSource;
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

/** Pins an item, or takes it off when it's already there. A full dial takes nothing new: he unpins first. */
export function toggleSpeedDial(pin: SpeedDialPin): "pinned" | "unpinned" | "full" {
  const pins = current();
  if (pins.some((entry) => entry.id === pin.id)) {
    save(pins.filter((entry) => entry.id !== pin.id));
    return "unpinned";
  }
  if (pins.length >= SPEED_DIAL_SIZE) return "full";
  const tracks = pin.tracks?.slice(0, 200);
  save([...pins, { ...pin, ...(tracks ? { tracks } : {}) }]);
  return "pinned";
}

/** Pins (or unpins) with its toast. */
export function pinToSpeedDial(pin: SpeedDialPin) {
  const done = toggleSpeedDial(pin);
  toast(done === "full" ? t("Speed dial is full. Unpin something first.") : done === "pinned" ? t("Pinned to Speed dial") : t("Taken off Speed dial"), "info");
  return done === "pinned";
}

/** A Music tab item as a pin. Files on this PC keep their tracks, so the pin plays without the library loaded. */
export function pinOf(ref: MusicRef, given?: Track[]): SpeedDialPin {
  const tracks = given?.length ? given : ref.source === "pc" && ref.paths?.length ? tracksFor(ref.paths.slice(0, 200)) : undefined;
  return { id: ref.key, title: ref.title, kind: ref.kind === "song" ? "track" : ref.kind, art: ref.art ?? null,
    source: ref.source === "pc" ? "local" : "youtubeMusic", path: ref.path, subtitle: ref.subtitle, from: ref.source,
    ...(tracks?.length ? { tracks: tracks.slice(0, 200) } : {}) };
}

/** A pin as the Music tab's item. */
export function refOfPin(pin: SpeedDialPin): MusicRef & { tracks?: Track[] } {
  return { key: pin.id, title: pin.title, kind: pin.kind === "track" ? "song" : pin.kind, art: pin.art, path: pin.path, subtitle: pin.subtitle,
    source: pin.from ?? (pin.source === "local" ? "pc" : "yt"), paths: pin.tracks?.map((track) => track.path), tracks: pin.tracks };
}

/** The Music tab's shelf: the same pins, as its items. */
export function useSpeedDialRefs() {
  const pins = useSpeedDial();
  return useMemo(() => pins.map(refOfPin), [pins]);
}

export function unpinFromSpeedDial(id: string) { save(current().filter((pin) => pin.id !== id)); }

/** One press: plays the pin, as the Music tab would (an album or playlist from its first song). */
export async function playSpeedDial(pin: SpeedDialPin) {
  if (pin.source === "local" ? !pin.tracks?.length : !pin.path) { toast(t("Couldn't play {name}", { name: pin.title }), "warn"); return; }
  await playEntry(refOfPin(pin) as MusicEntry);
}

export const speedDialKind = (pin: SpeedDialPin) => t(pin.kind === "playlist" ? "Playlist" : pin.kind === "album" ? "Album"
  : pin.kind === "station" ? "Station" : pin.kind === "artist" ? "Artist" : "Song");
