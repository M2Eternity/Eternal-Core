// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { useEffect, type ReactNode } from "react";
import { isTauri } from "../api";
import { Progress } from "../design/Progress";
import { gameToolsPercent, gameToolsStep, installGameTools, nameList, refreshGameTools, useGameTools } from "../gameTools";
import { t } from "../i18n";
import { Layer } from "../input";
import { byteSize } from "../util";
import { ActionConfirmation } from "./ActionConfirmation";
import { INSTALLED_CHECK } from "./ControllerDriverRows";
import { settingHelpText } from "./SettingsContext";

/** Settings > System > «Runtime components»: what this PC is missing, and one press to have it all. `ask` opens the question. */
export function useGameToolsRow(active: boolean, ask: () => void) {
  const { tools, progress } = useGameTools();
  useEffect(() => { if (active) void refreshGameTools(); }, [active]);
  // Begun before the page was loaded again: it goes on by itself, and the row follows it to the end.
  const elsewhere = !progress && !!tools?.installing;
  useEffect(() => {
    if (!active || !elsewhere) return;
    const timer = window.setInterval(() => void refreshGameTools(), 3000);
    return () => window.clearInterval(timer);
  }, [active, elsewhere]);
  if (!isTauri || !tools?.supported) return null;
  const missing = tools.missing.length > 0;
  const value: ReactNode = progress ? <Progress className="controller-driver-progress" value={gameToolsPercent(progress)} label={gameToolsStep(progress)} />
    : elsewhere ? t("Working…")
    : missing ? <span className="ui-button is-tonal controller-driver-install">{t("Install")}</span>
    : tools.restart ? t("Restart the PC to finish")
    : <span className="controller-driver-state">{t("Installed")}{INSTALLED_CHECK}</span>;
  const help = settingHelpText("game-tools");
  return { kind: "button" as const, id: "game-tools", label: t("Runtime components"), value,
    description: progress ? gameToolsStep(progress) : [help, missing && t("Missing on this PC: {list}.", { list: nameList(tools.missing) }),
      missing && tools.restart && t("Restart the PC to finish")].filter(Boolean).join(" "),
    run: () => { if (missing && !progress && !elsewhere) ask(); } };
}

export function GameToolsConfirmation({ close }: { close: () => void }) {
  const tools = useGameTools((state) => state.tools);
  if (!tools) return null;
  return <ActionConfirmation title={t("Install the runtime components?")}
    description={[
      t("Missing on this PC: {list}.", { list: nameList(tools.missing) }),
      tools.bytes ? t("Aster will download {size}.", { size: byteSize(tools.bytes) }) : "",
      t("By continuing you accept the makers' licenses. Windows may ask for your permission to install them."),
    ].filter(Boolean).join(" ")}
    confirmLabel={t("Install")} priority={Layer.modal + 1} showCancel close={close}
    confirm={() => { void installGameTools(); close(); }} />;
}
