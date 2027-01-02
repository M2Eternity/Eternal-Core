// Core 4.1.1 (his 4.1.0 tour, "no compatible streams found"): none of his six add-ons had been read, and the page said only that
// nothing was compatible. Now the page says when add-ons didn't answer, and aster.log has one line per change.
import { create } from "zustand";
import { api } from "../../api";
import { t } from "../../i18n";

type Part = { listed: number; missed: number };
export const useAddonsRead = create<Record<"account" | "local", Part>>(() => ({ account: { listed: 0, missed: 0 }, local: { listed: 0, missed: 0 } }));

export function noteAddonsRead(part: "account" | "local", listed: number, missed: number) {
  const was = useAddonsRead.getState()[part];
  if (was.listed === listed && was.missed === missed) return;
  useAddonsRead.setState({ [part]: { listed, missed } });
  api.log(missed ? "warn" : "info", `[core:streams] ${part} add-ons: ${listed} listed, ${listed - missed} read`);
}
/** The line where the streams would be when add-ons didn't answer, or nothing when they all did. */
export function useAddonsMissedLine(): string | null {
  const missed = useAddonsRead((state) => state.account.missed + state.local.missed);
  return missed ? t("{n} of your add-ons didn't answer, so nothing from them is here.", { n: missed }) : null;
}
