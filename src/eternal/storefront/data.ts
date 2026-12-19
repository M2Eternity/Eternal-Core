// Core's Steam storefront (Core 1.3.0): prices, DLC, the facts each store game carries as tags (reviews, Steam
// Deck, the price before the discount; src-tauri/src/eternal/store.rs) and the Buy sheet's state.
// Rust side: src-tauri/src/eternal/storefront.rs (prices, DLC, sorted lists) and buy.rs (the three ways to buy).
import { create } from "zustand";
import { api } from "../../api";
import { errorText, locale, steamLanguage, t } from "../../i18n";
import { toast, useStore } from "../../store";
import type { Game, StorePage } from "../../types";
import { core, refreshCoreSecrets, useCoreSecrets } from "../coreApi";

// ---- Facts on a store game -------------------------------------------------------------------------

/** A price as a number, from Steam's text in the player's currency ("$7.49", "7,49€", "1.299,00 ₽", "¥ 1,980"). */
export function priceAmount(text: string | null | undefined): number | null {
  if (!text) return null;
  const digits = text.replace(/[^\d.,]/g, "");
  if (!/\d/.test(digits)) return null;
  const at = Math.max(digits.lastIndexOf("."), digits.lastIndexOf(","));
  // A separator followed by exactly two digits is the decimal point; otherwise it groups thousands.
  const hasDecimals = at >= 0 && digits.length - at - 1 === 2;
  const whole = (hasDecimals ? digits.slice(0, at) : digits).replace(/[.,]/g, "");
  const cents = hasDecimals ? digits.slice(at + 1) : "0";
  const value = Number(`${whole}.${cents}`);
  return Number.isFinite(value) ? value : null;
}

/** The currency's sign as Steam writes it in a price ("$", "€", "£"…), for "Under $20". */
export function currencySign(text: string | null | undefined): string {
  return (text ?? "").replace(/[\d.,\s]/g, "").trim() || "$";
}

const tagValue = (game: Game, prefix: string) => game.tags?.find((tag) => tag.startsWith(prefix))?.slice(prefix.length) ?? null;

export type Reviews = { score: number; percent: number; label: string };
export function reviewsOf(game: Game): Reviews | null {
  const value = tagValue(game, "review:");
  if (!value) return null;
  const [score, percent, ...label] = value.split(":");
  return { score: Number(score) || 0, percent: Number(percent) || 0, label: label.join(":") };
}

/** Steam Deck: 3 verified, 2 playable, 1 unsupported. */
export const deckOf = (game: Game) => Number(tagValue(game, "deck:")) || 0;
/** Steam's price before the discount, in the player's currency. */
export const wasOf = (game: Game) => (game.discount ? tagValue(game, "was:") : null);
export const isFree = (game: Game) => game.price === "Free";

/** Steam's header art (460×215), the landscape capsule the storefront shows. */
export function capsuleArt(game: Game): string[] {
  const id = game.steamAppId;
  return [...(game.art.icon ?? []), ...(id ? [`https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${id}/header.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg`] : [])];
}

/** Wide key art for the deal of the day. */
export function heroArt(game: Game): string[] {
  const id = game.steamAppId;
  return [...(game.art.hero ?? []), ...(id ? [`https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${id}/library_hero.jpg`] : []), ...capsuleArt(game)];
}

// ---- Prices -----------------------------------------------------------------------------------------

type ItadDeal = { shop: string; price: string; regular?: string | null; cut: number; amount: number };
type ItadPrices = { best?: ItadDeal | null; steam?: ItadDeal | null; lowest?: string | null; store?: ItadDeal | null };
type GgPrices = { retail?: string | null; retailAmount?: number | null; keys?: string | null; keysAmount?: number | null; lowestRetail?: string | null; lowestKeys?: string | null };
type AllPrices = { itad: ItadPrices | null; ggdeals: GgPrices | null; problems: string[] };

/** One way to buy: who sells it, what it costs now, and what it cost before. */
export type Offer = { shop: string; price: string; amount: number | null; was?: string | null; cut?: number; source: "steam" | "itad" | "ggdeals" };

