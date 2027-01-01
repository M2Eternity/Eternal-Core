// Core 3.5.0 (his 3.4.0 tour, item 31): what the driver rows say. Pure, for the node tests. Core says "up to date" only when
// AMD's own page says so; when AMD's page can't be read it shows what Windows Update offers, and says that's where it's from.

export type AmdNewest = { source: "amd" | "windows-update" | "none"; version: string | null; upToDate: boolean; note: string | null };

export function newestWords(newest: AmdNewest | null, checking: boolean): { value: string; detail: string } {
  if (checking) return { value: "Checking…", detail: "On AMD's own page for this card" };
  if (!newest) return { value: "Check", detail: "Core looks on AMD's own page for this card" };
  if (newest.source === "amd" && newest.version) return newest.upToDate
    ? { value: "Up to date", detail: `AMD's page says ${newest.version} is the newest` }
    : { value: `${newest.version} is out`, detail: "From AMD's page. AMD Software installs it" };
  if (newest.source === "windows-update" && newest.version)
    return { value: "Windows Update has one", detail: `${newest.version}. AMD's page couldn't be read, so this is what Windows Update offers` };
  return { value: "Not known", detail: "AMD's page couldn't be read and Windows Update offers no AMD driver" };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Core 4.1.0 (drawing 110): "You have 26.11.1, from November". The driver's date is Windows' own, "11-20-2026". */
export function youHave(version: string | null, date: string | null | undefined, t: (text: string, values?: Record<string, string>) => string): string {
  if (!version) return "";
  const month = MONTHS[Number(/^(\d{1,2})[-/.]/.exec(date ?? "")?.[1]) - 1];
  return month ? t("You have {version}, from {month}", { version, month: t(month) }) : t("You have {version}", { version });
}

/** Core 4.1.0 (drawing 110, in its smaller form: docs/eternal/core-4.1.0/devices.md): a newer driver is known, so the row's press
 *  opens AMD's app, which installs it while Core follows along. Anything else, and while it is being followed: the row looks again. */
export function updateReady(newest: AmdNewest | null, checking: boolean, following: boolean): string | null {
  return !checking && !following && newest?.source === "amd" && !newest.upToDate && newest.version ? newest.version : null;
}

// ——— Core 4.0.0 (his 3.5.0 tour, item 22: "no way to tell if amd drivers are updating") ———
// After he opens AMD Software from Core, the row follows along (src-tauri/src/eternal/amd_driver.rs `Watch`). AMD shares no
// percentage, so the row never shows one.

export type AmdWatch = { phase: "waiting" | "installing" | "restart" | "updated" | "idle" | ""; from: string | null; target: string | null;
  version: string | null; started: number; restarted?: boolean };

/** The row's words while the watch runs, or null when there's nothing to follow (the usual newest words then). */
export function watchWords(watch: AmdWatch | null, nowS: number): { value: string; detail: string } | null {
  if (!watch) return null;
  switch (watch.phase) {
    case "waiting": return { value: "Waiting for AMD Software", detail: watch.target ? `Install ${watch.target} there. Core follows along` : "Core follows along once it installs" };
    case "installing": return { value: "Installing…", detail: watch.target ? `AMD Software is putting ${watch.target} in. The screen may go dark for a moment` : "AMD Software is putting the new driver in. The screen may go dark for a moment" };
    case "restart": return { value: "Restart to finish", detail: "AMD Software is done. The new driver starts after a restart" };
    case "updated": return nowS - watch.started < 24 * 3600 && watch.version ? { value: `Updated to ${watch.version}`, detail: "Installed by AMD Software" } : null;
    default: return null;
  }
}

/** The one quiet notice for a newer driver: once per version, and never for the one installed or already told. */
export function newerToTell(newest: AmdNewest | null, told: readonly string[]): string | null {
  if (!newest || newest.source !== "amd" || newest.upToDate || !newest.version) return null;
  return told.includes(newest.version) ? null : newest.version;
}
