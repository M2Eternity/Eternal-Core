// A Steam store game's page (Aster's Details) in Core 1.3.0: every price in one card on the right, and the
// buttons Buy · from <cheapest>, Wishlist and DLC. Hooked into views/Details.tsx (marked `Core:`).
import { useEffect, type ReactNode } from "react";
import { t } from "../../i18n";
import { errorText } from "../../i18n";
import { isStoreItem, toast } from "../../store";
import type { Game } from "../../types";
import { BAG_ICON } from "../../components/Glyph";
import { openSteamStorePage, WISHLIST_ICON } from "../storeActions";
import { useCoreSecrets } from "../coreApi";
import { buyOnSteam, cheapest, loadDlc, loadPrices, openBuy, sourcesLine, useStorePrices, type Offer } from "./data";
import "./storefront.css";

const DLC_ICON = <><path d="M12 3v4M12 17v4M3 12h4M17 12h4" /><circle cx="12" cy="12" r="4.5" /></>;

const isSteamStoreGame = (game: Game | null | undefined): game is Game => !!game && isStoreItem(game) && game.source === "steam" && !!game.steamAppId;

/** Loads the page's prices and DLC, and redraws the page when they come (for the Buy button's price). */
export function useStorePage(game: Game | null | undefined) {
  const steamGame = isSteamStoreGame(game) ? game : null;
  const keys = useCoreSecrets((s) => s.set.filter((name) => name === "itad-key" || name === "ggdeals-key").join());
  useEffect(() => {
    if (!steamGame) return;
    void loadPrices(steamGame, true);
    void loadDlc(steamGame);
  }, [steamGame?.id, keys]); // eslint-disable-line react-hooks/exhaustive-deps
  useStorePrices((s) => (steamGame ? s.prices[steamGame.steamAppId!]?.at ?? 0 : 0));
  useStorePrices((s) => (steamGame ? s.dlc[steamGame.steamAppId!]?.count ?? -1 : -1));
}

type PageAction = { id: string; label: string; icon: ReactNode; primary?: boolean; run: () => void };

/** The store game's buttons: Buy opens the three ways to buy; Wishlist Steam's page in Core; DLC Steam's own store. */
export function coreStoreActions(game: Game): PageAction[] {
  const appid = game.steamAppId!;
  const { prices, dlc } = useStorePrices.getState();
  const low = cheapest(prices[appid]);
  const actions: PageAction[] = [
    { id: "store", label: low ? t("Buy · from {price}", { price: low.price }) : t("Buy"), primary: true, icon: BAG_ICON, run: () => openBuy(game) },
    { id: "wishlist", label: game.tags?.includes("wishlist") ? t("On wishlist") : t("Wishlist"), icon: WISHLIST_ICON,
      run: () => void openSteamStorePage(appid, true).catch((e) => toast(errorText(e), "warn")) },
  ];
  const count = dlc[appid]?.count ?? 0;
  if (count > 0) actions.push({ id: "dlc", label: t("DLC"), icon: DLC_ICON, run: () => void buyOnSteam(game) });
  return actions;
}

function Row({ name, offer, note }: { name: string; offer: Offer | null; note?: string }) {
  if (!offer) return note ? <div className="core-store-row is-quiet"><span>{name}</span><span>{note}</span></div> : null;
  return <div className="core-store-row">
    <span>{name}</span>
    <span className="core-store-row-price">
      {!!offer.cut && <span className="core-store-off">−{offer.cut}%</span>}
      {offer.was && <span className="core-store-was">{offer.was}</span>}
      <strong>{offer.price}</strong>
    </span>
  </div>;
}

/** Every price for the game, right of the page's title. */
export function StorePriceCard({ game }: { game: Game }) {
  const appid = game.steamAppId;
  const prices = useStorePrices((s) => (appid ? s.prices[appid] : undefined));
  const dlc = useStorePrices((s) => (appid ? s.dlc[appid] : undefined));
  const secrets = useCoreSecrets((s) => s.set);
  if (!isSteamStoreGame(game) || game.price === "Free") return null;
  const itad = secrets.includes("itad-key"), gg = secrets.includes("ggdeals-key");
  // 1.4.0: the same words as Buy. The cheapest store is an official shop that sells Steam keys; a key site's price
  // includes Core's fee estimate.
  const storeName = prices?.store ? t("Cheapest • {shop}", { shop: prices.store.shop }) : t("Cheapest store");
  const keyName = prices?.keys && prices.keys.shop !== "gg.deals" ? t("Key Site • {site}", { site: prices.keys.shop }) : t("Key site · via gg.deals");
  const steam = prices?.steam ?? (game.price ? { shop: "Steam", price: game.price, amount: null, cut: game.discount ?? 0, source: "steam" as const } : null);
  const line = sourcesLine(prices);
  return (
    <aside className="core-store-card" aria-label={t("Prices")}>
      <div className="core-store-card-head">{t("Prices")}</div>
      <Row name="Steam" offer={steam} />
      <Row name={storeName} offer={prices?.store ?? null} note={!itad && !gg ? t("Add a key in Settings › Accounts") : prices ? t("None found") : t("Reading…")} />
      <Row name={keyName} offer={prices?.keys ?? null} note={!gg ? t("Needs a gg.deals key") : prices && !prices.reading ? t("None found") : t("Reading…")} />
      {prices?.keys?.fees && <div className="core-store-row is-quiet is-small"><span>{t("Key-site fees, estimated")}</span><span>{prices.keys.fees}</span></div>}
      {prices?.lowest && <div className="core-store-row is-quiet is-small"><span>{t("Lowest ever")}</span><span>{prices.lowest}</span></div>}
      {prices?.lowestKeys && <div className="core-store-row is-quiet is-small"><span>{t("Lowest ever on a key site")}</span><span>{prices.lowestKeys}</span></div>}
      {dlc && dlc.count > 0 && <>
        <div className="core-store-rule" />
        <div className="core-store-row is-small"><span className="core-store-muted">{t("DLC")}</span>
          <span>{dlc.count === 1 ? t("1 available") : t("{n} available", { n: dlc.count })}</span></div>
        {dlc.allDlc && <div className="core-store-row is-small"><span><span className="core-store-badge is-dlc">{t("All DLC")}</span></span>
          <span>{[dlc.allDlc.name, dlc.allDlc.price, dlc.allDlc.cut ? `−${dlc.allDlc.cut}%` : null].filter(Boolean).join(" · ")}</span></div>}
      </>}
      {line && <div className="core-store-source">{line}</div>}
      {prices?.problems.length ? <div className="core-store-source">{prices.problems[0]}</div> : null}
    </aside>
  );
}
