// Core 3.4.0 (drawing 29, board M34Left): "5 left", "Last one", "9 left, 2 new" in the corner of a show in Continue watching,
// on Stremio's Home and on Core's own Home row; nothing for a film or a show Core can't count. Tour 29: a "New" mark on a
// show's poster when episodes came out since he last watched it. Aster mode shows neither.
import { t } from "../../i18n";
import { useCoreMarks } from "../shell/marks";
import { useEpisodeCounts, useFreshShow } from "./showEpisodes";
import { heroLines, type HeroLine } from "./episodesLeftRules";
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

type HeroEntry = { meta: { id: string; type: string; videos?: readonly { id: string; season?: number; episode?: number; released?: string }[] };
  videoId: string; position: number; duration: number };
const say = (line: HeroLine | null) => line ? t(line.text, line.vars) : null;

/** Drawing 29: above the hero's title, where he is ("Season 2, episode 3 · 23 min left"). */
export function HeroLeftOver({ entry }: { entry: HeroEntry }) {
  const core = useCoreMarks();
  const text = say(heroLines({ ...entry, type: entry.meta.type }, null).over);
  if (!core || !text) return null;
  return <span className="core-cw-hero-over">{text}</span>;
}

/** Drawing 29: below the hero's title, what's out after this one ("5 more episodes are out after this one."). */
export function HeroLeftUnder({ entry }: { entry: HeroEntry }) {
  const core = useCoreMarks();
  const counts = useEpisodeCounts(entry.meta);
  const text = say(heroLines({ ...entry, type: entry.meta.type }, counts).under);
  if (!core || !text) return null;
  return <p className="core-cw-hero-under">{text}</p>;
}
