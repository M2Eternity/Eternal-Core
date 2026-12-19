// A club pick in Vonn's library: the club's title and console against Aster's emulated games (which hold
// Core's RomM downloads too). Ported from Core Legacy's clubMatch.ts: titles are compared after folding
// accents, punctuation, a leading or trailing "The", "&"/"and", roman numerals and ROM tags such as "(USA)"
// or "[!]"; numbers must agree, so "Mega Man" never matches "Mega Man 2".
import type { Game } from "../../types";

const ROMAN: Record<string, string> = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10", xi: "11", xii: "12" };
const TAG = /[([](?:[^)\]]*\b(?:usa|us|europe|eu|japan|jp|jpn|world|en|fr|de|es|it|ja|rev\s*\w+|v\d[\w.]*|beta|proto|demo|hack|unl|translated|t\+\w+|pal|ntsc(?:-[uj])?|[!abcfhopt]|\d{4})\b[^)\]]*)[)\]]/gi;

export function normalizeTitle(value: unknown): string {
  let text = String(value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  text = text.replace(/[™®©]/g, "").replace(/\[[^\]]{0,8}\]/g, " ").replace(/\([a-z]{1,3}\)/g, " ").replace(TAG, " ")
    .replace(/\.(?:sfc|smc|nes|gba|gbc|gb|n64|z64|v64|nds|iso|chd|cue|bin|zip|7z|rvz|pbp)$/i, "");
  text = text.replace(/,\s*the\b(?=\s*(?:[-:(]|$))/g, "");
  text = text.replace(/&/g, " and ").replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  text = text.replace(/^the\s+/, "").replace(/\s+the$/, "");
  return text.split(/\s+/).filter(Boolean).map((word) => ROMAN[word] ?? word).join(" ");
}

const numbers = (text: string) => (text.match(/\d+/g) ?? []).join(",");

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const saved = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = saved;
    }
  }
  return row[b.length];
}

/** 1 = the same title, 0 = a different one. */
export function titleSimilarity(left: unknown, right: unknown): number {
  const a = normalizeTitle(left), b = normalizeTitle(right);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (numbers(a) !== numbers(b)) return 0;
  if (a.replace(/ /g, "") === b.replace(/ /g, "")) return 0.98;
  const longest = Math.max(a.length, b.length);
  if (longest < 6) return 0;
  const ratio = 1 - levenshtein(a, b) / longest;
  return ratio >= 0.9 ? ratio : 0;
}

/** The club's console names and codes as Aster's console ids (src-tauri/src/emulation_catalog.rs). */
const CONSOLES: [RegExp, string][] = [
  [/^(fds|famicom disk)/i, "fds"], [/^(snes|sfc|super nintendo|super famicom)/i, "snes"], [/^(nes|famicom|nintendo entertainment)/i, "nes"],
  [/^(n64|nintendo 64)/i, "n64"], [/^(gc|ngc|gcn|gamecube)/i, "gc"], [/^wii ?u/i, "wiiu"], [/^wii/i, "wii"],
  [/^(gba|game ?boy advance)/i, "gba"], [/^(gbc|game ?boy colou?r)/i, "gbc"], [/^(gb|game ?boy)/i, "gb"],
  [/^(3ds|n3ds|nintendo 3ds)/i, "3ds"], [/^(nds|ds|nintendo ds)/i, "nds"], [/^(switch|nsw)/i, "switch"],
  [/^(ps2|playstation 2)/i, "ps2"], [/^(ps3|playstation 3)/i, "ps3"], [/^(psp|playstation portable)/i, "psp"], [/^(vita|psv)/i, "vita"],
  [/^(ps1|psx|psone|playstation)/i, "ps1"], [/^(sms|master system)/i, "master-system"], [/^(md|genesis|mega ?drive)/i, "mega-drive"],
  [/^(sat|saturn)/i, "saturn"], [/^(dc|dreamcast)/i, "dreamcast"], [/^(xbox ?360|x360)/i, "xbox360"], [/^xbox/i, "xbox"],
  [/^(arcade|mame|fbneo)/i, "arcade"],
];

export function consoleId(value: unknown): string {
  const text = String(value ?? "").replace(/\s*romhack\s*/i, "").trim();
  if (!text) return "";
  for (const [pattern, id] of CONSOLES) if (pattern.test(text)) return id;
  return "";
}

/** The best emulated game for a pick: same console where the pick names one, the closest title. */
export function matchGame(games: Game[], title: string, console?: string | null): Game | null {
  const wanted = consoleId(console);
  let best: { game: Game; score: number } | null = null;
  for (const game of games) {
    if (!game.emulationPlatform || game.hidden) continue;
    if (wanted && game.emulationPlatform !== wanted) continue;
    const score = titleSimilarity(title, game.name);
    if (score && (!best || score > best.score)) best = { game, score };
  }
  return best?.game ?? null;
}
