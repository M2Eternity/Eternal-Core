// Core's additions to Home and the game page, drawn with Aster's own Stat component (no new visuals).
import { useMemo } from "react";
import { t } from "../i18n";
import { useStore } from "../store";
import type { Game } from "../types";
import { Stat } from "../components/Stat";
import { ETERNAL_DEFAULTS } from "./settings";
import { formatHours, useHltb } from "./hltb";

/** Which pieces of the Home hero show (Settings › Appearance › Home info). */
export function useEternalHome() {
  const saved = useStore((s) => s.settings?.aster?.eternal);
  return useMemo(() => ({ ...ETERNAL_DEFAULTS, ...(saved ?? {}) }), [saved]);
}

/** Home hero: one "to beat" figure, the main story's length, as quiet as the rest of the Home line (theme.css). */
export function HltbStat({ game }: { game: Game }) {
  const times = useHltb(game);
  const main = times?.main || times?.extras || times?.completionist || 0;
  if (!main) return null;
  return <Stat value={formatHours(main)} label={t("To beat")} />;
}

/** Game page: HowLongToBeat as one quiet line in Aster's secondary text (Vonn, 1.1.0 tour: the big row
 *  of figures read too loud), with how far your playtime is through the main story. */
export function HltbStats({ game }: { game: Game }) {
  const times = useHltb(game);
  if (!times) return null;
  const played = (game.playtimeMinutes ?? 0) / 60;
  const target = times.main || times.extras || times.completionist;
  const percent = target > 0 && played >= 0.1 ? Math.min(100, Math.round((played / target) * 100)) : 0;
  const parts = [
    times.main > 0 && t("{time} main story", { time: formatHours(times.main) }),
    times.extras > 0 && t("{time} with extras", { time: formatHours(times.extras) }),
    times.completionist > 0 && t("{time} completionist", { time: formatHours(times.completionist) }),
    percent > 0 && t("{percent}% through the story", { percent }),
  ].filter(Boolean) as string[];
  if (!parts.length) return null;
  return <p className="core-hltb-line"><span className="core-hltb-line-label">{t("How long to beat")}</span>{parts.join(" · ")}</p>;
}
