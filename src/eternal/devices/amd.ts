// The Radeon driver in Settings › Video (src-tauri/src/eternal/amd_driver.rs): the version installed and
// a way into AMD Software, which checks for and installs new drivers itself. Core never downloads or
// installs drivers. AMD publishes no API for its latest driver, so Core doesn't show one or post
// "update available" notices; AMD Software does that.
import { create } from "zustand";
import { isTauri } from "../../api";
import { errorText, t } from "../../i18n";
import { toast } from "../../store";
import { core } from "../coreApi";
import type { DeviceRow } from "./controllers";

export type AmdDriver = { name: string; version: string | null; driverVersion: string | null; software: boolean };
export const useAmdDriver = create<{ driver: AmdDriver | null; read: boolean }>(() => ({ driver: null, read: false }));

export async function refreshAmdDriver() {
  if (!isTauri || useAmdDriver.getState().read) return;
  try { useAmdDriver.setState({ driver: await core<AmdDriver | null>("amd_driver_info"), read: true }); }
  catch (error) { console.warn("[core] amd driver", error); }
}

export function openAmdSoftware() {
  void core("amd_software_open").catch((error) => toast(errorText(error), "warn"));
}

export function amdRows(): DeviceRow[] {
  const driver = useAmdDriver.getState().driver;
  if (!driver) return [];
  return [
    { kind: "group", label: t("Radeon driver") },
    { kind: "button", id: "core-amd-driver", label: driver.name, value: driver.version ?? driver.driverVersion ?? undefined,
      description: t("The driver installed now. AMD Software checks for new drivers and installs them."),
      run: openAmdSoftware },
    ...(driver.software ? [{ kind: "button", id: "core-amd-update", label: t("Check for driver updates"),
      detail: t("Opens AMD Software"), run: openAmdSoftware } satisfies DeviceRow] : []),
  ];
}
