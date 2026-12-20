// Core's Settings prompts and the data its rows show (Settings.tsx renders this once, beside Aster's
// own flows). Secrets go straight to Windows' Credential Manager through the plugin; Core never shows
// or reads them back, only whether they're set.
import { useEffect } from "react";
import { errorText, t } from "../i18n";
import { toast } from "../store";
import { TextPrompt } from "../components/TextPrompt";
import { refreshCoreSecrets, saveCoreSecret, type CoreSecret } from "./coreApi";
import { refreshRommPlatforms } from "./romm";
import { loadLiveTv } from "./livetv/liveTvData";
import { eternalSettings, setEternal } from "./settings";
import { refreshClub } from "./club/data";

import { CoreDeviceFlow } from "./devices/controllers";
import { SystemFlow } from "./system/SystemFlows"; // Core 1.4.0
import { refreshBackups } from "./system/backup";
import { checkHealth, useHealth } from "./system/health";
import { refreshHaStatus } from "./system/homeAssistant";

export const CORE_FLOWS = ["core:itad-key", "core:ggdeals-key", "core:romm-url", "core:romm-username", "core:romm-password", "core:club-name",
  "core:livetv-playlist", "core:livetv-guide"] as const;
type CoreFlow = typeof CORE_FLOWS[number];

const SECRET_OF: Partial<Record<CoreFlow, CoreSecret>> = {
  "core:itad-key": "itad-key", "core:ggdeals-key": "ggdeals-key", "core:romm-username": "romm-username", "core:romm-password": "romm-password",
  "core:livetv-playlist": "livetv-playlist", "core:livetv-guide": "livetv-guide",
};

export function CoreSettings({ category, flow, active, onClose }: { category: string; flow: string | null; active: boolean; onClose: () => void }) {
  useEffect(() => { if (active) void refreshCoreSecrets(); }, [active]);
  useEffect(() => { if (active && category === "cinema") void refreshCoreSecrets(); }, [active, category]);
  useEffect(() => { if (active && category === "emulation") void refreshCoreSecrets().then(refreshRommPlatforms); }, [active, category]);
  useEffect(() => { // Core 1.4.0: System's Health and Backup rows, the Home Assistant page
    if (active && category === "system") { void refreshBackups(); if (!useHealth.getState().checkedAt) void checkHealth(); }
    if (active && category === "homeAssistant") { void refreshCoreSecrets(); void refreshHaStatus(); }
  }, [active, category]);
  if (flow?.startsWith("core:devices:")) return <CoreDeviceFlow flow={flow} onClose={onClose} />;
  if (flow?.startsWith("core:sys:") || flow?.startsWith("core:ha-")) return <SystemFlow flow={flow} onClose={onClose} />;
  if (!flow || !(CORE_FLOWS as readonly string[]).includes(flow)) return null;
  const current = flow as CoreFlow;
  const secret = SECRET_OF[current];
  const titles: Record<CoreFlow, [string, string]> = {
    "core:itad-key": [t("IsThereAnyDeal API key"), t("A free key from isthereanydeal.com, under Apps. It's kept in Windows' Credential Manager. Leave it empty to remove it.")],
    "core:ggdeals-key": [t("gg.deals API key"), t("A free key from gg.deals, on its API page once you're signed in there. It's kept in Windows' Credential Manager. Leave it empty to remove it.")],
    "core:romm-url": [t("RomM address"), t("Your RomM server, for example http://serverv3:8080")],
    "core:romm-username": [t("RomM username"), t("Kept in Windows' Credential Manager.")],
    "core:romm-password": [t("RomM password"), t("Kept in Windows' Credential Manager. Leave it empty to remove it.")],
    "core:club-name": [t("Your club name"), t("Your name in the Retro Games Club, as its leaderboard shows it. Leave it empty to remove it.")],

    "core:livetv-playlist": [t("Channel list"), t("Your provider's M3U address. It's kept in Windows' Credential Manager and never shown again. Leave it empty to remove it.")],
    "core:livetv-guide": [t("TV guide"), t("Your provider's XMLTV address. It's kept in Windows' Credential Manager and never shown again. Leave it empty to remove it.")],
  };
  const [title, hint] = titles[current];
  const done = async (value: string | null) => {
    if (value === null) return onClose();
    try {
      if (secret) await saveCoreSecret(secret, value);
      else if (current === "core:club-name") { await setEternal({ clubName: value.trim().slice(0, 64) }); void refreshClub(); }
      else await setEternal({ rommUrl: value });
      if (current.startsWith("core:romm")) void refreshRommPlatforms();
      if (current.startsWith("core:livetv")) void loadLiveTv(true);
    } catch (error) {
      toast(errorText(error), "warn");
    }
    onClose();
  };
  return <TextPrompt title={title} hint={hint} initial={current === "core:romm-url" ? eternalSettings().rommUrl : current === "core:club-name" ? eternalSettings().clubName : ""}
    masked={current === "core:itad-key" || current === "core:ggdeals-key" || current === "core:romm-password"} onDone={(value) => void done(value)} />;
}
