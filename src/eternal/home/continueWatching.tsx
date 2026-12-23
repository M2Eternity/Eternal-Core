// Core 2.4.0 (2.3.0 tour, "Pages you left blank": Home): a Continue watching row from Stremio, under Home's shelf. A opens
// the title in Streaming (Streaming's own page, which resumes it), X its Options, B or Up goes back to the shelf. Read from
// Streaming's own lists on this PC (cinemaState.ts), never from Stremio's servers: nothing is fetched to draw it. With no
// Stremio profile, or nothing half-watched, there is no row.
// 2.5.0 (2.4.0 tour, "Continue watching on home with no way to access it", board T24Home): the row is always there to see
// under the shelf, one Down away, with a progress line on each tile; Holiday picks come after it (Down again). The shelf
// moves up to make room (`core-home-cw` on the root, continue.css). The peek in the corner is gone.
import { useEffect, useMemo, useState } from "react";
import { api } from "../../api";
import { create } from "zustand";
import { readCinemaAccount, readCinemaHistory } from "../../cinemaState";
import { useHints } from "../../components/Hints";
import { Img } from "../../components/Img";
import { t } from "../../i18n";
import { Layer, useInput } from "../../input";
import { useServiceLinks } from "../../serviceLinks";
import { useStore } from "../../store";
import { useReducedMotionSetting } from "../shell/marks";
import { useMeanings } from "../controls/useMeanings";
import { OptionsSheet, SHEET_ICONS } from "../ui/OptionsSheet";
import { setEternal, useEternal } from "../settings";
import { continueList, homeRowAfter, leftText, progressOf, type ContinueEntry, type HomeRow, type WatchAccount, type WatchHistory } from "./continueRules";
import "./continue.css";

const useRow = create<{ open: boolean; index: number; list: ContinueEntry[] }>(() => ({ open: false, index: 0, list: [] }));

// Holiday picks (motion/canon.tsx) register here, so Home's rows go shelf, Continue watching, picks without the two files
// importing each other.
let picks: { has: () => boolean; open: () => void } | null = null;
export function registerHomePicks(next: typeof picks) { picks = next; }

function goRow(from: HomeRow, way: "down" | "up"): boolean {
  const to = homeRowAfter(from, way, { continue: useRow.getState().list.length > 0, picks: !!picks?.has() });
  if (to === "continue") { useRow.setState({ open: true, index: 0 }); return true; }
  if (to === "picks") { useRow.setState({ open: false }); picks?.open(); return true; }
  if (to === "shelf") { useRow.setState({ open: false }); return true; }
  return false;
}

/** Home's shelf, Down at its edge: Continue watching when it has titles, else Holiday picks (src/views/Home.tsx). */
export function coreHomeDown(): boolean { return goRow("shelf", "down"); }
/** Holiday picks, Up: back to Continue watching when it has titles (the picks close themselves). */
export function coreHomeUpFromPicks(): boolean { return goRow("picks", "up"); }

function read(profile: string | null): ContinueEntry[] {
  if (!profile) return [];
  return continueList(readCinemaHistory(profile) as unknown as WatchHistory[], readCinemaAccount(profile) as unknown as WatchAccount[]);
}

function openTitle(entry: ContinueEntry) {
  useRow.setState({ open: false });
  useStore.setState({ view: "streaming", detailsId: null });
  // Streaming opens the title's page as soon as it's ready (watch/watch.ts holds the ask), as Core's search does.
  window.dispatchEvent(new CustomEvent("core:open-title", { detail: { type: entry.meta.type, id: entry.meta.id, name: entry.meta.name,
    poster: entry.meta.poster, background: entry.meta.background } }));
}

function left(entry: ContinueEntry) {
  const { h, m } = leftText(entry);
  return h ? t("{h} h {m} min left", { h, m }) : t("{m} min left", { m });
}