export type GamePrices = {
  at: number;
  steam: Offer | null;
  /** The cheapest shop other than Steam (official stores). */
  store: Offer | null;
  /** The cheapest key site (gg.deals). */
  keys: Offer | null;
  lowest: string | null;
  lowestKeys: string | null;
  /** The services that answered, for "Prices from …". */
  sources: string[];
  problems: string[];
};

export type DlcInfo = { count: number; allDlc?: { name: string; price?: string | null; cut: number } | null };

type PriceState = {
  prices: Record<number, GamePrices>;
  dlc: Record<number, DlcInfo>;
  loading: Record<number, boolean>;
};
export const useStorePrices = create<PriceState>(() => ({ prices: {}, dlc: {}, loading: {} }));

const country = () => (locale().split("-")[1] ?? navigator.language.split("-")[1] ?? "US").toUpperCase();
const KEEP_MS = 30 * 60_000;

function combine(game: Game, found: AllPrices): GamePrices {
  const steamText = game.price && !isFree(game) ? game.price : found.itad?.steam?.price ?? null;
  const steam: Offer | null = steamText ? { shop: "Steam", price: steamText, amount: priceAmount(steamText), was: wasOf(game), cut: game.discount ?? 0, source: "steam" } : null;
  const itadStore = found.itad?.store;
  const gg = found.ggdeals;
  let store: Offer | null = itadStore ? { shop: itadStore.shop, price: itadStore.price, amount: itadStore.amount, was: itadStore.cut ? itadStore.regular : null, cut: itadStore.cut, source: "itad" } : null;
  if (!store && gg?.retail) store = { shop: "gg.deals", price: gg.retail, amount: gg.retailAmount ?? priceAmount(gg.retail), source: "ggdeals" };
  const keys: Offer | null = gg?.keys ? { shop: "gg.deals", price: gg.keys, amount: gg.keysAmount ?? priceAmount(gg.keys), source: "ggdeals" } : null;
  const sources = [found.itad && "IsThereAnyDeal", gg && "gg.deals"].filter(Boolean) as string[];
  return { at: Date.now(), steam, store, keys, lowest: found.itad?.lowest ?? gg?.lowestRetail ?? null, lowestKeys: gg?.lowestKeys ?? null, sources, problems: found.problems ?? [] };
}

/** Every price for a store game (Steam's own, plus IsThereAnyDeal and gg.deals with their keys), kept 30 minutes. */
export async function loadPrices(game: Game, force = false) {
  const appid = game.steamAppId;
  if (!appid) return;
  const state = useStorePrices.getState();
  const kept = state.prices[appid];
  if (state.loading[appid] || (!force && kept && Date.now() - kept.at < KEEP_MS)) return;
  useStorePrices.setState((s) => ({ loading: { ...s.loading, [appid]: true } }));
  // Which keys are set is read once per run (it used to wait for Settings to open, so prices didn't show until then).
  if (!useCoreSecrets.getState().loaded) await refreshCoreSecrets();
  const secrets = useCoreSecrets.getState().set;
  const anyKey = secrets.includes("itad-key") || secrets.includes("ggdeals-key");
  try {
    const found = anyKey ? await core<AllPrices>("store_prices", { appid, country: country() }) : { itad: null, ggdeals: null, problems: [] };
    useStorePrices.setState((s) => ({ prices: { ...s.prices, [appid]: combine(game, found) } }));
  } catch (error) {
    console.warn("[core] store prices", error);
    useStorePrices.setState((s) => ({ prices: { ...s.prices, [appid]: combine(game, { itad: null, ggdeals: null, problems: [errorText(error)] }) } }));
  } finally {
    useStorePrices.setState((s) => ({ loading: { ...s.loading, [appid]: false } }));
  }
}

/** The game's DLC and whether a package on sale includes all of it. */
export async function loadDlc(game: Game) {
  const appid = game.steamAppId;
  if (!appid || useStorePrices.getState().dlc[appid]) return;
  try {
    const info = await core<DlcInfo>("store_dlc", { appid });
    useStorePrices.setState((s) => ({ dlc: { ...s.dlc, [appid]: info } }));
  } catch (error) {
    console.warn("[core] store dlc", error);
  }
}

