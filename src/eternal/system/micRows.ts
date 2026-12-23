// Core 2.5.0: Settings › Audio, under the microphone's level: the controller's mic (system/mic.ts, mic.rs).
import { t } from "../../i18n";
import { eternalSettings, setEternal } from "../settings";

export function micRows() {
  return [{ kind: "toggle" as const, id: "core-controller-mic", label: t("Use the controller's mic when plugged in"),
    detail: t("A DualSense plugged in by USB becomes the mic while it's in. A mic you pick yourself always wins."),
    value: eternalSettings().controllerMic, set: (controllerMic: boolean) => void setEternal({ controllerMic }) }];
}
