// Core 3.4.0 (drawing 29, board M34Left): "5 left", "Last one", "9 left, 2 new" in the corner of a show in Continue watching,
// on Stremio's Home and on Core's own Home row; nothing for a film or a show Core can't count. Tour 29: a "New" mark on a
// show's poster when episodes came out since he last watched it. Aster mode shows neither.
import { t } from "../../i18n";
import { useCoreMarks } from "../shell/marks";
import { useEpisodeCounts, useFreshShow } from "./showEpisodes";
import "./left.css";

export function EpisodesLeft({ meta }: { meta: { id: string; type: string; videos?: readonly { id: string; season?: number; episode?: number; released?: string }[] } }) {
  const core = useCoreMarks();
  const counts = useEpisodeCounts(meta);
  if (!core || !counts) return null;
  const text = counts.left === 0 ? t("Last one")
    : counts.fresh > 0 ? t("{left} left, {fresh} new", { left: counts.left, fresh: counts.fresh }) : t("{left} left", { left: counts.left });
  return <span className={"core-left" + (counts.left === 0 ? " is-last" : "")}>{text}</span>;
}

export function NewMark({ meta }: { meta: { id: string; type: string } }) {
  const core = useCoreMarks();
  const fresh = useFreshShow(meta);
  if (!core || !fresh) return null;
  return <span className="core-new-mark">{t("New")}</span>;
}
