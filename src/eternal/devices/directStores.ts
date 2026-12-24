// Core 3.3.0 (Aster 1.2's own downloads for Steam and Ubisoft, his 24 Dec answer): one switch per store, off at first,
// kept by the Rust side (src-tauri/src/eternal/direct_downloads.rs). Off, Core's quiet route through Steam's app and
// Ubisoft Connect do the installs, as before. On, the store is asked directly, with the account signed in for it (Steam's
// QR approval, Ubisoft's page), and the app stays the backup. Settings › Library has the two switches (directRows below).
// No import of store.ts, so store.ts can ask it.
import { create } from "zustand";
import { isTauri } from "../../api";
import { t } from "../../i18n";
import type { Game } from "../../types";

export type DirectStore = "steam" | "ubisoft";
type Switches = Record<DirectStore, boolean>;

export const useDirectStores = create<Switches>(() => ({ steam: false, ubisoft: false }));

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(`plugin:eternal|${command}`, args);
}

if (isTauri) void call<Switches>("direct_downloads_state").then((now) => useDirectStores.setState(now), () => { /* both off */ });

/** Whether his switch for this store's direct downloads is on. */
export const directStoreOn = (store: DirectStore): boolean => useDirectStores.getState()[store];

/** The switch is on and Steam's QR session is there, for the account in use. */
export async function steamDirectReady(): Promise<boolean> {
  if (!directStoreOn("steam")) return false;
  try {
    const status = await (await import("../../steamDownloads")).steamDownloadsStatus();
    return status.linked && status.sameAccount;
  } catch { return false; }
}

const direct = new Set<string>();
/** A Steam install handed to the direct route, until it ends. */
export const steamDirectStarted = (id: string) => void direct.add(id);
export const steamDirectEnded = (id: string) => void direct.delete(id);
export const isSteamDirect = (id: string) => direct.has(id);

/** Errors Steam's app would only meet again: no room, or a game that isn't the account's any more. */
const SAME_FOR_STEAM = new Set(["steam.disk_full", "steam.license_revoked", "steam.game_unavailable", "steam.account_changed"]);

/** A direct Steam install failed: whether Steam's app should take it from here. Once per install (the id is forgotten). */
export function steamDirectBackup(game: Pick<Game, "id">, error: string, code?: string): boolean {
  if (!direct.delete(game.id)) return false;
  return !(code && SAME_FOR_STEAM.has(code)) && !/no longer shared|disk space|free space/i.test(error);
}

/** Settings › Library › Direct downloads: the two switches. `failed` says why one couldn't be saved. */
export function directRows(failed: (error: unknown) => void) {
  const now = useDirectStores.getState();
  const set = (store: DirectStore) => (on: boolean) => {
    void call<Switches>("direct_downloads_set", { store, on }).then((next) => useDirectStores.setState(next), failed);
  };
  return [
    { kind: "group" as const, label: t("Direct downloads") },
    { kind: "toggle" as const, id: "core-direct-steam", label: t("Download Steam games without Steam's app"), value: now.steam, set: set("steam"),
      detail: t("Needs the Steam sign-in by QR code in Accounts. Off, or if it fails, Steam does it quietly.") },
    { kind: "toggle" as const, id: "core-direct-ubisoft", label: t("Install Ubisoft games without Ubisoft Connect"), value: now.ubisoft, set: set("ubisoft"),
      detail: t("Asks for your Ubisoft account the first time. Off, Ubisoft Connect installs them.") },
  ];
}
