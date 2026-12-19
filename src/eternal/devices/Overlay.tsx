// Core's device pop-ups that can open anywhere, not only in Settings: the Steam Controller prompt
// (Prompt preview, 19 Dec) and the Restart Steam question after a Steam switch. Rendered in a small
// React root of their own (index.ts), portalled into Aster's page pop-up host like Aster's own.
import { AnimatePresence } from "motion/react";
import { createRoot } from "react-dom/client";
import { t } from "../../i18n";
import { SettingsPopup } from "../../components/SettingsPopup";
import { PanelRowAction } from "../../components/PanelList";
import { useEternal, setEternal } from "../settings";
import { laterSteamRestart, restartSteam, useSteamTools } from "./steam";
import { closeSteamPrompt, startSteamForController, useSteamPrompt } from "../steamController";

export function Switch({ on }: { on: boolean }) {
  return <span aria-hidden="true" className={`switch${on ? " on" : ""}`}><span /></span>;
}

function SteamControllerPrompt() {
  const always = useEternal("steamControllerStartsSteam");
  return <SettingsPopup label={t("Steam Controller connected")} heading={t("Steam Controller connected")}
    intro={t("Core reads Steam Controllers through Steam Input, so Steam needs to run in the background. Without it, the controller only moves the mouse.")}
    initialId="start" onClose={closeSteamPrompt}
    rows={[
      { id: "start", label: t("Start Steam"), value: <PanelRowAction label={t("Start")} />, run: () => void startSteamForController() },
      { id: "later", label: t("Not now"), run: closeSteamPrompt },
      { id: "always", label: t("Always start Steam when a Steam Controller connects"), value: <Switch on={always} />,
        run: () => void setEternal({ steamControllerStartsSteam: !always }) },
    ]} />;
}

function SteamRestartAsk({ kind }: { kind: "remote" | "wiimote" }) {
  return <SettingsPopup label={t("Restart Steam?")} heading={t("Restart Steam?")}
    intro={kind === "remote" ? t("Steam picks up this change when it starts again. Restarting closes Steam and starts it again in the background.")
      : t("Steam can only take this change while it's closed. Restarting closes Steam, makes the change and starts Steam again in the background. Later, Core makes it the next time Steam is closed.")}
    initialId="restart" onClose={laterSteamRestart}
    rows={[
      { id: "restart", label: t("Restart Steam"), value: <PanelRowAction label={t("Restart")} />, run: () => void restartSteam() },
      { id: "later", label: t("Later"), run: laterSteamRestart },
    ]} />;
}

function CoreDevicesOverlay() {
  const prompt = useSteamPrompt((s) => s.open);
  const restartAsk = useSteamTools((s) => s.restartAsk);
  return <>
    <AnimatePresence>{prompt && <SteamControllerPrompt key="steam-controller" />}</AnimatePresence>
    <AnimatePresence>{restartAsk && !prompt && <SteamRestartAsk key={"steam-restart-" + restartAsk} kind={restartAsk} />}</AnimatePresence>
  </>;
}

export function mountDevicesOverlay() {
  const host = document.createElement("div");
  host.id = "core-devices-overlay";
  host.style.display = "contents";
  document.body.appendChild(host);
  createRoot(host).render(<CoreDevicesOverlay />);
}
