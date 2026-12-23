// Core 2.5.0 (board T24Store): the one Store's chrome, shared by every store's page.
// - StoreHeader: L2, one store mark with its name, R2, and a dot for each store under it (the Friends boards' header:
//   one mark at a time, dots for the rest). Turning crossfades only the mark (200 ms; at once with Reduce Motion).
// - StorePills: L1, that store's sections as Core's smoked-glass pills, R1 (Aster's ribbon, drawn in the page).
// - DealCarousel: Deal of the day as up to five slides, the one in front framed, its neighbours peeking at the sides,
//   five dots under it. Left and Right move while it has focus; it turns by itself every 8 s only while focus is on a
//   shelf below (the store's page drives `slide`). The art crossfades and the text slides 12 px.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useReducedMotion } from "motion/react";
import { FilterRibbon } from "../../components/FilterRibbon";
import { Glyph, SourceIcon } from "../../components/Glyph";
import { Img } from "../../components/Img";
import { t } from "../../i18n";
import { DEAL_TURN_MS, STORE_NAMES, autoSlide, type SectionId, type StoreId } from "./storeRules";

const storePill = () => ({ "data-core-pill": "" });

function FocusLine() {
  return <span className="core-store-line" aria-hidden="true" />;
}

export function StoreMark({ store }: { store: StoreId }) {
  return <span className="core-shop-mark-icon" aria-hidden="true"><SourceIcon source={store} /></span>;
}

export function StoreHeader({ store, stores }: { store: StoreId; stores: readonly StoreId[] }) {
  const reduced = useReducedMotion();
  // The mark that was shown fades out under the new one (one mark at a time, never side by side for long).
  const [shown, setShown] = useState(store);
  const [leaving, setLeaving] = useState<StoreId | null>(null);
  useEffect(() => {
    if (store === shown) return;
    if (reduced) { setShown(store); return; }
    setLeaving(shown);
    setShown(store);
    const timer = window.setTimeout(() => setLeaving(null), 200);
    return () => window.clearTimeout(timer);
  }, [store]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="core-shop-head" aria-label={t("Store: {name}", { name: STORE_NAMES[store] })}>
    <div className="core-shop-turn">
      <span className="core-shop-trigger" aria-hidden="true"><Glyph b="lt" size={0.9} /></span>
      <span className="core-shop-mark">
        {leaving && <span key={`out-${leaving}`} className="core-shop-mark-face is-leaving"><StoreMark store={leaving} /><span>{STORE_NAMES[leaving]}</span></span>}
        <span key={`in-${shown}`} className={`core-shop-mark-face${leaving ? " is-arriving" : ""}`}><StoreMark store={shown} /><span>{STORE_NAMES[shown]}</span></span>
      </span>
      <span className="core-shop-trigger" aria-hidden="true"><Glyph b="rt" size={0.9} /></span>
    </div>
    <div className="core-shop-dots" aria-hidden="true">
      {stores.map((entry) => <span key={entry} className={entry === store ? "is-on" : undefined} />)}
    </div>
  </div>;
}

export function StorePills({ items, value, onSelect }: { items: readonly { id: SectionId; label: string }[]; value: SectionId; onSelect: (id: SectionId) => void }) {
  return <div className="core-shop-pills">
    <FilterRibbon items={items.map((entry) => ({ id: entry.id, label: t(entry.label) }))} value={value} label={t("Store sections")}
      onSelect={onSelect} buttons={["lb", "rb"]} showAll tabData={storePill} />
  </div>;
}

export type Slide = {
  id: string;
  art: string[];
  title: string;
  /** "Deal of the day · on your wishlist", "Free this week", "New on Game Pass"… */
  kicker: string;
  meta?: string | null;
  price?: ReactNode;
  note?: string | null;
};

/** Turns the carousel every 8 s while `turning` (focus on a shelf below) and the page is in front. */
export function useDealTurn(count: number, turning: boolean, active: boolean): [number, (n: number) => void] {
  const [slide, setSlide] = useState(0);
  const at = Math.min(slide, Math.max(0, count - 1));
  const latest = useRef(at);
  latest.current = at;
  useEffect(() => {
    if (!active || !turning || count < 2) return;
    const timer = window.setInterval(() => setSlide(autoSlide(latest.current, count)), DEAL_TURN_MS);
    return () => window.clearInterval(timer);
  }, [active, turning, count]);
  return [at, setSlide];
}

export function DealCarousel({ slides, at, focused, onOpen, onPick, ring }: {
  slides: readonly Slide[]; at: number; focused: boolean; onOpen: () => void; onPick: (n: number) => void;
  /** Steam's slides keep Steam's white focus; other stores take their own ring (store.css). */
  ring?: "steam" | "store";
}) {
  if (!slides.length) return null;
  return <section className={`core-deal${ring === "store" ? " is-store-ring" : ""}`} aria-roledescription={t("carousel")} aria-label={t("Deal of the day")}>
    <div className="core-store-shelf-head"><h2>{t("Deal of the day")}</h2>
      {slides.length > 1 && <span className="core-store-quiet">{t("{n} deals · left and right · turns every 8 s while you're on a shelf", { n: slides.length })}</span>}</div>
    <div className="core-deal-stage">
      <div className="core-deal-track" style={{ "--deal-at": at } as React.CSSProperties}>
        {slides.map((slide, n) => {
          const front = n === at;
          return <div key={slide.id} className={`core-deal-card${front ? " is-front" : ""}${front && focused ? " is-focused" : ""}`}
            data-ui-click="" aria-hidden={!front} onClick={() => (front ? onOpen() : onPick(n))}>
            <Img srcs={slide.art} className="core-deal-art" lazy={!front} />
            <span className="core-deal-shade" aria-hidden="true" />
            <div key={front ? `text-${slide.id}` : undefined} className="core-deal-text">
              <div className="core-store-kicker">{slides.length > 1 ? t("{kicker} · {n} of {all}", { kicker: slide.kicker, n: n + 1, all: slides.length }) : slide.kicker}</div>
              <h1>{slide.title}</h1>
              {slide.meta && <div className="core-store-muted core-deal-meta">{slide.meta}</div>}
              {slide.price && <div className="core-store-deal-price">{slide.price}</div>}
              {slide.note && <div className="core-store-muted core-deal-note">{slide.note}</div>}
            </div>
            {front && focused && <FocusLine />}
          </div>;
        })}
      </div>
    </div>
    {slides.length > 1 && <div className="core-deal-dots" aria-hidden="true">
      {slides.map((slide, n) => <span key={slide.id} className={n === at ? "is-on" : undefined} />)}
    </div>}
  </section>;
}
