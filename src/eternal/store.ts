// Steam store additions in the frontend: when a coming-soon game comes out (tag "coming:<label>",
// written by src-tauri/src/eternal/store.rs), as Steam gives it: a day, a month, a quarter or a year.
import { locale, t } from "../i18n";
import type { Game } from "../types";

export function comingLabel(game: Game): string | null {
  const tag = game.tags?.find((entry) => entry.startsWith("coming:"));
  if (!tag) return null;
  const value = tag.slice(7);
  const parts = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(value);
  if (!parts) return value; // "Q3 2026", "2026"
  const date = new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, parts[3] ? Number(parts[3]) : 1));
  const options: Intl.DateTimeFormatOptions = parts[3] ? { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" } : { month: "short", year: "numeric", timeZone: "UTC" };
  return date.toLocaleDateString(locale(), options);
}

export const comingText = (game: Game) => {
  const label = comingLabel(game);
  return label ? t("Coming {date}", { date: label }) : null;
};
