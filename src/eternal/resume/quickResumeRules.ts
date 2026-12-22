// Core 2.4.0: the Quick Resume page's small rules (QuickResumePage.tsx) and the last-screenshot pick (lastShot.ts). A leaf
// with no imports, so node's runner reads it as it is (quickResumeRules.test.mjs).

type Shot = { kind: string; gameId?: string | null; at: number };

/** The newest screenshot (not a clip) of this game, or null. */
export function lastScreenshotOf<T extends Shot>(list: readonly T[] | null, gameId: string | null | undefined): T | null {
  if (!list || !gameId) return null;
  let best: T | null = null;
  for (const item of list) if (item.kind === "screenshot" && item.gameId === gameId && (!best || item.at > best.at)) best = item;
  return best;
}

/** The page's grid: `games` tiles, then Close all as the last place while there are any. Four to a line. */
export const PER_LINE = 4;
export function gridStep(at: number, count: number, move: "up" | "down" | "left" | "right"): number {
  const places = count ? count + 1 : 0;
  if (!places) return 0;
  const line = Math.floor(at / PER_LINE);
  const lines = Math.ceil(places / PER_LINE);
  switch (move) {
    case "left": return at % PER_LINE > 0 ? at - 1 : at;
    case "right": return at % PER_LINE < PER_LINE - 1 && at + 1 < places ? at + 1 : at;
    case "up": return line > 0 ? at - PER_LINE : at;
    case "down": return line < lines - 1 ? Math.min(places - 1, at + PER_LINE) : at;
  }
}

/** "18.2 GB" of memory held, as the widget words it. */
export function heldText(bytes: number): string {
  if (!(bytes > 0)) return "";
  const gb = bytes / 1024 ** 3;
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

/** The suspended games, newest first (the one you left last leads, as on Xbox). */
export function newestFirst<T extends { suspendedAt: number }>(games: readonly T[]): T[] {
  return [...games].sort((a, b) => b.suspendedAt - a.suspendedAt);
}
