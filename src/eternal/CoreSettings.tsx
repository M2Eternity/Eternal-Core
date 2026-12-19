// Core's Settings prompts and the data its rows show (Settings.tsx renders this once, beside Aster's
// own flows). Secrets go straight to Windows' Credential Manager through the plugin; Core never shows
// or reads them back, only whether they're set.
import { useEffect } from "react";
import { errorText, t } from "../i18n";
import { toast } from "../store";
import { TextPrompt } from "../components/TextPrompt";
import { refreshCoreSecrets, saveCoreSecret, type CoreSecret } from "./coreApi";
import { refreshRommPlatforms } from "./romm";
import { eternalSettings, setEternal } from "./settings";
import { refreshClub } from "./club/data";

import { CoreDeviceFlow } from "./devices/controllers";

export const CORE_FLOWS = ["core:itad-key", "core:romm-url", "core:romm-username", "core:romm-password", "core:club-name"] as const;
type CoreFlow = typeof CORE_FLOWS[number];

const SECRET_OF: Partial<Record<CoreFlow, CoreSecret>> = {
  "core:itad-key": "itad-key", "core:romm-username": "romm-username", "core:romm-password": "romm-password",
};

export function CoreSettings({ category, flow, active, onClose }: { category: string; flow: string | null; active: boolean; onClose: () => void }) {
  useEffect(() => { if (active) void refreshCoreSecrets(); }, [active]);
  useEffect(() => { if (active && category === "emulation") void refreshCoreSecrets().then(refreshRommPlatforms); }, [active, category]);
  if (flow?.startsWith("core:devices:")) return <CoreDeviceFlow flow={flow} onClose={onClose} />;
  if (!flow || !(CORE_FLOWS as readonly string[]).includes(flow)) return null;
  const current = flow as CoreFlow;
  const secret = SECRET_OF[current];
  const titles: Record<CoreFlow, [string, string]> = {
    "core:itad-key": [t("IsThereAnyDeal API key"), t("A free key from isthereanydeal.com, under Apps. It's kept in Windows' Credential Manager. Leave it empty to remove it.")],
    "core:romm-url": [t("RomM address"), t("Your RomM server, for example http://serverv3:8080")],
    "core:romm-username": [t("RomM username"), t("Kept in Windows' Credential Manager.")],
    "core:romm-password": [t("RomM password"), t("Kept in Windows' Credential Manager. Leave it empty to remove it.")],
    "core:club-name": [t("Your club name"), t("Your name in the Retro Games Club, as its leaderboard shows it. Leave it empty to remove it.")],
  };
  const [title, hint] = titles[current];
  const done = async (value: string | null) => {
    if (value === null) return onClose();
    try {
      if (secret) await saveCoreSecret(secret, value);
      else if (current === "core:club-name") { await setEternal({ clubName: value.trim().slice(0, 64) }); void refreshClub(); }
      else await setEternal({ rommUrl: value });
      if (current.startsWith("core:romm")) void refreshRommPlatforms();
    } catch (error) {
      toast(errorText(error), "warn");
    }
    onClose();
  };
  return <TextPrompt title={title} hint={hint} initial={current === "core:romm-url" ? eternalSettings().rommUrl : current === "core:club-name" ? eternalSettings().clubName : ""}
    masked={current === "core:itad-key" || current === "core:romm-password"} onDone={(value) => void done(value)} />;
}
