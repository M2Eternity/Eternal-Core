// Core 1.4.0, box art option 2 (Vonn's pick, board T13BoxArt2, signed off 20 Dec): "console banner is good but the
// rest should just be the art". Core draws its own console banner at the top of every emulation tile, the same for
// every game of that console, over clean portrait art with no rating box, seals or publisher marks (SteamGridDB, with
// the player's own key: src-tauri/src/eternal/boxart.rs). Where no clean art exists, the box scan stays, fitted to
// the shape with its bottom strip (rating and publisher) cropped off by a per-console template, under the same
// banner. Tiles are portrait; Settings' square shape is left alone. Settings › Emulation › Box art goes back to the
// scans as they are. Components/Cover.tsx calls useCoreBoxArt with one line; emulationCovers.ts asks
// coreBoxPortrait() for the tile shape.
import { useEffect, type ReactNode } from "react";
import { create } from "zustand";
import { isTauri } from "../../api";
import { useStore } from "../../store";
import type { Game } from "../../types";
import { artKey } from "../romm/rommArt";
import { useCoreMarks } from "../shell/marks";
import { gamePref } from "./prefs";
import "./boxArt.css";

const KEY = "core.boxart.clean.v1";
const MISS_MS = 24 * 3600 * 1000;
type Saved = Record<string, { url: string; at: number }>;

function load(): Saved {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Saved; } catch { return {}; }
}
const saved = load();
const useClean = create<{ found: Record<string, string> }>(() => ({
  found: Object.fromEntries(Object.entries(saved).filter(([, entry]) => entry.url).map(([key, entry]) => [key, entry.url])),
}));
let saveTimer = 0;
function persist() {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* full: asked again */ } }, 2000);
}

const queue: { key: string; title: string; console: string }[] = [];
const asked = new Set<string>();
let working = false;

function request(key: string, title: string, console: string) {
  const entry = saved[key];
  if (entry && (entry.url || Date.now() - entry.at < MISS_MS)) return;
  if (asked.has(key)) return;
  asked.add(key);
  queue.push({ key, title, console });
  if (!working) void work();
}

async function work() {
  working = true;
  const { invoke } = await import("@tauri-apps/api/core");
  const misses: string[] = [];
  while (queue.length) {
    const { key, title, console: platform } = queue.shift()!;
    try {
      const url = await invoke<string | null>("plugin:eternal|boxart_clean", { title, console: platform });
      saved[key] = { url: url ?? "", at: Date.now() };
      if (url) useClean.setState((state) => ({ found: { ...state.found, [key]: url } }));
      else misses.push(title);
    } catch (error) {
      // SteamGridDB couldn't be reached: ask again next session.
      console.warn("[core] box art", title, error);
      queue.length = 0;
      asked.clear();
      break;
    }
    persist();
  }
  // The owner's 17 games: the log names which fell back to the cropped scan.
  if (misses.length) console.info(`[core] box art: no clean art, cropped scan for ${misses.length}: ${misses.slice(0, 20).join(", ")}`);
  working = false;
}

/** Option 2 is on (and Aster mode is off): the tile shape for every console is portrait. */
export function coreBoxPortrait(): boolean {
  const aster = useStore.getState().settings?.aster;
  return !aster?.eternal?.asterMode && gamePref("boxArtStyle") === "clean";
}

/** Bottom strip of each console's North American box (share of its height): the rating box and the seals. */
const BOTTOM: Record<string, number> = {
  snes: .085, n64: .1, gc: .11, wii: .12, wiiu: .12, switch: .1, nes: .08, gb: .08, gbc: .08, gba: .09, nds: .1, "3ds": .1,
  ps1: .09, ps2: .12, ps3: .1, psp: .1, vita: .1, xbox: .1, xbox360: .1, saturn: .09, dreamcast: .09,
};

type Banner = { bg: string; fg: string; height: number; draw: (fg: string) => ReactNode };
const text = (value: string, size: number, extra: Record<string, unknown> = {}) =>
  <text x="80" y="11" textAnchor="middle" dominantBaseline="central" fontSize={size} fontWeight={800} letterSpacing=".06em" {...extra}>{value}</text>;

