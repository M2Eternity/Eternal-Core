// Core 1.4.0: Canon Events on screen (T13Events, signed off 20 Dec). Home takes on the season: in the Christmas
// season light snow falls over the stars (behind every card), a crimson and white garland hangs under Orbit, the
// orb wears a snow cap, a countdown sits on Home ("Christmas in 5 days · New Year in 11") and Holiday picks from
// the library wait one press down from the shelf. What it never changes: black stays black, crimson stays Core's
// colour, nothing moves and focus looks the same; everything rests while a game or video is in front.
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { create } from "zustand";
import { t } from "../../i18n";
import { Layer, useInput } from "../../input";
import { isGame, openGameDetails, openGameMenu, useStore } from "../../store";
import type { Game } from "../../types";
import { Img } from "../../components/Img";
import { Glyph } from "../../components/Glyph";
import { steamWishlist } from "../coreApi";
import { eternalSettings, useEternal } from "../settings";
import { isSteamUtility } from "../utilities";
import { coreMarksOn, useCoreMarks, useReducedMotionSetting } from "./common";
import { canonNow, countdownShort, countdownText, setReleaseEvents, type CanonEvent } from "./events";
import "./motion.css";

type CanonState = { look?: "christmas"; countdowns: CanonEvent[]; picksOpen: boolean; picksIndex: number };
export const useCanon = create<CanonState>(() => ({ countdowns: [], picksOpen: false, picksIndex: 0 }));

function refresh() {
  const { look, countdowns } = canonNow();
  const state = useCanon.getState();
  if (state.look !== look || state.countdowns.map((e) => e.id).join() !== countdowns.map((e) => e.id).join()
    || state.countdowns.some((event, index) => event.day.getTime() !== countdowns[index]?.day.getTime())) {
    useCanon.setState({ look, countdowns, ...(look ? {} : { picksOpen: false }) });
  }
}

/** Once at start: today's events, again every ten minutes (midnight) and when the settings change; release
 *  countdowns from the Steam wishlist, read once a day when Core Events are on. */
export function watchCanon() {
  refresh();
  let settings = useStore.getState().settings?.aster?.eternal;
  useStore.subscribe((state) => {
    if (state.settings?.aster?.eternal === settings) return;
    settings = state.settings?.aster?.eternal;
    refresh();
  });
  window.setInterval(refresh, 10 * 60_000);
  let readDay = "";
  const readWishlist = () => {
    const prefs = eternalSettings();
    const day = new Date().toDateString();
    if (!prefs.canonEvents || !prefs.canonTiers.includes("core") || readDay === day || !useStore.getState().settings) return;
    readDay = day;
    void steamWishlist().then((games) => { setReleaseEvents(games); refresh(); }).catch(() => { /* not signed in to Steam: no release countdowns */ });
  };
  window.setTimeout(readWishlist, 20_000);
  window.setInterval(readWishlist, 60 * 60_000);
}

const useLookOn = () => {
  const marks = useCoreMarks();
  const look = useCanon((state) => state.look);
  return marks ? look : undefined;
};

// ---- Snow (in Core's starfield, behind every card) -------------------------------------------------------------

function snowLayer(seed: number, count: number, sizes: number[], alpha: number) {
  let state = seed;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: count }, () => {
    const size = sizes[Math.floor(random() * sizes.length)];
    return `radial-gradient(${size}px ${size}px at ${(random() * 1920).toFixed(0)}px ${(random() * 540).toFixed(0)}px, rgb(255 255 255 / ${alpha}), transparent)`;
  }).join(", ");
}

export function CanonSky() {
  const look = useLookOn();
  const quiet = useEternal("canonQuietInGames");
  const near = useMemo(() => snowLayer(21, 46, [3, 3, 4], .55), []);
  const far = useMemo(() => snowLayer(22, 70, [2, 2, 2.5], .38), []);
  if (look !== "christmas") return null;
  return <div className="core-canon-sky" data-quiet={quiet || undefined} aria-hidden="true">
    <div className="core-canon-snow is-far" style={{ backgroundImage: far }} />
    <div className="core-canon-snow is-near" style={{ backgroundImage: near }} />
  </div>;
}

// ---- The orb's snow cap (shell/CoreBrand.tsx) --------------------------------------------------------------------

