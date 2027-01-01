// Core 4.1.0 (drawing 120): Aster's "Runtime components" row (Settings.tsx, id "game-tools") becomes "Windows parts" and opens Core's
// page, which installs one part at a time and says which game asked. While something installs it keeps Aster's progress bar.
import { t } from "../../i18n";
import { useGameTools } from "../../gameTools";
import { openPartsPage, useParts } from "./parts";

export function withPartsRow<R extends { kind: string; id?: string; label?: string }>(rows: R[]): R[] {
  return rows.map((row) => {
    if (row.id !== "game-tools") return row;
    const { tools, progress } = useGameTools.getState();
    const missing = useParts.getState().parts?.filter((part) => part.standing === "missing").length;
    const value = progress || tools?.installing ? undefined : missing ? t(missing === 1 ? "1 missing" : "{n} missing", { n: missing }) : missing === 0 ? t("Nothing missing") : undefined;
    return { ...row, label: t("Windows parts"), ...(progress || tools?.installing ? {} : { value }), description: t("Small pieces from Microsoft and others that games expect to find. Core checks, and you decide."), run: openPartsPage };
  });
}
