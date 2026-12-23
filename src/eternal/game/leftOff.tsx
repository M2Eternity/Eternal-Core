// Core 2.4.0 (2.3.0 tour, "Pages you left blank": Game view): a row on the game's page, under its buttons. Down from the
// buttons comes here (views/Details.tsx zone "core"); A opens the card, X is the card's Options. Only what's known shows.
// 2.5.0 (2.4.0 tour, his correction of 22 Dec, board T24GameView): the DLC and Forge boxes are gone (DLC stays in X
// Options, Forge on its tile and in Options), and "Where you left off" is no longer a card here: Quick Resume's picture
// (resume/lastShot.ts `useLeftOffPicture`) leads the trailers row, in front of the primary trailer, in the same tile
// shape (`LeftOffTileText`). Latest achievement and Walkthrough stay, as two slim cards. Nothing is fetched to draw it but
// the walkthrough's chapter names, and only for a walkthrough he already watched (guides.ts keeps them).
import { useEffect, useMemo, useState, type ReactNode, type RefObject } from "react";
import { create } from "zustand";
import { t } from "../../i18n";
import { useStore } from "../../store";
import type { Game } from "../../types";
import { useAchievementLists, whenText } from "../achievements/data";
import { openAchievementsPage } from "../achievements/open";
import { chaptersOf, guideProgress, saveGuideProgress, type GuideChapter } from "../guides/guides";
import type { LeftOff } from "../resume/lastShot";
import { agoText } from "../resume/api";
import { OptionsSheet, SHEET_ICONS, type SheetRow } from "../ui/OptionsSheet";
import "./leftOff.css";

export type RowCard = { id: string; label: string; title: string; sub?: string; art?: string[]; icon?: ReactNode; run: () => void; options: SheetRow[] };

const svg = (d: ReactNode) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const TROPHY = svg(<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4ZM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3" />);
const BOOK = svg(<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 20.5A2.5 2.5 0 0 0 6.5 22H20v-4" />);
const MOON = svg(<path d="M17 3.5A8.5 8.5 0 1 0 20.5 15 7 7 0 0 1 17 3.5z" />);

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

/** The cards for this game's row, in their order: the latest achievement, the walkthrough part. */
export function useLeftOffCards(game: Game | null, enabled: boolean, gameMenu: () => void): RowCard[] {
  const on = enabled && !!game && game.kind !== "app";
  const unlock = useLatestUnlock(on ? game : null);
  const part = useWalkthroughPart(on ? game : null);
  return useMemo(() => {
    if (!on || !game) return [];
    const more: SheetRow = { id: "game", label: t("Game options"), icon: SHEET_ICONS.sliders, chevron: true, run: gameMenu };
    const cards: RowCard[] = [];
    if (unlock) {
      const open = () => openAchievementsPage(game.id);
      cards.push({ id: "achievement", label: t("Latest achievement"), title: unlock.name, sub: whenText(unlock.unlockedAt ?? null) || undefined,
        icon: TROPHY, run: open,
        options: [{ id: "open", label: t("All achievements"), icon: SHEET_ICONS.star, chevron: true, run: open }, more] });
    }
    if (part) {
      const watch = () => {
        saveGuideProgress(game, { video: part.video, chapter: part.index });
        useStore.setState({ youtubeSiteOpen: true, youtubeSiteBackground: false, youtubeSiteVideo: part.video, overlay: null });
      };
      cards.push({ id: "walkthrough", label: t("Walkthrough"), title: part.chapter ? part.chapter.title : t("Part {n}", { n: part.index + 1 }),
        sub: part.chapter ? t("Part {n}", { n: part.index + 1 }) : undefined, icon: BOOK, run: watch,
        options: [{ id: "watch", label: t("Watch from here"), icon: SHEET_ICONS.play, run: watch }, more] });
    }
    return cards;
  }, [on, game, unlock, part, gameMenu]);
}

/** The words on the trailers row's first tile: "Where you left off · Suspended 4:28 PM", "Where you stopped · 2 h ago",
 *  or, with no picture of Quick Resume's, "Where you left off · Your last screenshot, yesterday". */
export function leftOffWords(picture: Pick<LeftOff, "kind" | "at">): { label: string; title: string } {
  if (picture.kind === "suspended") {
    const time = new Date(picture.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    return { label: t("Where you left off"), title: t("Suspended {time}", { time }) };
  }
  if (picture.kind === "stopped") return { label: t("Where you stopped"), title: agoText(picture.at) };
  return { label: t("Where you left off"), title: t("Your last screenshot, {when}", { when: agoText(picture.at) }) };
}

/** Drawn over the trailers row's first tile (views/Details.tsx), as the board's "Where you left off · Suspended 4:28 PM". */
export function LeftOffTileText({ picture }: { picture: LeftOff }) {
  const words = leftOffWords(picture);
  return <span className="core-leftoff-tile" aria-hidden="true">
    <span className="core-leftoff-tile-label">{picture.kind === "suspended" && MOON}{words.label}</span>
    <span className="core-leftoff-tile-title">{words.title}</span>
  </span>;
}

export function LeftOffRow({ cards, focused, rowRef, onPick }: { cards: RowCard[]; focused: number | null; rowRef: RefObject<HTMLDivElement | null>;
  onPick: (index: number) => void }) {
  const sheet = useCardSheet((state) => state.card);
  const options = <OptionsSheet open={!!sheet} context={sheet ? `${sheet.label} · ${sheet.title}` : ""} sections={[{ rows: sheet?.options ?? [] }]}
    onClose={() => useCardSheet.setState({ card: null })} />;
  if (!cards.length) return options;
  return <>
    <div ref={rowRef} className="core-leftoff" role="list" aria-label={t("Where you are in it")}>
      {cards.map((card, index) => <button key={card.id} type="button" role="listitem"
        className={`core-leftoff-card is-${card.id}${index === focused ? " is-focused" : ""}`}
        onClick={() => { onPick(index); card.run(); }}>
        <span className="core-leftoff-icon">{card.icon}</span>
        <span className="core-leftoff-text">
          <span className="core-leftoff-label">{card.label}</span>
          <span className="core-leftoff-title">{card.title}{card.sub && <span className="core-leftoff-sub"> · {card.sub}</span>}</span>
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
