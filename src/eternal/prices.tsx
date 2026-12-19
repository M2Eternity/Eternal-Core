// IsThereAnyDeal prices on a Steam store game's page: the best current deal and the lowest price on
// record, in Aster's own Stat style. Shown once Vonn has entered his free key in Settings › Accounts.
import { useEffect, useState } from "react";
import { t } from "../i18n";
import type { Game } from "../types";
import { Stat } from "../components/Stat";
import { core, useCoreSecrets } from "./coreApi";

type Deal = { shop: string; price: string; regular?: string | null; cut: number };
type Prices = { best?: Deal | null; steam?: Deal | null; lowest?: string | null };

export function StorePrices({ game }: { game: Game }) {
  const keySet = useCoreSecrets((s) => s.set.includes("itad-key"));
  const appid = game.steamAppId;
  const [prices, setPrices] = useState<Prices | null>(null);
  useEffect(() => {
    setPrices(null);
    if (!keySet || !appid) return;
    let live = true;
    void core<Prices | null>("itad_prices", { appid, country: navigator.language.split("-")[1] ?? "US" })
      .then((found) => { if (live) setPrices(found); })
      .catch((error) => console.warn("[core] itad", error));
    return () => { live = false; };
  }, [appid, keySet]);
  const best = prices?.best;
  if (!best && !prices?.lowest) return null;
  return (
    <div className="hero-stats core-prices">
      {best && <Stat value={best.cut > 0 ? `${best.price} (−${best.cut}%)` : best.price}
        label={best.shop === "Steam" ? t("Best price, on Steam") : t("Best price, at {shop}", { shop: best.shop })} />}
      {prices?.steam && best?.shop !== "Steam" && <Stat value={prices.steam.price} label={t("On Steam")} />}
      {prices?.lowest && <Stat value={prices.lowest} label={t("Lowest ever")} />}
    </div>
  );
}