export function HomeContinue({ active }: { active: boolean }) {
  const enabled = useEternal("homeContinue") !== false;
  const profile = useServiceLinks((state) => state.stremioProfile);
  const onHome = useStore((state) => state.view === "home" && !state.detailsId && !state.overlay);
  const { open: wanted, index: rawIndex, list } = useRow();
  const [sheet, setSheet] = useState(false);
  const reduced = useReducedMotionSetting();
  // Read again each time Home comes back (Streaming writes its lists as you watch).
  useEffect(() => {
    if (!onHome) return;
    const next = enabled ? read(profile) : [];
    const key = (entries: ContinueEntry[]) => entries.map((entry) => `${entry.meta.id}:${entry.videoId}:${Math.round(entry.position)}`).join();
    const before = useRow.getState().list;
    if (key(next) !== key(before)) {
      useRow.setState({ list: next });
      if (next.length !== before.length) api.log("info", `[core:home] continue watching: ${next.length} title${next.length === 1 ? "" : "s"}`);
    }
  }, [onHome, profile, enabled]);
  useEffect(() => { if (!onHome && useRow.getState().open) useRow.setState({ open: false }); }, [onHome]);
  const shown = enabled && onHome && list.length > 0;
  // Home's shelf and hero move up to make room for the row (continue.css).
  useEffect(() => {
    document.documentElement.classList.toggle("core-home-cw", shown);
    return () => document.documentElement.classList.remove("core-home-cw");
  }, [shown]);
  const open = wanted && shown;
  const index = Math.min(rawIndex, Math.max(0, list.length - 1));
  const current = list[index];
  const back = () => { setSheet(false); useRow.setState({ open: false }); };

  const live = active && open && !sheet;
  useMeanings("screen", {
    select: () => { if (current) openTitle(current); },
    back,
    options: () => setSheet(true),
  }, Layer.view + 2, live);
  useInput((action, repeat) => {
    switch (action) {
      case "left": return index > 0 ? useRow.setState({ index: index - 1 }) : "edge";
      case "right": return index < list.length - 1 ? useRow.setState({ index: index + 1 }) : "edge";
      case "up": if (!repeat) goRow("continue", "up"); return;
      case "down": return !repeat && goRow("continue", "down") ? undefined : "edge";
      default: return false;
    }
  }, Layer.view + 2, live);
  useHints([["a", "Watch"], ["x", "Options"], ["b", "Back"]], Layer.view + 2, live);

  const cards = useMemo(() => list.map((entry, position) => {
    const series = entry.meta.type === "series";
    const focused = open && position === index;
    return <button key={`${entry.meta.type}:${entry.meta.id}`} type="button" className={`core-cw-card${focused ? " is-focused" : ""}`}
      onClick={() => openTitle(entry)} onMouseEnter={() => { if (open) useRow.setState({ index: position }); }}>
      <span className="core-cw-art">
        <Img srcs={[entry.meta.background, entry.meta.poster].filter((src): src is string => !!src)} hero />
        <span className="core-cw-shade" aria-hidden="true" />
        <span className="core-cw-text">
          <span className="core-cw-name">{entry.meta.name}</span>
          <span className="core-cw-sub">{series && entry.title && entry.title !== entry.meta.name ? `${entry.title} · ${left(entry)}` : left(entry)}</span>
          <span className="core-cw-progress" aria-hidden="true"><b style={{ width: `${Math.round(progressOf(entry) * 100)}%` }} /></span>
        </span>
      </span>
    </button>;
  }), [list, index, open]);
  if (!shown) return null;
  // Tiles past the fifth slide the row along, so the focused one stays in view.
  const shift = open ? Math.max(0, index - 4) : 0;
  return <>
    <section className={`core-cw${open ? " is-open" : ""}`} data-reduced={reduced || undefined} aria-label={t("Continue watching")}>
      <header className="core-cw-head"><h2>{t("Continue watching")}</h2><span>{t("From Stremio")}</span></header>
      <div className="core-cw-row"><div className="core-cw-track" style={{ translate: `${-shift * 16.625}rem 0` }}>{cards}</div></div>
    </section>
    <OptionsSheet open={sheet} context={current?.meta.name ?? t("Continue watching")} onClose={() => setSheet(false)} sections={[{ rows: [
      ...(current ? [{ id: "watch", label: t("Watch"), sub: t("Opens it in Streaming, where you left off"), icon: SHEET_ICONS.play, run: () => openTitle(current) }] : []),
      { id: "streaming", label: t("Go to Streaming"), icon: SHEET_ICONS.library, chevron: true, run: () => { back(); useStore.setState({ view: "streaming", detailsId: null }); } },
      { id: "hide", label: t("Hide this row on Home"), sub: t("Home info in Settings brings it back"), icon: SHEET_ICONS.eye,
        run: () => { back(); void setEternal({ homeContinue: false }); } },
    ] }]} />
  </>;
}
