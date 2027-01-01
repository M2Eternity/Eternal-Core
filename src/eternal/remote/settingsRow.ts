// Core 4.1.0 (drawing 113): Settings › Controllers › Your remote. The same page opens from Core Control's X.
import { t } from "../../i18n";
import { openRemotePage, useRemote } from "./state";

export function remoteRows() {
  const phase = useRemote.getState().state?.phase;
  return [
    { kind: "group", label: t("Remote") },
    { kind: "button", id: "core-remote", label: t("Your remote"), value: phase === "ready" ? t("Paired") : phase === "waiting" ? t("Waiting for the first press…") : t("Not paired"),
      description: t("Your Sofabaton X2 and its small button: pair it, and choose what each button does in Core."), run: openRemotePage },
  ];
}
