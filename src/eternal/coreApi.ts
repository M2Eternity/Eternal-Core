// Calls to Core's own Rust plugin ("eternal", src-tauri/src/eternal/mod.rs).
import { api, isTauri } from "../api";
import { steamLanguage } from "../i18n";
import { useStore } from "../store";
import type { Game } from "../types";
import { create } from "zustand";

export async function core<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri) throw new Error("Core's own features need the app");
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(`plugin:eternal|${command}`, args);
}

/** Buy: Steam's store page inside Core, signed in. Falls back to Aster's way if the window can't open. */
export async function openSteamStorePage(appid: number, wishlist = false) {
  try { await core("steam_store_open", { appid, wishlist }); }
  catch (error) {
    console.warn("[core] store window", error);
    await api.openSteamStore(appid);
  }
}

/** The player's Steam wishlist, as store entries (kept like the store's own, so their pages open). */
export async function steamWishlist(): Promise<Game[]> {
  const games = await core<Game[]>("steam_wishlist", { language: steamLanguage() });
  useStore.setState((s) => ({ storeGames: { ...s.storeGames, ...Object.fromEntries(games.map((g) => [g.id, g])) } }));
  return games;
}

export type CoreSecret = "itad-key" | "romm-username" | "romm-password" | "livetv-playlist" | "livetv-guide";
/** Which of Core's secrets are set (never their values). */
export const useCoreSecrets = create<{ set: CoreSecret[]; loaded: boolean }>(() => ({ set: [], loaded: false }));
export async function refreshCoreSecrets() {
  if (!isTauri) return;
  try { useCoreSecrets.setState({ set: await core<CoreSecret[]>("secret_status"), loaded: true }); }
  catch (error) { console.warn("[core] secrets", error); }
}
export async function saveCoreSecret(name: CoreSecret, value: string) {
  await core("secret_set", { name, value });
  await refreshCoreSecrets();
}
