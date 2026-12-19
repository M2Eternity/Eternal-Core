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

/** Home hero: one "to beat" figure, the main story's length. */
export function HltbStat({ game }: { game: Game }) {
  const times = useHltb(game);
  const main = times?.main || times?.extras || times?.completionist || 0;
  if (!main) return null;
  return <Stat value={formatHours(main)} label={t("To beat")} />;
}

/** Game page: HowLongToBeat's three lengths and how far your playtime is through the main story. */
export function HltbStats({ game }: { game: Game }) {
  const times = useHltb(game);
  if (!times) return null;
  const played = (game.playtimeMinutes ?? 0) / 60;
  const target = times.main || times.extras || times.completionist;
  const percent = target > 0 && played >= 0.1 ? Math.min(100, Math.round((played / target) * 100)) : 0;
  return (
    <div className="hero-stats core-hltb">
      {times.main > 0 && <Stat value={formatHours(times.main)} label={t("Main story")} />}
      {times.extras > 0 && <Stat value={formatHours(times.extras)} label={t("Main + extras")} />}
      {times.completionist > 0 && <Stat value={formatHours(times.completionist)} label={t("Completionist")} />}
      {percent > 0 && <Stat value={`${percent}%`} label={t("Through the main story")} />}
    </div>
  );
}
