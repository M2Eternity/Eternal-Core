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

/** Game page: HowLongToBeat's three lengths as Aster's own figures (Vonn, 1.2.0 tour: back to figures, smaller than
 *  1.1.0's; theme.css sizes them under the game's stats). */
export function HltbStats({ game }: { game: Game }) {
  const times = useHltb(game);
  if (!times || !(times.main > 0 || times.extras > 0 || times.completionist > 0)) return null;
  return (
    <div className="hero-stats core-hltb" aria-label={t("How long to beat")}>
      {times.main > 0 && <Stat value={formatHours(times.main)} label={t("Main story")} />}
      {times.extras > 0 && <Stat value={formatHours(times.extras)} label={t("Main + extras")} />}
      {times.completionist > 0 && <Stat value={formatHours(times.completionist)} label={t("Completionist")} />}
    </div>
  );
}
