// Core 4.1.0 (drawing 114): what the journal reads: a game's days from Core's dated log on this PC (backlog.rs journal_days)
// and its screenshots, where they already are (media/captures.ts). Days are written the way he'd say them.
import { isTauri } from "../../api";
import { locale, t } from "../../i18n";
import { core } from "../coreApi";
import { listCaptures, type Capture } from "../media/captures";
import { dayName, type PlayedDay } from "./journalRules";

export const playedDays = (gameId: string): Promise<PlayedDay[]> => isTauri ? core<PlayedDay[]>("journal_days", { gameId }).catch(() => []) : Promise.resolve(mockDays);
export const gameShots = async (gameId: string): Promise<Capture[]> => (await listCaptures().catch(() => [])).filter((item) => item.gameId === gameId && item.kind === "screenshot");

export function dayText(day: string, now = Date.now()): string {
  const name = dayName(day, now);
  if (name.kind === "today") return t("Today");
  if (name.kind === "yesterday") return t("Yesterday");
  return new Intl.DateTimeFormat(locale(), name.year ? { day: "numeric", month: "short", year: "numeric" } : { weekday: "short", month: "short", day: "numeric" }).format(name.date);
}
export const clockText = (at: number) => new Intl.DateTimeFormat(locale(), { hour: "numeric", minute: "2-digit" }).format(at);

/** The browser build's sample days, so the page can be looked at without the app. */
const back = (days: number) => { const at = new Date(Date.now() - days * 86_400_000); return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`; };
const mockDays: PlayedDay[] = [[20, 155], [13, 50], [7, 240], [4, 85], [1, 190]].map(([days, minutes]) => ({ day: back(days), minutes, first: null, last: null, achievements: days === 1 ? ["The Last Beacon", "Lamplighter"] : [] }));
