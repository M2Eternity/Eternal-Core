// Core 4.0.1: a version the rollback put aside (src-tauri/src/eternal/rollback.rs) can be tried again. The updates window
// (src/components/AsterUpdates.tsx) says which one it is and offers "Try this version again"; pressing it makes the version
// an ordinary update again, with its notes and the usual Update. If it fails once more, it's put aside once more.
// Only leaf imports, as in asterUpdate.ts: through coreApi.ts or notices/problem.ts this file closes an import circle, and
// the page then stops at start ("Cannot access ... before initialization").
import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { api, isTauri } from "../../api";
import { checkAsterUpdate, type AsterUpdatePhase } from "../../asterUpdate";
import type { AccountAction } from "../../components/AccountCard";
import { t } from "../../i18n";
import { offersPutAside } from "./updateRules";

const failed = (what: string, error: unknown) => api.log("warn", `[core:update] ${what}: ${error instanceof Error ? error.message : String(error)}`);

const usePutAside = create<{ version: string | null }>(() => ({ version: null }));

/** In the browser, `?putAside` shows the window as it looks with a version put aside. */
const sample = () => !isTauri && new URLSearchParams(location.search).has("putAside") ? "4.0.0" : null;

export async function readPutAside() {
  if (!isTauri) { usePutAside.setState({ version: sample() }); return; }
  try { usePutAside.setState({ version: await invoke<string | null>("plugin:eternal|core_update_put_aside") }); }
  catch (error) { failed("couldn't read which version was put aside", error); }
}

/** The version to offer again in this phase of the updates window, or null. */
export function usePutAsideVersion(phase: AsterUpdatePhase): string | null {
  const version = usePutAside((state) => state.version);
  return offersPutAside(phase, version) ? version : null;
}

export const putAsideWords = (version: string) => t("Core {version} didn't start properly, so it was put aside.", { version });

export const putAsideAction = (version: string): AccountAction =>
  ({ id: "core-try-again", icon: "sync", label: t("Try this version again"), run: () => void tryPutAsideAgain(version) });

async function tryPutAsideAgain(version: string) {
  try { if (isTauri) await invoke("plugin:eternal|core_update_try_again", { version }); }
  catch (error) { failed("couldn't offer the version put aside again", error); return; }
  usePutAside.setState({ version: null });
  await checkAsterUpdate();
}
