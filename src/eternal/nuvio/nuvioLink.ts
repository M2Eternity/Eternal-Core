// Core 4.1.0 (M41Nuvio, drawing 112): whether his library lives with Nuvio, and the calls asterApi.ts hands over when it does.
// Off (no Nuvio account, or Stremio chosen in Settings) every one of them is as it was in 4.0.1. Few imports on purpose:
// asterApi.ts loads this. The Rust side is eternal/nuvio.rs.
import { create } from "zustand";
import { isTauri } from "../../api";
import type { CinemaAccountEntry, CinemaAccountItem, StremioAddon } from "../../asterApi";

export type NuvioProfile = { profile_index: number; name: string; avatar_color_hex?: string | null; pin_enabled?: boolean | null };
export type NuvioStatus = { signedIn: boolean; on: boolean; profile: NuvioProfile | null; settled: boolean; cache: string | null;
  /** Since when Nuvio hasn't answered (ms); the copy on this PC plays on. */ awaySince: number | null; waiting: number;
  /** The sign-in ran out at Nuvio. */ again: boolean };
const NONE: NuvioStatus = { signedIn: false, on: false, profile: null, settled: false, cache: null, awaySince: null, waiting: 0, again: false };

export const useNuvio = create<NuvioStatus>(() => NONE);
export const nuvioOn = () => useNuvio.getState().on;
export const fromNuvio = (addonId: string) => addonId.startsWith("nuvio:");

export async function nuvioCall<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(`plugin:eternal|${command}`, args);
}
export async function refreshNuvio(): Promise<NuvioStatus> {
  if (isTauri) {
    try { useNuvio.setState({ ...NONE, ...await nuvioCall<NuvioStatus>("nuvio_status") }); } catch { /* as it was */ }
  }
  return useNuvio.getState();
}
/** The name his lists are kept under on this PC while Nuvio holds them, or null for Stremio's. */
export async function nuvioCache(): Promise<string | null> {
  const status = await refreshNuvio();
  return status.on && status.cache ? `nuvio-${status.cache}` : null;
}

export const nuvioAddons = () => nuvioCall<StremioAddon[]>("nuvio_addons");
export const nuvioLibrary = () => nuvioCall<CinemaAccountEntry[]>("nuvio_library").finally(() => void refreshNuvio());
const title = (item: CinemaAccountItem) => ({ id: item.id, type: item.type, name: item.name, poster: item.poster });
export const nuvioSet = (item: CinemaAccountItem, saved: boolean) => nuvioCall<void>("nuvio_set", { item: title(item), saved });
/** `done`: he watched it to the end, which the page tells Stremio as "no place"; Nuvio is told which one and its length. */
export const nuvioPlace = (item: CinemaAccountItem, position: number, duration: number, videoId?: string, done?: { id: string; duration: number }) =>
  nuvioCall<void>("nuvio_place", { item: title(item), videoId: done?.id ?? videoId, position: done ? done.duration : position, duration: done?.duration ?? duration, watched: !!done });
export const nuvioResource = <T>(addonId: string, resource: string, mediaType?: string, mediaId?: string, extra?: string) =>
  nuvioCall<T>("nuvio_resource", { addonId, resource, mediaType, mediaId, extra });
