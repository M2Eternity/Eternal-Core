// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import type { ControllerDriverId } from "../controllerDrivers";
import { useCoreMarks } from "../eternal/shell/marks"; // Core
import { t } from "../i18n";
import { Layer } from "../input";
import { openAsterSettings } from "../settingsRoute";
import { ActionConfirmation } from "./ActionConfirmation";
import { controllerDriverRow } from "./ControllerDriverRows";
import { GameChoiceField } from "./GameChoiceField";
import { Xbox360Icon, XboxOneIcon } from "./Xbox360PadIcon";

export type XboxPadType = "xboxone" | "xbox360";

/** «Controller type» among a game's Properties, under «Use controller as Xbox One controller» while that is on. */
export function GamePadTypeField({ type, onChoose, ...field }: {
  type: XboxPadType; selected: boolean; open: boolean;
  onOpen: () => void; onClose: () => void; onSelect: () => void; onChoose: (type: XboxPadType) => void;
}) {
  return <GameChoiceField id="property-pad-type" label={t("Controller type")} icon={type === "xbox360" ? <Xbox360Icon /> : <XboxOneIcon />}
    value={type} options={[{ id: "xboxone", label: t("Xbox One") }, { id: "xbox360", label: t("Xbox 360") }]} {...field}
    onChoose={(id) => onChoose(id === "xbox360" ? "xbox360" : "xboxone")} />;
}

/** Shown when the pad a game was asked to see needs a driver that is not installed: says so and offers the way there. */
export function ControllerDriverNeeded({ id, close }: { id: ControllerDriverId; close: () => void }) {
  const core = useCoreMarks(); // Core: Aster's Devices page is Settings › Controllers here
  return <ActionConfirmation
    title={t(id === "xbox-360" ? "The Xbox 360 controller driver is not installed" : "The Xbox One controller driver is not installed")}
    description={t(core ? "Install it in Settings > Controllers > Controller drivers, then try again."
      : "Install it in Settings > Devices > Controller drivers, then try again.")}
    confirmLabel={t("Open Settings")} priority={Layer.modal + 1} showCancel initialAction="confirm" close={close}
    confirm={() => { close(); openAsterSettings("devices", controllerDriverRow(id)); }} />;
}
