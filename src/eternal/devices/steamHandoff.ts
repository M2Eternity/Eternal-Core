// When Core can't drive Steam's updates itself (Steam's background update control is off), Steam's own
// Downloads page takes the update, with one calm line instead of a warning. This is Aster's behaviour,
// so it's also kept for Aster's developers (docs/eternal/FOR-ASTER.md, entry 3).
import { api } from "../../api";
import { t } from "../../i18n";
import { notify } from "../../notifications";

const UNAVAILABLE = "Steam's background update control isn't available";

/** True when it handed the update to Steam, so the caller skips its own warning. */
export function steamHandoff(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error ?? "");
  if (!text.includes(UNAVAILABLE)) return false;
  void api.openSteamDownloads().catch(() => {});
  notify(t("Steam's Downloads page is open. Finish the update there."), "info", "installs");
  return true;
}