export function CanonOrbCap() {
  const look = useLookOn();
  if (look !== "christmas") return null;
  return <span className="core-canon-cap" aria-hidden="true">
    <svg viewBox="0 0 100 40"><path d="M7 30C9 13 29 4 50 4s41 9 43 26c-3 3-6 1-8 4-2 4-6 4-7-1-5-2-14 0-22-1-4 5-8 6-9 1-8-1-18 1-25-1-3 4-7 4-8 0z" fill="#fff" />
      <path d="M14 27c10-3 26-4 36-4s26 1 36 4" fill="none" stroke="#cfe3ff" strokeWidth="2" opacity=".7" /></svg>
    <i className="core-canon-glint is-one" /><i className="core-canon-glint is-two" />
  </span>;
}

// ---- Holiday picks -------------------------------------------------------------------------------------------

/** Games in the library with a reason to play them at Christmas, plus couch co-op and a classic. */
const SEASONAL: [RegExp, string][] = [
  [/spider-?man:? miles morales/i, "Set at Christmas"],
  [/persona [345]/i, "Christmas Eve in the game"],
  [/stardew valley/i, "Feast of the Winter Star"],
  [/animal crossing/i, "Toy Day"],
  [/arkham origins/i, "Christmas Eve in Gotham"],
  [/\bbully\b/i, "Winter break chapter"],
  [/yakuza 0/i, "December in Kamurocho"],
  [/home alone|elf\b|grinch|polar express/i, "A Christmas film, playable"],
];
const COUCH = /it takes two|split fiction|overcooked|mario kart|mario party|super mario bros|smash bros|rocket league|lego |unravel two|a way out|cuphead|moving out|sackboy|kirby|rayman|crash team/i;
const CLASSIC = new Set(["snes", "n64", "gamecube", "wii", "nes", "genesis", "megadrive", "ps1", "psx", "ps2"]);

export function holidayPicks(games: Game[]): { game: Game; reason: string }[] {
  const pool = games.filter((game) => isGame(game) && !game.hidden && !isSteamUtility(game));
  const picks: { game: Game; reason: string }[] = [];
  const add = (game: Game, reason: string) => { if (picks.length < 5 && !picks.some((pick) => pick.game.id === game.id)) picks.push({ game, reason }); };
  for (const [pattern, reason] of SEASONAL) pool.filter((game) => pattern.test(game.name)).forEach((game) => add(game, t(reason)));
  pool.filter((game) => COUCH.test(game.name)).sort((a, b) => Number(b.installed) - Number(a.installed)).slice(0, 2).forEach((game) => add(game, t("Couch co-op")));
  const classic = pool.filter((game) => game.emulationPlatform && CLASSIC.has(game.emulationPlatform.toLowerCase()))
    .sort((a, b) => (b.playtimeMinutes ?? 0) - (a.playtimeMinutes ?? 0))[0];
  if (classic) add(classic, t("Emulation · a classic"));
  return picks.length >= 3 ? picks : [];
}

function usePicks() {
  const look = useLookOn();
  const games = useStore((state) => state.games);
  return useMemo(() => look === "christmas" ? holidayPicks(games) : [], [look, games]);
}

/** Home's shelf, Down at its edge: opens Holiday picks when there are any (src/views/Home.tsx). */
export function corePicksDown(): boolean {
  const state = useCanon.getState();
  if (state.look !== "christmas" || !coreMarksOn()) return false;
  if (!holidayPicks(useStore.getState().games).length) return false;
  useCanon.setState({ picksOpen: true, picksIndex: 0 });
  return true;
}

// ---- Home: garland, countdown and the picks row (mounted from CoreViews) -----------------------------------------

