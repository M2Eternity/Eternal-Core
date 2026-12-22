// A new notice drops straight down from under the time and date (Core 2.1.0, Vonn's 2.0.0 tour, board T20Activities):
// 1.4.0's notice card, unchanged (Aster's own banner in the chosen notice theme, components/NoticeToast.tsx), centred on
// the time and date block and just under it. It stays the notice's own time (Settings › Notifications) and folds back up.
// It drops from the same spot on every page Core draws: the top bar's clock, or the Control Center's own clock while the
// Control Center is out (also in its window over a game: it sits in Aster's banner surface, which Toasts moves there). With Activities open, or its page, the
// notice joins the top of that list instead (CoreActivities.tsx). Aster mode and Settings › Notifications › "Notices from
// the clock" off keep Aster's corner banners (components/Toasts.tsx asks coreTakesBanner).
// History: 2.0.0 made the whole top bar glass and hung a 35 rem card from it, right edges only; both are gone.
// 2.4.0 (2.3.0 tour, "Notifications reverted back to poor position", T23Activities): notices are centred on the time and
// date again (2.3.0's right edge undone), 14 px under them; the volume is Core's own slim pill there too, never Aster's
// top-right toast over the time (over a game Aster's overlay keeps it in the corner). With Activities open, the clock
// itself becomes the drop's header (CoreActivities.tsx), and the drop is centred on where it was, kept inside the bar.
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";
import { NoticeToast } from "../../components/NoticeToast";
import { AsterIcon } from "../../components/AsterIcon";
import { t } from "../../i18n";
import { useNotifications, type Notice, type NoticeTheme } from "../../notifications";
import { coreMarksOn, useCoreMarks } from "./marks";
import { eternalSettings } from "../settings";
import { useActivitiesPage } from "../activities/open";
import { centredLeft, dropBox } from "./dropRules";

/** Activities' drop-down says when it's open, so a notice joins its list instead of dropping over it. */
export const useDropState = create<{ activitiesOpen: boolean }>(() => ({ activitiesOpen: false }));

/** The time and date block notices and Activities hang from: the Control Center's own clock while it's out, otherwise the
 *  top bar's. Battery and weather sit in the same block, so the edges are the edges you see. */
export function clockBlock(doc: Document = document): DOMRect | null {
  for (const selector of [".cc-fullscreen .topbar-clock", ".topbar .topbar-clock", ".topbar .shell-clock"]) {
    for (const node of doc.querySelectorAll<HTMLElement>(selector)) {
      if (node.closest("[inert], [aria-hidden='true']")) continue;
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return rect;
    }
  }
  return null;
}

/** Measures the clock and writes where anything under it goes, on the given document's root:
 *  `--core-drop-left` / `--core-drop-width` (2.4.0: the Activities drop, 37.5 rem, centred on the clock and kept inside the
 *  bar's own right margin, so at the usual top right its right edge is the clock's), `--core-drop-top` (14 px under the
 *  clock: notices and the volume pill), `--core-drop-head-top` (the drop itself, 12 px above the clock's top: the clock
 *  becomes its header), `--core-drop-center`, `--core-clock-left`, `--core-clock-width`, `--core-drop-bottom` (above the
 *  hints) and `--core-clock-bottom`. */
export function placeUnderClock(doc: Document = document) {
  const view = doc.defaultView ?? window;
  const root = doc.documentElement;
  const rem = parseFloat(view.getComputedStyle(root).fontSize) || 16;
  const clock = clockBlock(doc);
  const hints = [...doc.querySelectorAll<HTMLElement>(".hintbar")].map((line) => line.getBoundingClientRect())
    .filter((rect) => rect.height > 0 && rect.top > view.innerHeight / 2).sort((a, b) => a.top - b.top)[0];
  const box = dropBox(view.innerWidth, rem, clock && { left: clock.left, right: clock.right, width: clock.width });
  const top = clock ? clock.bottom + .875 * rem : 7 * rem;
  const headTop = clock ? Math.max(8, clock.top - .75 * rem) : 1.5 * rem;
  const bottom = hints ? view.innerHeight - hints.top + 1 * rem : 6.25 * rem;
  root.style.setProperty("--core-drop-left", `${box.left}px`);
  root.style.setProperty("--core-drop-width", `${box.width}px`);
  root.style.setProperty("--core-drop-right", `${Math.max(8, view.innerWidth - box.left - box.width)}px`);
  root.style.setProperty("--core-drop-top", `${top}px`);
  root.style.setProperty("--core-drop-head-top", `${headTop}px`);
  root.style.setProperty("--core-drop-center", `${box.center}px`);
  root.style.setProperty("--core-clock-left", `${clock ? clock.left : box.left}px`);
  root.style.setProperty("--core-clock-width", `${clock ? clock.width : box.width}px`);
  root.style.setProperty("--core-drop-bottom", `${Math.max(8, bottom)}px`);
  root.style.setProperty("--core-clock-bottom", `${clock ? clock.bottom : 4.5 * rem}px`);
}

