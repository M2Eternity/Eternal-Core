// Core 2.5.0 (the 2.4.0 tour, board T24Store): the one Store's rules, pure (no React, no value imports), so node tests
// load them as they are. Which stores turn on L2/R2 and in what order, each store's sections, the deal carousel's picks,
// the store page's stat row, what Buy says, Xbox's Owned/Played mark, and which tiles are on screen for DLC lookups.

// ---- The stores and their sections -------------------------------------------------------------------------------------

export type StoreId = "steam" | "xbox" | "epic" | "gog";

/** L2/R2 turn Steam → Xbox (with Game Pass) → Epic → GOG. EA app, Battle.net and Ubisoft have no public list Core can
 *  read; Amazon and itch no store feed. Their games stay in Library › Other stores. */
export const STORES: readonly StoreId[] = ["steam", "xbox", "epic", "gog"];

export const STORE_NAMES: Record<StoreId, string> = { steam: "Steam", xbox: "Xbox", epic: "Epic Games", gog: "GOG" };

export type SectionId =
  | "featured" | "deals" | "new" | "top" | "wishlist" | "categories"      // Steam
  | "gamepass"                                                             // Xbox (Featured and Deals shared)
  | "free" | "notOnSteam"                                                  // Epic (New and Deals shared)
  | "best";                                                                // GOG

export const SECTIONS: Record<StoreId, readonly { id: SectionId; label: string }[]> = {
  steam: [
    { id: "featured", label: "Featured" }, { id: "deals", label: "Deals" }, { id: "new", label: "New and trending" },
    { id: "top", label: "Top sellers" }, { id: "wishlist", label: "Wishlist" }, { id: "categories", label: "Categories" },
  ],
  xbox: [{ id: "featured", label: "Featured" }, { id: "gamepass", label: "Game Pass" }, { id: "deals", label: "Deals" }],
  epic: [{ id: "free", label: "Free this week" }, { id: "notOnSteam", label: "Not on Steam" }, { id: "new", label: "New" }, { id: "deals", label: "Deals" }],
  gog: [{ id: "best", label: "Best sellers" }, { id: "deals", label: "Deals" }, { id: "notOnSteam", label: "Not on Steam" }],
};

/** The next store on L2 (-1) or R2 (1), round the four; the store itself when the list is one long. */
export function turnStore(current: StoreId, side: number, stores: readonly StoreId[] = STORES): StoreId {
  const at = Math.max(0, stores.indexOf(current));
  const next = (at + (side < 0 ? -1 : 1) + stores.length) % stores.length;
  return stores[next] ?? current;
}

/** A store remembered from before (the page opens on the last one used); anything else is Steam. */
export function storeOr(value: unknown): StoreId {
  return typeof value === "string" && (STORES as readonly string[]).includes(value) ? value as StoreId : "steam";
}

/** A section remembered for a store, if that store has it; else its first. */
export function sectionOr(store: StoreId, value: unknown): SectionId {
  const sections = SECTIONS[store];
  return sections.find((entry) => entry.id === value)?.id ?? sections[0].id;
}

/** The log line on each change: "store: showing steam/featured (40 games)". */
export function showingLine(store: StoreId, section: SectionId, games?: number): string {
  return `[core] store: showing ${store}/${section}${games != null ? ` (${games} games)` : ""}`;
}

// ---- Deal of the day: a carousel of up to five --------------------------------------------------------------------------

export const DEAL_SLIDES = 5;
/** The carousel turns by itself every 8 s, only while focus is on a shelf below it. */
export const DEAL_TURN_MS = 8_000;

export type DealCandidate = { id: string; discount?: number | null; score?: number | null; owned?: boolean };

/** Steam's five: wishlist deals first (biggest cut first), then Steam's deals rated 7 or better (biggest cut first), owned
 *  games left out, each game once. */
export function steamDealPicks<T extends DealCandidate>(wishlist: readonly T[], deals: readonly T[], most = DEAL_SLIDES): T[] {
  const byCut = (a: T, b: T) => (b.discount ?? 0) - (a.discount ?? 0);
  const wished = wishlist.filter((game) => (game.discount ?? 0) > 0 && !game.owned).sort(byCut);
  const rated = deals.filter((game) => (game.discount ?? 0) > 0 && (game.score ?? 0) >= 7 && !game.owned).sort(byCut);
  const out: T[] = [];
  for (const game of [...wished, ...rated]) {
    if (out.length >= most) break;
    if (!out.some((kept) => kept.id === game.id)) out.push(game);
  }
  // Nothing on sale that's well rated: Steam's own first deals, so the hero is never empty.
  if (!out.length) for (const game of deals) { if (out.length >= most) break; if (!game.owned) out.push(game); }
  return out;
}

/** Interleaves lists (Game Pass arrivals and deals on Xbox), each game once, up to `most`. */
export function interleave<T extends { id: string }>(lists: readonly (readonly T[])[], most = DEAL_SLIDES): T[] {
  const out: T[] = [];
  for (let round = 0; out.length < most && lists.some((list) => list.length > round); round++) {
    for (const list of lists) {
      const item = list[round];
      if (item && out.length < most && !out.some((kept) => kept.id === item.id)) out.push(item);
    }
  }
  return out;
}

