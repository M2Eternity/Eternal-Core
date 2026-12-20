// Core's additions to a widget card's header (1.4.0, T14ControlCenter), mounted by one hook in QuickMenu.tsx:
// Quick settings gets Show all › (it was a button under the tiles), Notifications a crimson count pill
// beside its title. Aster mode keeps Aster's own cards.
import { t } from "../../i18n";
import { useNotifications } from "../../notifications";
import type { WidgetId } from "../../types";
import { useCoreMarks } from "../shell/marks";
import { MediaHeading } from "./media";
import { useNowPlayingGame } from "./nowPlaying";
import { useStore } from "../../store";

const CHEVRON = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>;

function NoticeCount() {
  const today = new Date().toDateString();
  const count = useNotifications((state) => state.history.filter((notice) => new Date(notice.at).toDateString() === today).length);
  if (!count) return null;
  return <>
    <span className="core-count-pill" role="status" aria-label={t("{n} today", { n: count })}>{count > 99 ? "99+" : count}</span>
    <span className="core-card-heading-when">{t("Today")}</span>
  </>;
}

export function CoreCardHeading({ id, showAll }: { id: WidgetId; showAll: () => void }) {
  const core = useCoreMarks();
  if (!core) return null;
  if (id === "notifications") return <NoticeCount />;
  if (id === "media") return <MediaHeading />;
  if (id === "performance") return <PerformanceHeading />;
  if (id === "audio") return <span className="core-card-heading-extra">
    <button type="button" className="core-card-show-all" data-cc-widget-control="quick:all" onClick={showAll}>{t("Show all")}{CHEVRON}</button>
  </span>;
  return null;
}

/** "Starfield · 1 h 12 min" beside Performance while a game runs. */
function PerformanceHeading() {
  const game = useNowPlayingGame();
  const started = useStore((state) => game ? state.running.find((entry) => entry.id === game.id)?.startedAt : undefined);
  if (!game || !started) return null;
  const minutes = Math.max(0, Math.floor((Date.now() / 1000 - started) / 60));
  const time = minutes >= 60 ? t("{h} h {m} min", { h: Math.floor(minutes / 60), m: minutes % 60 }) : t("{m} min", { m: minutes });
  return <span className="core-card-heading-when core-perf-heading">{game.name} · {time}</span>;
}