/** The cheapest of the three offers, for "Buy · from $31.20". */
export function cheapest(prices: GamePrices | undefined): Offer | null {
  if (!prices) return null;
  return [prices.steam, prices.store, prices.keys].filter((offer): offer is Offer => !!offer && offer.amount != null)
    .sort((a, b) => a.amount! - b.amount!)[0] ?? null;
}

export function sourcesLine(prices: GamePrices | undefined): string | null {
  if (!prices?.sources.length) return null;
  const minutes = Math.max(0, Math.round((Date.now() - prices.at) / 60_000));
  const when = minutes < 1 ? t("just now") : minutes === 1 ? t("a minute ago") : t("{n} minutes ago", { n: minutes });
  return t("Prices from {sources}, read {when}.", { sources: prices.sources.join(t(" and ")), when });
}

// ---- Sorted lists -----------------------------------------------------------------------------------

export type SortId = "discount" | "price" | "reviews" | "newest" | "name";
export type Filters = { hideOwned: boolean; deck: boolean; under20: boolean };

/** A page of a store list, in Steam's own sort where Steam has one (discount is sorted here). */
export async function sortedPage(list: string, tag: number | null, start: number, sort: SortId, deck: boolean): Promise<StorePage> {
  const page = await core<StorePage>("store_list", { list, tag, start, sort, deck, language: steamLanguage() });
  useStore.setState((s) => ({ storeGames: { ...s.storeGames, ...Object.fromEntries(page.games.map((g) => [g.id, g])) } }));
  return page;
}

export function sortGames(games: Game[], sort: SortId): Game[] {
  const list = [...games];
  const amount = (g: Game) => (isFree(g) ? 0 : priceAmount(g.price) ?? Number.POSITIVE_INFINITY);
  switch (sort) {
    case "discount": return list.sort((a, b) => (b.discount ?? 0) - (a.discount ?? 0));
    case "price": return list.sort((a, b) => amount(a) - amount(b));
    case "reviews": return list.sort((a, b) => (reviewsOf(b)?.score ?? 0) - (reviewsOf(a)?.score ?? 0) || (reviewsOf(b)?.percent ?? 0) - (reviewsOf(a)?.percent ?? 0));
    case "newest": return list.sort((a, b) => (b.releaseDate ?? "").localeCompare(a.releaseDate ?? ""));
    case "name": return list.sort((a, b) => a.name.localeCompare(b.name, locale()));
  }
}

export function filterGames(games: Game[], filters: Filters, owned: Set<string>): Game[] {
  return games.filter((g) => (!filters.hideOwned || !owned.has(g.id))
    && (!filters.deck || deckOf(g) === 3)
    && (!filters.under20 || isFree(g) || (priceAmount(g.price) ?? Infinity) < 20));
}

// ---- Buy ---------------------------------------------------------------------------------------------

type BuyState = {
  /** The game the Buy sheet is open for. */
  game: Game | null;
  /** After a key-site page closes: offer Steam's "Activate a product". */
  activate: Game | null;
};
export const useBuy = create<BuyState>(() => ({ game: null, activate: null }));

export function openBuy(game: Game) {
  if (!game.steamAppId) return;
  void loadPrices(game);
  useBuy.setState({ game });
}

async function run(command: string, args: Record<string, unknown>) {
  try { await core(command, args); }
  catch (error) { toast(errorText(error), "warn"); }
}

export async function buyOnSteam(game: Game) {
  useBuy.setState({ game: null });
  await run("buy_on_steam", { appid: game.steamAppId });
}

/** Which game a key-site page was opened for, until its window closes. */
const keyPages = new Map<string, Game>();

export async function buyAtShop(game: Game, shop: "store" | "keys") {
  useBuy.setState({ game: null });
  if (shop === "keys") keyPages.set(`core-buy:keys:${game.steamAppId}`, game);
  await run("buy_at_shop", { appid: game.steamAppId, shop });
}

export async function activateOnSteam() {
  useBuy.setState({ activate: null });
  await run("steam_activate_product", {});
}

// The Edge window of a key site closed and Core is in front again: offer to activate the key.
let watching = false;
export function watchBuyReturns() {
  if (watching) return;
  watching = true;
  api.on("app-focus-returned", (id) => {
    if (typeof id !== "string") return;
    const game = keyPages.get(id);
    if (!game) return;
    keyPages.delete(id);
    useBuy.setState({ activate: game });
  });
}