/** The slide after a step left or right, held at the ends (no wrap with the D-pad). */
export function stepSlide(at: number, side: number, count: number): number | null {
  const next = at + side;
  return next < 0 || next >= count ? null : next;
}

/** The slide the 8 s turn shows next: round the five. */
export function autoSlide(at: number, count: number): number {
  return count ? (at + 1) % count : 0;
}

// ---- The store page's stat row (board T24StoreGame) ---------------------------------------------------------------------

export type StatCell = { value: string; label: string };

export type StatInput = {
  steam?: { price: string; amount: number | null; cut?: number } | null;
  cheapest?: { price: string; amount: number | null; shop: string; keyShop?: boolean } | null;
  /** The lowest price ever, and how far today's Steam price is below its usual one. */
  lowest?: string | null;
  lowestCut?: number | null;
  dlc?: number;
  hours?: number | null;
  userScore?: number | null;
  free?: boolean;
};

/** "$19.99 Steam | $14.49 cheapest, key shop | −27% lowest ever | 11 h to beat": the cheapest only when it beats Steam,
 *  DLC only when there is some, five cells at most. */
export function storeStatCells(input: StatInput): StatCell[] {
  const cells: StatCell[] = [];
  if (input.free) cells.push({ value: "Free", label: "Steam" });
  else if (input.steam) cells.push({ value: input.steam.price, label: input.steam.cut ? `Steam · −${input.steam.cut}%` : "Steam" });
  const steamAmount = input.steam?.amount ?? null;
  const cheapest = input.cheapest;
  if (!input.free && cheapest && cheapest.amount != null && (steamAmount == null || cheapest.amount < steamAmount - 0.004)) {
    cells.push({ value: cheapest.price, label: cheapest.keyShop ? "Cheapest, key shop" : `Cheapest, ${cheapest.shop}` });
  }
  if (!input.free && input.lowestCut && input.lowestCut > 0) cells.push({ value: `−${input.lowestCut}%`, label: "Lowest ever" });
  else if (!input.free && input.lowest) cells.push({ value: input.lowest, label: "Lowest ever" });
  if (input.dlc && input.dlc > 0) cells.push({ value: String(input.dlc), label: "DLC" });
  if (input.hours && input.hours > 0) cells.push({ value: `${Math.round(input.hours)} h`, label: "To beat" });
  if (input.userScore != null) cells.push({ value: String(input.userScore), label: "User score" });
  return cells.slice(0, 5);
}

// ---- Buy and Get --------------------------------------------------------------------------------------------------------

export type StoreAction = "buy" | "get";

/** A free Steam game says Get (Steam's "Add to library" in Core's window); anything with a price says Buy. */
export function storeActionFor(game: { price?: string | null }): StoreAction {
  return game.price === "Free" ? "get" : "buy";
}

/** The Buy sheet's promise (2.5.0): Core no longer bounces him back, so it promises only what it does. */
export const STEAM_SHEET_LINE = "Pay on Steam's page. Core adds it and starts the download.";
export const STEAM_GET_LINE = "Add it on Steam's page. Core starts the download.";

// ---- After buying -------------------------------------------------------------------------------------------------------

/** How often Core reads the owned list while the store window is open, and how long it keeps reading after it closes. */
export const OWNED_EVERY_MS = 10_000;
export const OWNED_AFTER_CLOSE_MS = 10 * 60_000;
/** A purchase whose window never closed stops being watched after this. */
export const OWNED_OPEN_MOST_MS = 60 * 60_000;

/** Whether a watch is over: only time ends it. A read that failed or timed out is "can't tell", never "gone". */
export function watchOver(now: number, since: number, closedAt: number | null): boolean {
  return closedAt != null ? now - closedAt > OWNED_AFTER_CLOSE_MS : now - since > OWNED_OPEN_MOST_MS;
}

// ---- Xbox: Owned only when bought ---------------------------------------------------------------------------------------

/** History alone doesn't prove a purchase (80 of his Xbox games are history-only): Owned only when the Store says bought
 *  or the library has it; a played game the Store doesn't vouch for reads Played. */
export function xboxMark(input: { inLibrary: boolean; storeSays?: string | null; played: boolean }): "Owned" | "Played" | null {
  if (input.inLibrary || input.storeSays === "owned") return "Owned";
  return input.played ? "Played" : null;
}

// ---- DLC lookups only for tiles on screen -------------------------------------------------------------------------------

export const DLC_LOOKUP_WAIT_MS = 500;

/** The tiles of a rail worth asking about: the focused one and the few either side that fit on the screen. */
export function onScreen(length: number, focus: number, shown = 6): [number, number] {
  if (length <= 0) return [0, 0];
  const start = Math.max(0, Math.min(focus - 1, length - shown));
  return [start, Math.min(length, start + shown)];
}