/** Core's own banners, drawn (never taken from a scan): the five of the board, then the same plain style for the rest. */
const BANNERS: Record<string, Banner> = {
  snes: { bg: "#a7a7ac", fg: "#141414", height: 22, draw: (fg) => <g fill={fg}>
    <text x="80" y="9" textAnchor="middle" fontSize="8.6" fontWeight={800} letterSpacing=".06em">SUPER NINTENDO</text>
    <text x="80" y="17" textAnchor="middle" fontSize="5.4" fontWeight={800} letterSpacing=".08em">ENTERTAINMENT SYSTEM</text></g> },
  n64: { bg: "#000", fg: "#f4f4f1", height: 22, draw: (fg) => <g>
    <g transform="translate(37 5)"><path d="M6 0 0 6h6z" fill="#E0314A" /><path d="M6 0 12 6H6z" fill="#34A853" /><path d="M0 6 6 12V6z" fill="#3B82F6" /><path d="M12 6 6 12V6z" fill="#F5C451" /></g>
    <text x="87" y="11" textAnchor="middle" dominantBaseline="central" fontSize="10" fontWeight={800} letterSpacing=".08em" fill={fg}>NINTENDO 64</text></g> },
  gc: { bg: "#000", fg: "#f4f4f1", height: 25, draw: (fg) => <g>
    <rect x="22" y="7.5" width="8" height="8" rx="2" fill="none" stroke="#9b7bff" strokeWidth="1.6" />
    <text x="86" y="11.5" textAnchor="middle" dominantBaseline="central" fontSize="8.4" fontWeight={800} letterSpacing=".07em" fill={fg}>NINTENDO GAMECUBE</text></g> },
  ps2: { bg: "#000", fg: "#f4f4f1", height: 22, draw: (fg) => <text x="9" y="11" dominantBaseline="central" fill={fg} fontSize="10.5" fontWeight={700}>
    <tspan fontStyle="italic">PlayStation</tspan><tspan fontSize="12" fontWeight={800}>2</tspan></text> },
  wii: { bg: "#fff", fg: "#8a8a90", height: 22, draw: (fg) => <g>
    <rect x="0" y="21" width="160" height="1" fill="#d6d6da" />{text("Wii", 13, { fill: fg, fontWeight: 700, letterSpacing: ".02em" })}</g> },
};
const NAMES: Record<string, string> = {
  nes: "NINTENDO ENTERTAINMENT SYSTEM", gb: "GAME BOY", gbc: "GAME BOY COLOR", gba: "GAME BOY ADVANCE", nds: "NINTENDO DS", "3ds": "NINTENDO 3DS",
  wiiu: "Wii U", switch: "NINTENDO SWITCH", ps1: "PlayStation", ps3: "PS3", psp: "PSP", vita: "PS VITA", xbox: "XBOX", xbox360: "XBOX 360",
  saturn: "SEGA SATURN", dreamcast: "DREAMCAST", fds: "FAMICOM DISK SYSTEM", arcade: "ARCADE",
};
function bannerFor(console: string): Banner | null {
  if (BANNERS[console]) return BANNERS[console];
  const name = NAMES[console];
  if (!name) return null;
  const size = name.length > 22 ? 6.6 : name.length > 14 ? 8.2 : 10;
  return { bg: "#000", fg: "#f4f4f1", height: 22, draw: (fg) => text(name, size, { fill: fg }) };
}

function ConsoleBanner({ banner }: { banner: Banner }) {
  const round = banner === BANNERS.gc;
  return <svg className="core-box-banner" viewBox={`0 0 160 ${banner.height}`} preserveAspectRatio="xMidYMin meet" aria-hidden="true">
    {round ? <path d={`M0 0H160V${banner.height - 4}Q80 ${banner.height + 3} 0 ${banner.height - 4}Z`} fill={banner.bg} />
      : <rect width="160" height={banner.height} fill={banner.bg} />}
    <g fontFamily="inherit">{banner.draw(banner.fg)}</g>
  </svg>;
}

export type CoreBoxArt = { mode?: "clean" | "scan"; sources: (art: string[]) => string[]; banner: ReactNode; style?: Record<string, string | number> };
const OFF: CoreBoxArt = { sources: (art) => art, banner: null };

/** Option 2 for one emulation tile: the clean art first, the banner, and the crop for a scan. */
export function useCoreBoxArt(game: Game, enabled: boolean): CoreBoxArt {
  const core = useCoreMarks();
  const clean = useStore((state) => ((state.settings?.aster?.eternal ?? {}) as { boxArtStyle?: string }).boxArtStyle ?? "clean") === "clean";
  const platform = game.emulationPlatform ?? "";
  const on = enabled && core && clean && !!platform;
  const key = `${platform}|${artKey(game.name)}`;
  const found = useClean((state) => on ? state.found[key] : undefined);
  useEffect(() => { if (on && isTauri) request(key, game.name, platform); }, [on, key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!on) return OFF;
  const banner = bannerFor(platform);
  const bottom = BOTTOM[platform] ?? .08;
  return {
    mode: found ? "clean" : "scan",
    sources: (art) => found ? [found, ...art.filter((src) => src !== found)] : art,
    banner: banner ? <ConsoleBanner banner={banner} /> : null,
    style: found ? undefined : { "--core-box-bottom": bottom },
  };
}
