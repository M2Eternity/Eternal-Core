// Core 1.4.0 (Vonn's 1.3.0 tour): "Mark as complete" on a game's page. The mark is the player's call, not the
// achievements': ROMs and games without achievements can be complete too, and the Library's Complete tab counts
// them (src/eternal/library.ts). The day is kept, so the card can say "Completed · 19 Dec 2026".
import { errorText, locale, t } from "../../i18n";
import { toast } from "../../store";
import type { Game } from "../../types";
import { gamePref, setGamePrefs, useGamePref } from "./prefs";

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

/** The day a game was marked complete, or undefined. */
export function completedOn(id: string): string | undefined {
  return gamePref("completed")[id];
}

export function useCompletedOn(id: string | null | undefined): string | undefined {
  const marks = useGamePref("completed");
  return id ? marks[id] : undefined;
}

/** "19 Dec 2026", in the player's language. */
export function completedDate(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  if (!year || !month || !date) return day;
  return new Date(year, month - 1, date).toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" });
}

const MARKED = ["Marked complete. Well played.", "{name} goes on the Complete shelf.", "Complete. That one's done and dusted."];
const UNMARKED = ["Not complete after all. Noted.", "{name} is back in play."];
let turn = 0;

/** Marks the game complete today, or takes the mark off. */
export async function toggleComplete(game: Pick<Game, "id" | "name">) {
  const marks = { ...gamePref("completed") };
  const marking = !marks[game.id];
  if (marking) marks[game.id] = today();
  else delete marks[game.id];
  try {
    await setGamePrefs({ completed: marks });
    // 4.1.0 (M41Backlog): finished here is finished in the backlog, with its moment; taken back, its mark goes too.
    const { backlogFromMark } = await import("../backlog/fromMark");
    if (await backlogFromMark(game, marking)) return;
    const lines = marking ? MARKED : UNMARKED;
    toast(t(lines[turn++ % lines.length], { name: game.name }), "good");
  } catch (error) {
    toast(errorText(error), "warn");
  }
}
