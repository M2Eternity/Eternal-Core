// Core 4.1.0 (board M41Copy): "Undo for the rest of the evening, in Options." The layout a copy took the place of is kept in this
// PC's page storage until 6 in the morning, and comes back from the menu's Options or the copy page's.
import { create } from "zustand";
import { errorText, t } from "../../../i18n";
import { toast } from "../../../store";
import { SHEET_ICONS, type SheetRow } from "../../ui/OptionsSheet";
import { chooseProfile, saveProfile, type Kind } from "../api";
import { undoStands, type Undo } from "./copyModel";

const KEY = "core.control.copied";
const read = (): Undo | null => { try { const undo = JSON.parse(localStorage.getItem(KEY) ?? "null") as Undo | null; return undoStands(undo) ? undo : null; } catch { return null; } };
const useKept = create<{ undo: Undo | null }>(() => ({ undo: read() }));

export function keepUndo(undo: Undo | null) {
  useKept.setState({ undo });
  try { if (undo) localStorage.setItem(KEY, JSON.stringify(undo)); else localStorage.removeItem(KEY); } catch { /* kept until Core closes */ }
}
async function undoCopy(undo: Undo) {
  try {
    await saveProfile(undo.before);
    if (undo.followed && undo.game) await chooseProfile(undo.game, undo.kind as Kind, null);
    keepUndo(null);
    toast(t("{name} has its own layout back", { name: undo.label }), "good");
  } catch (error) { toast(errorText(error), "warn"); }
}
/** The Options row while an undo stands. */
export function useUndo(): { undo: Undo | null; row: SheetRow | null } {
  const undo = useKept((state) => state.undo);
  const stands = undoStands(undo);
  return { undo: stands ? undo : null, row: stands && undo ? { id: "undo", label: t("Undo the copied layout"), sub: t("{name} gets back what it had", { name: undo.label }), icon: SHEET_ICONS.undo, run: () => undoCopy(undo) } : null };
}
