// Buy (Core 1.3.0, the signed-off Buy board): three ways to buy a Steam store game, each with its price in
// crimson: the cheapest store, Steam itself, a key site. Each opens the seller's own page, where Vonn pays:
// Steam's store in Big Picture, the shops in an Edge app window (src-tauri/src/eternal/buy.rs). After a key
// site's window closes, Core offers Steam's "Activate a product". Mounted once by CoreViews.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useHints, type Hint } from "../../components/Hints";
import { t } from "../../i18n";
import { Layer, useInput } from "../../input";
import { useCoreSecrets } from "../coreApi";
import { activateOnSteam, buyAtShop, buyOnSteam, sourcesLine, useBuy, useStorePrices, watchBuyReturns, type Offer } from "./data";
import "./storefront.css";

type Choice = { id: "store" | "steam" | "keys"; name: string; sub: string; offer: Offer | null; missing?: string };

function FocusLine() {
  return <span className="core-store-line" aria-hidden="true" />;
}

export function CoreBuy({ active }: { active: boolean }) {
  useEffect(() => { watchBuyReturns(); }, []);
  const game = useBuy((s) => s.game);
  const activate = useBuy((s) => s.activate);
  if (game) return <BuySheet key={game.id} active={active} />;
  if (activate) return <ActivatePrompt active={active} />;
  return null;
}

function BuySheet({ active }: { active: boolean }) {
  const game = useBuy((s) => s.game)!;
  const appid = game.steamAppId!;
  const prices = useStorePrices((s) => s.prices[appid]);
  const loading = useStorePrices((s) => !!s.loading[appid]);
  const secrets = useCoreSecrets((s) => s.set);
  const itad = secrets.includes("itad-key"), gg = secrets.includes("ggdeals-key");

  const steamOffer: Offer | null = prices?.steam ?? (game.price && game.price !== "Free" ? { shop: "Steam", price: game.price, amount: null, source: "steam" } : null);
  const store = prices?.store ?? null;
  const storeIsCheaper = !!store && store.amount != null && (steamOffer?.amount == null || store.amount < steamOffer.amount);
  const choices: Choice[] = [
    {
      id: "store",
      name: store ? (store.source === "itad" ? (storeIsCheaper ? t("Cheapest store · {shop}", { shop: store.shop }) : t("Other store · {shop}", { shop: store.shop })) : t("Cheapest store · via gg.deals")) : t("Cheapest store"),
      sub: store?.source === "itad"
        ? t("An official Steam key. {shop}'s page opens in Edge; you pay there, and the key goes into Steam.", { shop: store.shop })
        : t("The cheapest official store gg.deals found. Its list opens in Edge; you pay on the store's own site."),
      offer: store,
      missing: !itad && !gg ? t("Add an IsThereAnyDeal or gg.deals key in Settings › Accounts") : loading ? t("Reading prices…") : t("No other store sells it right now"),
    },
    {
      id: "steam",
      name: "Steam",
      sub: t("Steam's own checkout in Big Picture, with your saved payment. The game is in your library the moment you pay."),
      offer: steamOffer,
      missing: t("Steam has no price for it here"),
    },
    {
      id: "keys",
      name: t("Key site · via gg.deals"),
      sub: t("A Steam key from a reseller. Cheapest, but sellers vary and refunds go through the site, not Steam. gg.deals lists the sites; pick one and pay there."),
      offer: prices?.keys ?? null,
      missing: !gg ? t("Add a gg.deals key in Settings › Accounts") : loading ? t("Reading prices…") : t("No key site sells it right now"),
    },
  ];
  const usable = choices.map((choice, n) => (choice.offer ? n : -1)).filter((n) => n >= 0);
  const cheapestAt = usable.slice().sort((a, b) => (choices[a].offer!.amount ?? Infinity) - (choices[b].offer!.amount ?? Infinity))[0];
  const [focus, setFocus] = useState<number | null>(null);
  const at = focus != null && usable.includes(focus) ? focus : cheapestAt ?? 1;

  const close = () => useBuy.setState({ game: null });
  const choose = (n: number) => {
    const choice = choices[n];
    if (!choice?.offer) return;
    if (choice.id === "steam") void buyOnSteam(game);
    else void buyAtShop(game, choice.id);
  };
  useInput((action) => {
    switch (action) {
      case "b": return close();
      case "a": return choose(at);
      case "up": case "down": {
        const i = usable.indexOf(at);
        const next = usable[i + (action === "up" ? -1 : 1)];
        return next === undefined ? "edge" : setFocus(next);
      }
      default: return action === "left" || action === "right" ? "edge" : undefined;
    }
  }, Layer.modal, active);
  const hints: Hint[] = usable.length ? [["a", "Choose"], ["b", "Back"]] : [["b", "Back"]];
  useHints(hints, Layer.modal, active);

  const line = sourcesLine(prices);
  return createPortal(<>
    <div className="core-buy-dim" aria-hidden="true" onClick={close} />
    <div className="core-buy" role="dialog" aria-modal="true" aria-label={t("Buy")}>
      <div className="core-buy-head">
        <div className="core-store-muted">{t("Buy")}</div>
        <h2>{game.name}</h2>
      </div>
      {choices.map((choice, n) => (
        <div key={choice.id} className={`core-buy-option${n === at && choice.offer ? " is-focused" : ""}${choice.offer ? "" : " is-missing"}`}
          role="button" aria-disabled={!choice.offer} onClick={() => (n === at ? choose(n) : choice.offer && setFocus(n))}>
          <span className="core-buy-num">{n + 1}</span>
          <div>
            <div className="core-buy-name">{choice.name}</div>
            <div className="core-buy-sub">{choice.offer ? choice.sub : choice.missing}</div>
          </div>
          <span className="core-buy-price">{choice.offer?.price ?? "—"}</span>
          {n === at && choice.offer && <FocusLine />}
        </div>
      ))}
      <div className="core-buy-foot">{[line, t("You pay on the store's own page; Core never handles your card.")].filter(Boolean).join(" ")}</div>
    </div>
  </>, document.body);
}

function ActivatePrompt({ active }: { active: boolean }) {
  const game = useBuy((s) => s.activate)!;
  const [at, setAt] = useState(0);
  const close = () => useBuy.setState({ activate: null });
  useInput((action) => {
    switch (action) {
      case "b": return close();
      case "a": return at === 0 ? void activateOnSteam() : close();
      case "left": case "right": return setAt(action === "left" ? 0 : 1);
      default: return action === "up" || action === "down" ? "edge" : undefined;
    }
  }, Layer.modal, active);
  useHints([["a", "Select"], ["b", "Not now"]], Layer.modal, active);
  return createPortal(<>
    <div className="core-buy-dim" aria-hidden="true" onClick={close} />
    <div className="core-buy is-small" role="dialog" aria-modal="true" aria-label={t("Activate a product")}>
      <div className="core-buy-head">
        <div className="core-store-muted">{game.name}</div>
        <h2>{t("Got a key? Steam can take it from here.")}</h2>
      </div>
      <p className="core-buy-sub">{t("Steam's Activate a product adds a key you bought to your library. Paste or type it there.")}</p>
      <div className="core-buy-buttons">
        <button type="button" className={`core-buy-button${at === 0 ? " is-focused" : ""}`} onClick={() => void activateOnSteam()}>
          {t("Activate on Steam")}{at === 0 && <FocusLine />}
        </button>
        <button type="button" className={`core-buy-button${at === 1 ? " is-focused" : ""}`} onClick={close}>
          {t("Not now")}{at === 1 && <FocusLine />}
        </button>
      </div>
    </div>
  </>, document.body);
}
