// Core 4.0.1: a version the rollback put aside (src-tauri/src/eternal/rollback.rs) can be tried again. The updates window
// (src/components/AsterUpdates.tsx) says which one it is and offers "Try this version again"; pressing it makes the version
// an ordinary update again, with its notes and the usual Update. If it fails once more, it's put aside once more.
import { create } from "zustand";
import { isTauri } from "../../api";
import { checkAsterUpdate, type AsterUpdatePhase } from "../../asterUpdate";
import type { AccountAction } from "../../components/AccountCard";
import { t } from "../../i18n";
import { core } from "../coreApi";
import { quiet } from "../notices/problem";
import { offersPutAside } from "./updateRules";

const usePutAside = create<{ version: string | null }>(() => ({ version: null }));

/** In the browser, `?putAside` shows the window as it looks with a version put aside. */
const sample = () => !isTauri && new URLSearchParams(location.search).has("putAside") ? "4.0.0" : null;

export async function readPutAside() {
  if (!isTauri) { usePutAside.setState({ version: sample() }); return; }
  try { usePutAside.setState({ version: await core<string | null>("core_update_put_aside") }); }
  catch (error) { quiet("update", "couldn't read which version was put aside")(error); }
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
  try { if (isTauri) await core("core_update_try_again", { version }); }
  catch (error) { quiet("update", "couldn't offer the version put aside again")(error); return; }
  usePutAside.setState({ version: null });
  await checkAsterUpdate();
}
