// Core 2.4.0 (2.3.0 tour, "Pages you left blank": Game view): a row on the game's page, under its buttons, with where you
// left off (his last screenshot of the game, the latest achievement, the walkthrough part he reached) and DLC and Forge as
// cards of their own, so they're no longer only in Options. Down from the buttons comes here (views/Details.tsx zone
// "core"); A opens the card, X is the card's Options. Only what's known shows: a game never captured, with no unlocks,
// no walkthrough watched, no DLC and nothing to mod has no row at all. Nothing is fetched to draw it but the walkthrough's
// chapter names, and only for a walkthrough he already watched (guides.ts keeps them).
import { useEffect, useMemo, useState, type ReactNode, type RefObject } from "react";
import { create } from "zustand";
import { t } from "../../i18n";
import { useStore } from "../../store";
import type { Game } from "../../types";
import { Img } from "../../components/Img";
import { useAchievementLists, whenText } from "../achievements/data";
import { openAchievementsPage } from "../achievements/open";
import { chaptersOf, guideProgress, saveGuideProgress, type GuideChapter } from "../guides/guides";
import { openMediaPage } from "../media/open";
import { forgeable, useForgeTiles, refreshTile } from "../forge/api";
import { openForge, FORGE_ICON } from "../forge/tile";
import { useLastScreenshot } from "../resume/lastShot";
import { OptionsSheet, SHEET_ICONS, type SheetRow } from "../ui/OptionsSheet";
import { openCoreGamePage } from "./pages";
import { agoText } from "../resume/api";
import "./leftOff.css";

export type RowCard = { id: string; label: string; title: string; sub?: string; art?: string[]; icon?: ReactNode; run: () => void; options: SheetRow[] };

