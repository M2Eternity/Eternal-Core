// The shell's rows in Settings › General: Show tab names (Orbit) and Aster mode.
import { t } from "../../i18n";
import { eternalSettings, setEternal } from "../settings";

type ToggleRow = { kind: "toggle"; id: string; label: string; detail?: string; value: boolean; set: (value: boolean) => void };

/** After Aster's "Manage tabs". */
export function shellTabRows(): ToggleRow[] {
  return [{ kind: "toggle", id: "core-tab-names", label: t("Show tab names"),
    detail: t("In Orbit, the tab you're on shows its name. Off, Orbit shows only the icons."),
    value: eternalSettings().showTabNames, set: (showTabNames) => void setEternal({ showTabNames }) }];
}

/** Before Core's own display rows (OLED black, starfield). */
export function shellLookRows(): ToggleRow[] {
  return [{ kind: "toggle", id: "core-aster-mode", label: t("Aster mode"),
    detail: t("Aster's own logo, animations and look instead of Core's."),
    value: eternalSettings().asterMode, set: (asterMode) => void setEternal({ asterMode }) }];
}
