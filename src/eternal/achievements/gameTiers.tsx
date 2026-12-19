// Core 1.3.0: Aster's own achievement list on a game's page (components/AchievementList.tsx) on Core's five-tier
// ladder, like the Achievements page (rarity.tsx): In progress for what's locked, Standard, Rare and Ultra rare by
// the share of players, Mastered for a game at 100%, and the Hardcore badge where RetroAchievements says the unlock
// was earned in hardcore. RetroAchievements' shares of players and hardcore unlocks come from the answer Aster
// already read (src-tauri/src/eternal/retro.rs). Aster mode keeps Aster's own list.
import { useEffect, useState, type CSSProperties } from "react";
import { isTauri } from "../../api";
import { t } from "../../i18n";
import type { Achievement, Game } from "../../types";
import { useCoreMarks } from "../shell/marks";
import { STONES, TIERS, TierPill, percentText, tierOf, type Tier } from "./rarity";
import "./achievements.css";
import "./gameTiers.css";

type RetroItem = { title: string; hardcore: boolean; rarity?: number | null };

const STONES_ACROSS = `linear-gradient(90deg, ${STONES.join(", ")})`;

export type GameTiers = {
  on: boolean;
  mastered: boolean;
  tier: (a: Achievement) => Tier;
  hardcore: (a: Achievement) => boolean;
  /** RetroAchievements' share of players, for a list whose rows carry none. */
  rarity: (a: Achievement) => number | null | undefined;
};

export function useGameTiers(game: Game, list: Achievement[] | null, catalogOnly = false): GameTiers {
  const on = useCoreMarks() && !catalogOnly;
  const [retro, setRetro] = useState<Map<string, RetroItem> | null>(null);
  const retroGame = isTauri && game.source === "custom" && !!game.emulationPlatform;
  useEffect(() => {
    setRetro(null);
    if (!on || !retroGame || !list?.length) return;
    let live = true;
    void import("@tauri-apps/api/core").then(({ invoke }) => invoke<{ items: RetroItem[] } | null>("plugin:eternal|retro_extras", { id: game.id }))
      .then((extras) => { if (live && extras) setRetro(new Map(extras.items.map((item) => [item.title, item]))); })
      .catch(() => {});
    return () => { live = false; };
  }, [on, retroGame, game.id, list]);
  const rarity = (a: Achievement) => a.rarity ?? retro?.get(a.name)?.rarity;
  return {
    on,
    mastered: on && !!list?.length && list.every((a) => a.unlocked),
    tier: (a) => tierOf({ unlocked: a.unlocked, rarity: rarity(a) }),
    hardcore: (a) => a.unlocked && !!retro?.get(a.name)?.hardcore,
    rarity,
  };
}

/** The row's tier class and colours, on Aster's own row. */
export function tierRowProps(tiers: GameTiers, a: Achievement): { className: string; style?: CSSProperties } {
  if (!tiers.on) return { className: "" };
  const tier = tiers.tier(a);
  return { className: ` core-tier is-${tier}`, style: { "--tier-bar": TIERS[tier].bar, "--stones": STONES_ACROSS } as CSSProperties };
}

/** The tier's pill (and Hardcore) in the row's meta column, plus RetroAchievements' share when Aster shows none. */
export function TierMeta({ tiers, a }: { tiers: GameTiers; a: Achievement }) {
  if (!tiers.on) return null;
  const tier = tiers.tier(a);
  const hardcore = tiers.hardcore(a);
  const extraShare = a.rarity == null ? tiers.rarity(a) : null;
  if (tier === "progress" && !hardcore && extraShare == null) return null;
  return <span className="core-tier-meta">
    <TierPill tier={tier} hardcore={hardcore} />
    {extraShare != null && <span>{t("{percent} of players", { percent: percentText(extraShare) })}</span>}
  </span>;
}

/** Mastered: the six-stone meter and the pill beside the count, once every achievement is unlocked. */
export function MasteredMark({ tiers }: { tiers: GameTiers }) {
  if (!tiers.mastered) return null;
  return <span className="core-tier-mastered"><TierPill tier="mastery" /></span>;
}

export const masteredMeter = (tiers: GameTiers): CSSProperties | undefined =>
  tiers.mastered ? { background: STONES_ACROSS } : undefined;