let mounted = 0;
/** A banner Core shows from the clock instead of Aster's corner: everything but the passing signs (volume, a controller). */
export function coreTakesBanner(banner: Notice) {
  return mounted > 0 && coreMarksOn() && eternalSettings().noticesFromClock && !banner.media?.controller;
}
const isVolume = (banner: Notice) => banner.id === "volume" || !!banner.media?.volume;

type Banner = Notice & { theme: NoticeTheme };

/** Mounted once, inside Aster's banner surface (components/Toasts.tsx), so it is in the window that surface is in. */
export function NoticeDrop() {
  const marks = useCoreMarks();
  const banners = useNotifications((state) => state.banners) as Banner[];
  const activitiesOpen = useDropState((state) => state.activitiesOpen);
  const pageOpen = useActivitiesPage((state) => state.open);
  const reduced = useReducedMotion();
  const [showing, setShowing] = useState<Banner | null>(null);
  const seen = useRef(new Set<string>());
  const card = useRef<HTMLDivElement>(null);
  const suppressed = !marks || activitiesOpen || pageOpen;

  useEffect(() => { mounted += 1; return () => { mounted -= 1; }; }, []);

  // The newest banner Core takes; while Activities or its page is open it is in their list instead.
  useEffect(() => {
    const fresh = banners.filter((banner) => !isVolume(banner) && !seen.current.has(banner.id) && coreTakesBanner(banner));
    fresh.forEach((banner) => seen.current.add(banner.id));
    const latest = fresh.at(-1);
    if (latest && !suppressed) setShowing(latest);
    // Aster takes the banner away when its time is up: the card folds back up with it.
    setShowing((current) => current && !banners.some((banner) => banner.id === current.id) ? null : current);
  }, [banners]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (suppressed) setShowing(null); }, [suppressed]);

  const shown = !!showing && !suppressed;
  // 2.4.0: the volume, under the clock, while Aster keeps its banner up (each change keeps it there).
  const volumeBanner = banners.find((banner) => isVolume(banner) && coreTakesBanner(banner));
  const volume = volumeBanner?.media?.volume;
  const pill = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<Document>(document);
  useLayoutEffect(() => { const owner = card.current?.ownerDocument; if (owner && owner !== doc) setDoc(owner); });
  // 2.4.0 (T23Activities): centred on the time and date again (2.3.0's right edge undone), kept on screen; measured again
  // whenever the card or the window changes size. The volume pill sits on the same centre.
  const pillShown = !!volume && !activitiesOpen && !pageOpen;
  useLayoutEffect(() => {
    if (!shown && !pillShown) return;
    const view = doc.defaultView ?? window;
    const place = () => {
      placeUnderClock(doc);
      const center = parseFloat(doc.documentElement.style.getPropertyValue("--core-drop-center")) || view.innerWidth - 12 * 16;
      for (const node of [card.current, pill.current]) {
        if (!node) continue;
        node.style.left = `${centredLeft(view.innerWidth, center, node.getBoundingClientRect().width)}px`;
      }
    };
    place();
    const watch = new ResizeObserver(place);
    if (card.current) watch.observe(card.current);
    if (pill.current) watch.observe(pill.current);
    view.addEventListener("resize", place);
    return () => { watch.disconnect(); view.removeEventListener("resize", place); };
  }, [shown, pillShown, showing?.id, doc]);

  if (!marks) return null;
  const level = volume ? volume.muted ? 0 : volume.level : 0;
  return <>
  <div className="core-volume-window" ref={pill}>
    <AnimatePresence>{pillShown && <motion.div key="volume" className="core-volume-pill" role="img" aria-label={t("Volume {n}", { n: level })}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: "-.5rem" }} animate={{ opacity: 1, y: 0 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: "-.5rem" }} transition={{ duration: reduced ? .1 : .2, ease: [0.2, 0.8, 0.2, 1] }}>
      <AsterIcon name={level === 0 ? "systemMuted" : "systemVolume"} />
      <span className="core-volume-track"><b style={{ width: `${level}%` }} /></span>
      <span className="core-volume-level">{level}</span>
    </motion.div>}</AnimatePresence>
  </div>
  <div className="core-notice-window" ref={card}>
    <AnimatePresence>{shown && showing && <motion.div key={showing.id} className="core-notice-drop"
      initial={reduced ? { opacity: 0 } : { clipPath: "inset(0 -2rem 100% -2rem)", y: "-1rem" }}
      animate={reduced ? { opacity: 1 } : { clipPath: "inset(0 -2rem -2rem -2rem)", y: 0 }}
      exit={reduced ? { opacity: 0 } : { clipPath: "inset(0 -2rem 100% -2rem)", y: "-1rem" }}
      transition={{ duration: reduced ? .12 : .28, ease: [0.2, 0.8, 0.2, 1] }}>
      <NoticeToast entry={showing} />
    </motion.div>}</AnimatePresence>
  </div>
  </>;
}
