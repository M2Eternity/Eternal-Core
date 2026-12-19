// Core Legacy's five-tier rarity ladder (settled 9 Dec 2026, docs/eternal/MARK-V-ACHIEVEMENTS.md in Eternal-Core):
// In progress (platinum), Standard (crimson, over 25% of players), Rare (gold, 5 to 25%), Ultra rare (under 5%:
// crimson-to-gold bar and hairline, ✦ ULTRA RARE) and Mastery (a game at 100%: six-stone bar, ✦ MASTERED).
// RetroAchievements hardcore unlocks add gold trim and a HARDCORE badge.
import type { CSSProperties, ReactNode } from "react";
import { locale, t } from "../../i18n";

export type Tier = "progress" | "standard" | "rare" | "ultra" | "mastery";

export const STONES = ["#38BDF8", "#B44CFF", "#E0314A", "#FF8A1F", "#F5C451", "#34D399"];
const STONES_DOWN = `linear-gradient(180deg, ${STONES.join(", ")})`;
const STONES_ACROSS = `linear-gradient(90deg, ${STONES.join(", ")})`;

export const TIERS: Record<Tier, { name: string; color: string; bar: string; swatch: string }> = {
  progress: { name: "In progress", color: "#CBD5E1", bar: "#CBD5E1", swatch: "#CBD5E1" },
  standard: { name: "Standard", color: "#E0314A", bar: "#E0314A", swatch: "#E0314A" },
  rare: { name: "Rare", color: "#F5C451", bar: "#F5C451", swatch: "#F5C451" },
  ultra: { name: "Ultra rare", color: "#F5C451", bar: "linear-gradient(180deg, #E0314A, #F5C451)", swatch: "linear-gradient(135deg, #E0314A, #F5C451)" },
  mastery: { name: "Mastered", color: "#F5C451", bar: STONES_DOWN, swatch: `linear-gradient(135deg, ${STONES.join(", ")})` },
};

/** An achievement's tier. Locked: In progress. Unlocked with no share of players on record: Standard. */
export function tierOf(achievement: { unlocked: boolean; rarity?: number | null }): Tier {
  if (!achievement.unlocked) return "progress";
  const rarity = achievement.rarity;
  if (rarity == null || !Number.isFinite(rarity)) return "standard";
  if (rarity > 25) return "standard";
  if (rarity >= 5) return "rare";
  return "ultra";
}

export const percentText = (rarity: number | null | undefined) =>
  rarity == null ? "" : `${rarity.toLocaleString(locale(), { maximumFractionDigits: rarity < 10 ? 1 : 0 })}%`;

const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinejoin: "round", strokeLinecap: "round" } as const;

export function TierEmblem({ tier, size = 28 }: { tier: Tier; size?: number }) {
  const box = { width: size, height: size, viewBox: "0 0 24 24", "aria-hidden": true } as const;
  switch (tier) {
    case "standard": return <svg {...box} {...stroke}><path d="M12 3 19 6v6c0 4-3 7-7 9-4-2-7-5-7-9V6z" /><path d="M12 8v8M8.5 12h7" /></svg>;
    case "rare": return <svg {...box} {...stroke}><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4" /></svg>;
    case "ultra": return <svg {...box} {...stroke}><path d="M5 7l3 2 4-5 4 5 3-2-1 4H6z" /><path d="m12 12 1.6 3.3 3.6.5-2.6 2.5.6 3.6-3.2-1.7-3.2 1.7.6-3.6-2.6-2.5 3.6-.5z" /></svg>;
    case "mastery": return <svg {...box} {...stroke}><circle cx="12" cy="12" r="8" /><path d="M12 4v3M12 17v3M4 12h3M17 12h3M6.3 6.3l2 2M15.7 15.7l2 2M6.3 17.7l2-2M15.7 8.3l2-2" /></svg>;
    default: return <svg {...box}><circle cx="12" cy="12" r="9" fill="none" stroke="rgb(203 213 225 / .25)" strokeWidth="3" />
      <circle cx="12" cy="12" r="9" fill="none" stroke="#CBD5E1" strokeWidth="3" strokeDasharray="34 57" transform="rotate(-90 12 12)" strokeLinecap="round" /></svg>;
  }
}

export function TierPill({ tier, hardcore = false }: { tier: Tier; hardcore?: boolean }) {
  return <>
    {tier === "rare" && <span className="core-ach-pill is-rare">{t("RARE")}</span>}
    {tier === "ultra" && <span className="core-ach-pill is-ultra">{t("✦ ULTRA RARE")}</span>}
    {tier === "mastery" && <span className="core-ach-pill is-mastery" style={{ "--stones": STONES_ACROSS } as CSSProperties}>{t("✦ MASTERED")}</span>}
    {hardcore && <span className="core-ach-pill is-hardcore">{t("HARDCORE")}</span>}
  </>;
}

/** One achievement on the ladder: the tier's bar on the left, its emblem (or the achievement's own art), the
 *  names, then the pill and the share of players. */
export function TierRow({ tier, title, sub, rarity, icon, hardcore = false, focused = false, onClick, compact = false }: {
  tier: Tier; title: string; sub: ReactNode; rarity?: number | null; icon?: string | null; hardcore?: boolean; focused?: boolean;
  onClick?: () => void; compact?: boolean;
}) {
  return <div className={`core-ach-row is-${tier}${focused ? " is-focused" : ""}${compact ? " is-compact" : ""}`}
    style={{ "--tier-bar": TIERS[tier].bar, "--tier-color": TIERS[tier].color, "--stones": STONES_ACROSS } as CSSProperties} onClick={onClick}>
    <span className="core-ach-bar" aria-hidden="true" />
    <span className={`core-ach-emblem${hardcore ? " is-hardcore" : ""}`}>
      {icon && tier !== "progress" ? <img src={icon} alt="" loading="lazy" draggable={false} /> : <TierEmblem tier={tier} />}
    </span>
    <span className="core-ach-text"><span className="core-ach-title">{title}</span><span className="core-ach-sub">{sub}</span></span>
    <span className="core-ach-meta"><TierPill tier={tier} hardcore={hardcore} />{rarity != null && tier !== "progress" && <span className="core-ach-pct">{percentText(rarity)}</span>}</span>
    {focused && <span className="core-ach-line" aria-hidden="true" />}
  </div>;
}