export function CanonHome({ active }: { active: boolean }) {
  const look = useLookOn();
  const countdowns = useCanon((state) => state.countdowns);
  const marks = useCoreMarks();
  const onHome = useStore((state) => state.view === "home" && !state.detailsId && !state.overlay);
  const picks = usePicks();
  const open = useCanon((state) => state.picksOpen) && onHome && picks.length > 0;
  const index = Math.min(useCanon((state) => state.picksIndex), Math.max(0, picks.length - 1));
  const reduced = useReducedMotionSetting();
  const [, tick] = useState(0);
  useEffect(() => { const timer = window.setInterval(() => tick((n) => n + 1), 60_000); return () => window.clearInterval(timer); }, []);
  useEffect(() => { if (!onHome && useCanon.getState().picksOpen) useCanon.setState({ picksOpen: false }); }, [onHome]);

  useInput((action, repeat) => {
    const close = () => useCanon.setState({ picksOpen: false });
    switch (action) {
      case "left": return index > 0 ? useCanon.setState({ picksIndex: index - 1 }) : "edge";
      case "right": return index < picks.length - 1 ? useCanon.setState({ picksIndex: index + 1 }) : "edge";
      case "up": case "b": if (!repeat) close(); return;
      case "down": return "edge";
      case "a": if (!repeat && picks[index]) { close(); openGameDetails(picks[index].game); } return;
      case "menu": if (!repeat && picks[index]) openGameMenu(picks[index].game); return;
      default: return false;
    }
  }, Layer.view + 1, active && open);

  if (!marks || !onHome) return null;
  const [first, second] = countdowns;
  return <>
    {look === "christmas" && <Garland />}
    {first && <div className="core-canon-countdown" role="status">
      {look === "christmas" && <SnowflakeIcon />}
      <span className="core-canon-countdown-main">{countdownText(first)}</span>
      {second && <span className="core-canon-countdown-next">· {countdownShort(second)}</span>}
    </div>}
    {picks.length > 0 && !open && <div className="core-canon-peek" aria-hidden="true"><SnowflakeIcon />{t("Holiday picks")}<span className="core-canon-peek-arrow">▾</span></div>}
    {open && <section className="core-canon-picks" data-reduced={reduced || undefined} aria-label={t("Holiday picks")}>
      <header className="core-canon-picks-head"><SnowflakeIcon /><h2>{t("Holiday picks")}</h2><span>{t("From your library")}</span></header>
      <div className="core-canon-picks-row">
        {picks.map((pick, position) => <button key={pick.game.id} type="button" className={`core-canon-pick${position === index ? " is-focused" : ""}`}
          onClick={() => { useCanon.setState({ picksOpen: false }); openGameDetails(pick.game); }}
          onMouseEnter={() => useCanon.setState({ picksIndex: position })}>
          <span className="core-canon-pick-art"><Img srcs={pick.game.art.hero.length ? pick.game.art.hero : pick.game.art.cover} hero /></span>
          <span className="core-canon-pick-name">{pick.game.name}</span>
          <span className="core-canon-pick-why">{pick.reason}</span>
        </button>)}
      </div>
      <footer className="core-canon-picks-hints"><span><Glyph b="a" />{t("Open")}</span><span><Glyph b="b" />{t("Back")}</span></footer>
    </section>}
  </>;
}

function SnowflakeIcon() {
  return <svg className="core-canon-flake" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
    <path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 2 3-2M9 20l3-2 3 2M4 10.5l3.5-.5L6 6.8M20 13.5l-3.5.5 1.5 3.2M4 13.5l3.5.5L6 17.2M20 10.5l-3.5-.5L18 6.8" />
  </svg>;
}

/** Shallow swags under Orbit, crimson and white twisted, small bulbs at the low points that twinkle. */
function Garland() {
  const swags = 8, width = 1744, step = width / swags;
  const path = "M0 6 " + Array.from({ length: swags }, (_, i) => `Q${(step * i + step / 2).toFixed(1)} 30 ${(step * (i + 1)).toFixed(1)} 6`).join(" ");
  return <svg className="core-canon-garland" viewBox={`0 0 ${width} 34`} preserveAspectRatio="none" aria-hidden="true">
    <path d={path} fill="none" stroke="#E0314A" strokeWidth="2.4" strokeLinecap="round" opacity=".85" vectorEffect="non-scaling-stroke" />
    <path d={path} fill="none" stroke="#f4f4f1" strokeWidth="2.4" strokeDasharray="7 11" strokeLinecap="round" opacity=".8" vectorEffect="non-scaling-stroke" />
    {Array.from({ length: swags }, (_, i) => <ellipse key={i} className={`core-canon-bulb b${i % 3}`} cx={step * i + step / 2} cy="19.5" rx="4.2" ry="4.2"
      fill={i % 2 === 0 ? "#E0314A" : "#f4f4f1"} style={{ "--i": i } as CSSProperties} />)}
  </svg>;
}