const svg = (d: ReactNode) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const TROPHY = svg(<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4ZM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3" />);
const PLAY = svg(<><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m10 9 5 3-5 3Z" /></>);
const DLC = svg(<path d="M9 4h4a1 1 0 0 1 1 1v1.5a1.5 1.5 0 0 0 3 0V5a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v4h-1.5a1.5 1.5 0 0 0 0 3H20v4a1 1 0 0 1-1 1h-4v-1.5a1.5 1.5 0 0 0-3 0V17H8a1 1 0 0 1-1-1v-3.5H5.5a1.5 1.5 0 0 1 0-3H7V5a1 1 0 0 1 1-1z" />);

/** The X sheet for a card, shown by the row itself. */
const useCardSheet = create<{ card: RowCard | null }>(() => ({ card: null }));
export function openCardOptions(card: RowCard | undefined) { if (card) useCardSheet.setState({ card }); }

function useLatestUnlock(game: Game | null) {
  const kept = useAchievementLists((state) => game ? state.lists[game.id] : undefined);
  return useMemo(() => {
    let best: { name: string; icon?: string | null; unlockedAt?: number | null } | null = null;
    for (const item of kept?.list ?? []) if (item.unlocked && (!best || (item.unlockedAt ?? 0) > (best.unlockedAt ?? 0))) best = item;
    return best;
  }, [kept]);
}

function useWalkthroughPart(game: Game | null): { video: string; index: number; chapter: GuideChapter | null } | null {
  const progress = useMemo(() => game ? guideProgress(game) : {}, [game]);
  const [chapters, setChapters] = useState<GuideChapter[]>([]);
  useEffect(() => {
    if (!progress.video) return;
    let live = true;
    void chaptersOf(progress.video).then((found) => { if (live) setChapters(found); }, () => {});
    return () => { live = false; };
  }, [progress.video]);
  if (!progress.video) return null;
  const index = progress.chapter ?? 0;
  return { video: progress.video, index, chapter: chapters[index] ?? null };
}

/** The cards for this game's row, in their order: screenshot, achievement, walkthrough, DLC, Forge. */
export function useLeftOffCards(game: Game | null, enabled: boolean, gameMenu: () => void): RowCard[] {
  const on = enabled && !!game && game.kind !== "app";
  const shot = useLastScreenshot(on ? game?.id : null, 640);
  const unlock = useLatestUnlock(on ? game : null);
  const part = useWalkthroughPart(on ? game : null);
  const tile = useForgeTiles((state) => on && game ? state.byId[game.id] : undefined);
  useEffect(() => { if (on && game && forgeable(game)) void refreshTile(game); }, [on, game?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => {
    if (!on || !game) return [];
    const more: SheetRow = { id: "game", label: t("Game options"), icon: SHEET_ICONS.sliders, chevron: true, run: gameMenu };
    const cards: RowCard[] = [];
    if (shot) {
      const open = () => openMediaPage(shot.path);
      cards.push({ id: "shot", label: t("Where you left off"), title: t("Your last screenshot"), sub: agoText(shot.at), art: [shot.src], run: open,
        options: [{ id: "open", label: t("Open in Media"), icon: SHEET_ICONS.image, chevron: true, run: open }, more] });
    }
    if (unlock) {
      const open = () => openAchievementsPage(game.id);
      cards.push({ id: "achievement", label: t("Latest achievement"), title: unlock.name, sub: whenText(unlock.unlockedAt ?? null) || undefined,
        art: unlock.icon ? [unlock.icon] : undefined, icon: TROPHY, run: open,
        options: [{ id: "open", label: t("All achievements"), icon: SHEET_ICONS.star, chevron: true, run: open }, more] });
    }
    if (part) {
      const watch = () => {
        saveGuideProgress(game, { video: part.video, chapter: part.index });
        useStore.setState({ youtubeSiteOpen: true, youtubeSiteBackground: false, youtubeSiteVideo: part.video, overlay: null });
      };
      cards.push({ id: "walkthrough", label: t("Walkthrough"), title: part.chapter ? part.chapter.title : t("Part {n}", { n: part.index + 1 }),
        sub: part.chapter ? t("Part {n}", { n: part.index + 1 }) : undefined, icon: PLAY, run: watch,
        options: [{ id: "watch", label: t("Watch from here"), icon: SHEET_ICONS.play, run: watch }, more] });
    }
    const steam = game.source === "steam" && (game.steamAppId ?? Number(game.sourceId)) > 0;
    if (steam) {
      const open = () => openCoreGamePage("dlc", game);
      cards.push({ id: "dlc", label: t("DLC"), title: t("Add-ons"), sub: t("What you own, and the rest"), icon: DLC, run: open,
        options: [{ id: "open", label: t("Open DLC"), icon: SHEET_ICONS.list, chevron: true, run: open }, more] });
    }
    if (forgeable(game)) {
      const summary = tile?.summary;
      const open = () => openForge(game);
      const sub = summary ? [t("{on} of {n} mods on", { on: summary.modsOn, n: summary.total }), summary.updates > 0 ? t("{n} updates", { n: summary.updates }) : ""].filter(Boolean).join(" · ")
        : t("No mods yet");
      cards.push({ id: "forge", label: t("Forge"), title: summary?.profile || (tile?.antiCheat ? t("Vanilla") : t("Mods")), sub, icon: svg(FORGE_ICON), run: open,
        options: [{ id: "open", label: t("Open Forge"), icon: SHEET_ICONS.sliders, chevron: true, run: open },
          { id: "browse", label: t("Find mods"), icon: SHEET_ICONS.download, chevron: true, run: () => openForge(game, "browse") }, more] });
    }
    return cards;
  }, [on, game, shot, unlock, part, tile, gameMenu]);
}

export function LeftOffRow({ cards, focused, rowRef, onPick }: { cards: RowCard[]; focused: number | null; rowRef: RefObject<HTMLDivElement | null>;
  onPick: (index: number) => void }) {
  const sheet = useCardSheet((state) => state.card);
  const options = <OptionsSheet open={!!sheet} context={sheet ? `${sheet.label} · ${sheet.title}` : ""} sections={[{ rows: sheet?.options ?? [] }]}
    onClose={() => useCardSheet.setState({ card: null })} />;
  if (!cards.length) return options;
  const leftOff = cards.filter((card) => card.id === "shot" || card.id === "achievement" || card.id === "walkthrough").length;
  return <>
    <div ref={rowRef} className="core-leftoff" role="list" aria-label={t("Where you left off")}>
      {cards.map((card, index) => <button key={card.id} type="button" role="listitem"
        className={`core-leftoff-card is-${card.id}${index === focused ? " is-focused" : ""}${index === leftOff && index > 0 ? " is-gap" : ""}`}
        onClick={() => { onPick(index); card.run(); }}>
        <span className={`core-leftoff-art${card.art ? "" : " is-icon"}`}>{card.art ? <Img srcs={card.art} /> : card.icon}</span>
        <span className="core-leftoff-text">
          <span className="core-leftoff-label">{card.label}</span>
          <span className="core-leftoff-title">{card.title}</span>
          {card.sub && <span className="core-leftoff-sub">{card.sub}</span>}
        </span>
      </button>)}
    </div>
    {options}
  </>;
}

/** The trailers row's X (2.4.0): its own Options, where Y used to set the trailer (Y is search everywhere now). */
export function openShotOptions(watch: () => void, useAsTrailer: (() => void) | null, gameMenu: () => void) {
  const rows: SheetRow[] = [{ id: "watch", label: t("Watch"), icon: SHEET_ICONS.play, run: watch }];
  if (useAsTrailer) rows.push({ id: "trailer", label: t("Use as this game's trailer"), sub: t("It plays first on the page"), icon: SHEET_ICONS.star, run: useAsTrailer });
  rows.push({ id: "game", label: t("Game options"), icon: SHEET_ICONS.sliders, chevron: true, run: gameMenu });
  useCardSheet.setState({ card: { id: "media", label: t("Media"), title: t("Trailers and screenshots"), run: watch, options: rows } });
}

/** True while a card's (or the trailers row's) Options are open, so the page leaves the controller to the sheet. */
export const useLeftOffSheetOpen = () => useCardSheet((state) => !!state.card);
