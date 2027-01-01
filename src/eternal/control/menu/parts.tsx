// Core 4.1.0: what Core Control's new pages share: the controllers on and known, one controller's picture, a page's head, a
// controller's layout for editing, and the list a value is picked from.
import { AnimatePresence, motion, useIsPresent } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { errorText, t } from "../../../i18n";
import { toast } from "../../../store";
import type { Action } from "../../../input";
import { MAP, meaningOf } from "../../controls/map";
import { useMeanings } from "../../controls/useMeanings";
import { CoreStarfield } from "../../Starfield";
import { useWiimote } from "../../devices/wiimote";
import { useEternal } from "../../settings";
import { controlProfile, saveProfile, useControl, watchControl, type Kind, type LivePad } from "../api";
import { ControllerDrawing } from "../Drawing";
import { padFor } from "../controls";
import type { ProfileM3 } from "../gyro/api";
import { useLivePads } from "../live";
import { RemapList, type ListItem } from "../RemapList";
import { padTitle, profileForEdit, usePadVariant } from "../widgetModel";
import { shortPadName } from "../widgetLines";
import { isWiiKey, wiiLivePad } from "../wiiPads";
import { padId } from "./known";
import { SEC, CURVE } from "../../look/motion";
import "./menu.css";

/** Search, Jarvis and the like stay the shell's on these pages (controls/map.ts); `tabs`: L1 and R1 as well. */
export const isShells = (action: Action, tabs = false) => {
  if (action === "home") return true;
  const shell = meaningOf(action, "tap", "shell");
  return (!!shell && MAP[shell].scopes !== "all") || (tabs && meaningOf(action, "tap", "screen") === "tabs");
};
/** X, and Start, open this page's options. Call it after the page's own useInput, so it's asked first. */
export function useOptionsKey(open: () => void, priority: number, active: boolean) {
  useMeanings("screen", { options: () => { open(); }, more: () => { open(); } }, priority, active);
}

/** The controllers on now, in player order, the Wii Remotes Core reads after them. `live`: their buttons too. */
export function usePads(active: boolean, live = 0): LivePad[] {
  const state = useControl((s) => s.state);
  useEffect(() => watchControl(), []);
  const read = useLivePads(active && live > 0, live || 1000);
  const remotes = useWiimote((s) => s.remotes);
  const pressed = useWiimote((s) => s.pressed);
  return useMemo(() => [...(read.length ? read : state?.pads ?? [])].sort((a, b) => (a.player || 99) - (b.player || 99))
    .concat(remotes.map((remote) => wiiLivePad(remote, pressed))), [read, state?.pads, remotes, pressed]);
}

/** A controller in the menu: on now (`pad`), or known and off. */
export type Entry = { id: string; kind: Kind; name: string; vendor: number; product: number; pad: LivePad | null; seen: number; connection: string | null };
export const nameOfPad = (kind: Kind, name: string) => kind === "wiimote" ? t("Wii Remote") : shortPadName(kind, t(padFor(kind).label), name);

/** The ones on, then those last used, newest first. `all`: every model Core knows, for copying a layout. */
export function useEntries(pads: readonly LivePad[], all = false): Entry[] {
  const known = useEternal("knownPads");
  return useMemo(() => {
    const on = pads.map((pad): Entry => ({ id: isWiiKey(pad.key) ? pad.key : pad.key, kind: pad.kind, name: pad.kind === "generic" ? padTitle(padFor(pad.kind), pad) : nameOfPad(pad.kind, pad.name),
      vendor: pad.vendor, product: pad.product, pad, seen: Date.now(), connection: null }));
    const here = new Set(pads.map(padId));
    const off = Object.entries(known ?? {}).filter(([id, entry]) => !here.has(id) && (entry.seen > 0 || (all && entry.kind !== "steam" && entry.kind !== "generic")))
      .sort(([, a], [, b]) => b.seen - a.seen)
      .map(([id, entry]): Entry => ({ id, kind: entry.kind as Kind, name: entry.kind === "generic" ? entry.name || t("Controller") : nameOfPad(entry.kind as Kind, entry.name), vendor: entry.vendor, product: entry.product,
        pad: null, seen: entry.seen, connection: entry.connection ?? null }));
    return [...on, ...off];
  }, [pads, known, all]);
}

/** His picture of it when he has one, Core's drawing otherwise. */
export function PadPicture({ kind, padKey, width, height, lit, ok, focused, view }: { kind: Kind; padKey?: string; width: number; height: number; lit?: Set<string>; ok?: Set<string>; focused?: string | null; view?: "front" | "back" }) {
  const [variant] = usePadVariant(padKey ?? (kind === "wiimote" ? "wiimote:0" : undefined));
  return <ControllerDrawing pad={padFor(kind)} view={view} variant={variant} lit={lit} ok={ok} focused={focused} width={width} height={height} />;
}

