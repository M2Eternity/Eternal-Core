// RomM in Core: the consoles on Vonn's server, and downloading a console's games into Core's RomM
// folder, which is added to Aster's emulation folders so Aster's own scan lists the games.
import { create } from "zustand";
import { patchAster } from "../aster";
import { activityProgress, trackActivityTransfer } from "../activityTransfers";
import { errorText, t } from "../i18n";
import { openAsterSettings } from "../settingsRoute";
import { refreshEmulatedLibrary, toast, useStore } from "../store";
import { core, useCoreSecrets } from "./coreApi";
import { eternalSettings } from "./settings";

export type RommPlatform = { id: number; name: string; romCount: number; console?: string | null };
type Progress = { running: boolean; console?: string | null; done: number; total: number; downloaded: number; skipped: number; current?: string | null; error?: string | null };

export const useRomm = create<{ platforms: RommPlatform[]; error: string | null; loading: boolean; progress: Progress | null }>(
  () => ({ platforms: [], error: null, loading: false, progress: null }));

export function rommReady() {
  const secrets = useCoreSecrets.getState().set;
  return !!eternalSettings().rommUrl && secrets.includes("romm-username") && secrets.includes("romm-password");
}

export async function refreshRommPlatforms() {
  if (!rommReady()) return useRomm.setState({ platforms: [], error: null, loading: false });
  useRomm.setState({ loading: true });
  try {
    const platforms = await core<RommPlatform[]>("romm_platforms", { address: eternalSettings().rommUrl });
    useRomm.setState({ platforms, error: null, loading: false });
  } catch (error) {
    useRomm.setState({ platforms: [], error: errorText(error), loading: false });
  }
}

/** Makes sure Core's RomM folder is one of Aster's emulation folders. False when emulation isn't set up. */
async function addRommFolder() {
  const emulation = useStore.getState().settings?.aster?.emulation;
  if (!emulation || emulation.libraryRemoved) return false;
  const folder = await core<string | null>("romm_folder");
  if (!folder) throw new Error(t("Couldn't make Core's RomM folder"));
  if (!emulation.roots.some((root) => root.toLowerCase() === folder.toLowerCase()))
    await patchAster({ emulation: { ...emulation, roots: [...emulation.roots, folder] } });
  return true;
}

let watching = false;
export async function downloadRommPlatform(platform: RommPlatform) {
  if (!platform.console) return toast(t("Core can't play {name} games yet", { name: platform.name }), "warn");
  try {
    if (!await addRommFolder()) return toast(t("Set up the emulation library first, then download from RomM"), "warn");
    await core("romm_download", { address: eternalSettings().rommUrl, platform: platform.id, console: platform.console });
  } catch (error) {
    return toast(errorText(error), "warn");
  }
  if (watching) return;
  watching = true;
  const job = trackActivityTransfer({ id: "core:romm", kind: "cache", state: "running", title: t("RomM: {name}", { name: platform.name }),
    icon: "rescan", open: () => openAsterSettings("emulation") });
  const tick = async () => {
    const progress = await core<Progress>("romm_progress").catch(() => null);
    useRomm.setState({ progress });
    if (progress?.running) {
      job.update({ progress: activityProgress(progress.done, progress.total, "items"), secondary: progress.current ?? undefined });
      window.setTimeout(() => void tick(), 1500);
      return;
    }
    watching = false;
    job.finish();
    if (progress?.error) toast(progress.error, "warn");
    else if (progress) {
      toast(progress.downloaded === 1 ? t("1 game downloaded from RomM") : t("{n} games downloaded from RomM", { n: progress.downloaded }), "good");
      if (progress.console) void refreshEmulatedLibrary({ platforms: [progress.console] });
    }
  };
  void tick();
}
