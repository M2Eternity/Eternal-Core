// "12 / 32 hours" on the running game's card (1.4.0): hours played against HowLongToBeat's main + extras
// (main story when that's all there is), written and drawn like "31 / 50 achievements". Nothing when
// HowLongToBeat has no time for the game. Aster mode leaves the card as Aster draws it.
import { t } from "../../i18n";
import type { Game } from "../../types";
import { useHltb } from "../hltb";
import "./now-playing.css";
import { useCoreMarks } from "../shell/marks";

export function CoreTimeToBeat({ game }: { game: Game }) {
  const core = useCoreMarks();
  const hltb = useHltb(core ? game : null);
  const target = hltb ? Math.round(hltb.extras || hltb.main) : 0;
  if (!core || !target) return null;
  const played = Math.round(game.playtimeMinutes / 60);
  return <span className="core-beat-line" aria-label={t("{played} of {total} hours to beat it", { played, total: target })}>
    <span className="core-beat-figure"><b>{played}</b> / {target} {t("hours")}</span>
    <span className="core-beat-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, 100 * played / target)}%` }} /></span>
  </span>;
}