/** One page of Core Control: the black canvas, the small line and the title. While it leaves it takes no presses (`here`). */
export function MenuPage({ over, title, label, children, className }: { over: string; title: string; label?: string; children: ReactNode; className?: string }) {
  return <motion.section className={`core-ctl-page core-cm ${className ?? ""}`} aria-label={label ?? title}
    initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: SEC.base, ease: CURVE.out } }} exit={{ opacity: 0, transition: { duration: SEC.base, ease: CURVE.in } }}>
    <CoreStarfield />
    <header className="core-cm-head"><span>{over}</span><h1>{title}</h1></header>
    {children}
  </motion.section>;
}
/** False from the moment a page starts to leave. */
export const useHere = (active: boolean) => useIsPresent() && active;

/** A controller's layout for one game or every game, and a change to it, saved at once (as the buttons page saves). */
export function useLayout(kind: Kind | undefined, game: { id: string; name: string } | null | undefined) {
  const [profile, setProfile] = useState<ProfileM3 | null>(null);
  const latest = useRef<ProfileM3 | null>(null);
  latest.current = profile;
  useEffect(() => {
    setProfile(null);
    if (!kind) return;
    let live = true;
    controlProfile(game?.id ?? null, kind).then((next) => { if (live) setProfile(next as ProfileM3); }).catch(() => {});
    return () => { live = false; };
  }, [kind, game?.id]);
  const edit = async (change: (draft: ProfileM3) => void) => {
    if (!latest.current || !kind) return;
    try {
      const into = await profileForEdit(latest.current, game?.id ?? null, game?.name ?? "", kind);
      const next: ProfileM3 = JSON.parse(JSON.stringify(into));
      change(next);
      setProfile(next);
      latest.current = next;
      await saveProfile(next);
    } catch (error) { toast(errorText(error), "warn"); }
  };
  return { profile, edit, setProfile };
}

export type Choosing = { title: string; items: ListItem[]; selected?: string; pick: (value: string) => void };
/** The list a value is picked from, over the page. */
export function ChoiceLayer({ list, active, priority, onClose }: { list: Choosing | null; active: boolean; priority: number; onClose: () => void }) {
  return <AnimatePresence>{list && active && <motion.div className="core-ctl-sheet core-cm-choose" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: SEC.fast }}>
    <RemapList title={list.title} items={list.items} selected={list.selected} priority={priority} onPick={list.pick} onClose={onClose} />
  </motion.div>}</AnimatePresence>;
}

const ICONS: Record<string, ReactNode> = {
  pad: <path d="M7 8h10a4 4 0 0 1 4 4.5c-.3 3-1.3 5.5-3 5.5-1.5 0-2-2-3.5-2h-5C8 16 7.5 18 6 18c-1.7 0-2.7-2.5-3-5.5A4 4 0 0 1 7 8z" />,
  aim: <><circle cx="12" cy="12" r="5.5" /><path d="M12 3v3.5M12 17.5V21M3 12h3.5M17.5 12H21" /></>,
  touch: <><rect x="7" y="4" width="10" height="16" rx="4.5" /><path d="M12 7.5v3" /></>,
  grid: <><rect x="4" y="4" width="6.5" height="6.5" rx="1.6" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" /></>,
  light: <><path d="M9 17.5h6M10 20.5h4" /><path d="M8 14c-1.3-1-2.2-2.600-2.200-4.300a6.200 6.200 0 0 1 12.400 0c0 1.700-.900 3.300-2.200 4.300v1H8z" /></>,
  check: <path d="M5 12.5l4.500 4.500L19 7.500" />,
  copy: <><rect x="8.500" y="8.500" width="11.500" height="11.500" rx="2.500" /><path d="M5.500 15.500H5A1.500 1.500 0 0 1 3.500 14V5A1.500 1.500 0 0 1 5 3.500h9A1.500 1.500 0 0 1 15.500 5v.5" /></>,
  link: <path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1" />,
  mic: <><rect x="9" y="3.500" width="6" height="11" rx="3" /><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3" /></>,
  swap: <path d="M4 8h15M15.500 4.500 19 8l-3.500 3.500M20 16H5M8.500 12.500 5 16l3.500 3.500" />,
  pen: <path d="M4 20l1-4L16.500 4.500a2.100 2.100 0 0 1 3 3L8 19z" />,
  ear: <path d="M4 12h2.500M8.500 7.500v9M12 4.500v15M15.500 8v8M19 10.500v3" />,
  wave: <path d="M5 9v6M9 6v12M13 8.500v7M17 5v14" />,
  remote: <><rect x="8.500" y="3" width="7" height="18" rx="2" /><path d="M12 6.500v3M10.500 8h3M12 13h.01M12 16.500h.01" /></>,
  clock: <><circle cx="12" cy="12" r="8" /><path d="M12 7.500V12l3 2" /></>,
  warn: <path d="M12 4 2.800 19.500h18.400zM12 10v4.500M12 17.200h.01" />,
  shield: <><path d="M12 3 5 6v6c0 4.500 3 7.500 7 9 4-1.500 7-4.500 7-9V6z" /><path d="m9 12 2 2 4-4" /></>,
  arrow: <path d="M4 12h15M13 5.500 19.500 12 13 18.500" />,
  chevron: <path d="m9 6 6 6-6 6" />,
};
export function Icon({ name, className }: { name: string; className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>;
}
