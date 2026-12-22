// Core 2.3.0 (2.2.0 tour: "Apps: needs to be expanded upon and retouched across the board", board T22Apps): the Apps tab
// in Core's look. Sections on L1/R1 (Recent, Pinned, Media, Music, Chat, Browsers, Tools, Store apps, each shown once it
// has an app) in a bar that moves like Orbit's; a hero like Home's (the section and place, the name or logo, Running in
// green, when it was last opened, Resume); one shelf of square tiles with Core's ring and short white line, a green line
// on a running app; and, under Recent, apps Core found on this PC that aren't added yet, A adds one. X opens the app's
// Options from the right (Resume, Close: A closes, hold A forces it, Pin, Artwork and launch options, Remove from Core
// last and red: it uninstalls nothing). Y searches the apps, hold Y is Jarvis. Start is the page's menu (Add an app).
// Tools takes the Steam tools that 2.3.0 leaves out of Quick Resume. Aster mode keeps Aster's page (views/Apps.tsx).
// Core 2.5.0 (2.4.0 tour: "Apps: still don't love it, feels cluttered", board T24Apps, signed off): black with the stars and
// no backdrop; the bar, one centred grid of two rows of 200 px tiles, and one line under it (the name, then Running or
// when it was last opened). Actions live in the hints only. "Found on this PC" moved into Start › Add an app, with one
// "N apps found" chip at the end of Recent's grid that opens it.
import { AnimatePresence } from "motion/react";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { api } from "../../api";
import { AddApp } from "../../components/AddGame";
import { AppRemovalConfirmation } from "../../components/ActionConfirmation";
import { useHints, type Hint } from "../../components/Hints";
import { Img } from "../../components/Img";
import { TextPrompt } from "../../components/TextPrompt";
import { errorText, t } from "../../i18n";
import { Layer, useInput } from "../../input";
import { closeRunning, launch, removeAppFromAster, setFocus, setSelected, toast, useStore } from "../../store";
import type { AppChoice, Game } from "../../types";
import { core } from "../coreApi";
import { hint } from "../controls/map";
import { useMeanings } from "../controls/useMeanings";
import { agoText } from "../resume/api";
import { setEternal, useEternal } from "../settings";
import { OptionsSheet, SHEET_ICONS, type SheetRow } from "../ui/OptionsSheet";
import { isSteamUtility, isTool } from "../utilities";
import { APP_SECTIONS, appsIn, firstRowShown, gridStep, GRID_COLS, sectionOf, shownSections, togglePin, type AppSection } from "./appsRules";
import { SectionRibbon } from "../../components/SectionRibbon";
import "./apps.css";

const SECTION_NAMES: Record<AppSection, string> = {
  recent: "Recent", pinned: "Pinned", media: "Media", music: "Music", chat: "Chat", browsers: "Browsers", tools: "Tools", store: "Store apps",
};
const icon = (d: ReactNode) => <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{typeof d === "string" ? <path d={d} /> : d}</svg>;
const SECTION_ICONS: Record<AppSection, ReactNode> = {
  recent: icon(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
  pinned: icon(<><path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z" /><circle cx="12" cy="10" r="2.6" /></>),
  media: icon(<><rect x="3" y="5" width="18" height="13" rx="2.5" /><path d="m10 9 5 2.5-5 2.5z" /></>),
  music: icon("M9 18V6l11-3v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm11-3a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"),
  chat: icon("M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"),
  browsers: icon(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3Z" /></>),
  tools: icon("M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"),
  store: icon("M4 8h16l-1 12H5zM9 8V6a3 3 0 0 1 6 0v2"),
};
const PLUS = icon("M12 5v14M5 12h14");
const CHEVRON = icon("m9 6 6 6-6 6");

type Tile = { kind: "app"; app: Game } | { kind: "add" } | { kind: "found" };
type AppFacts = Game & { tool: boolean };

/** Apps Core found on this PC that fit a section, for "Found on this PC" (Aster's own list, which leaves out added ones). */
function useFound(active: boolean) {
  const [found, setFound] = useState<AppChoice[] | null>(null);
  useEffect(() => {
    if (!active || found) return;
    let live = true;
    api.appChoices().then((choices) => {
      if (!live) return;
      const fits = choices.filter((choice) => choice.kind !== "site" && (choice.kind === "store" || sectionOf({ name: choice.name }) !== null));
      setFound(fits.slice(0, 12));
    }, () => { if (live) setFound([]); });
    return () => { live = false; };
  }, [active, found]);
  return [found ?? [], () => setFound(null)] as const;
}

export function CoreApps({ active }: { active: boolean }) {
  const games = useStore((state) => state.games);
  const running = useStore((state) => state.running);
  const closingIds = useStore((state) => state.closing);
  const pins = useEternal("appPins");

  const [query, setQuery] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Game | null>(null);
  const [sheet, setSheet] = useState<"app" | "page" | null>(null);
  const [sectionIndex, setSectionIndex] = useState(0);
  const [places, setPlaces] = useState<Partial<Record<AppSection, string | null>>>({});
  const [found, reloadFound] = useFound(active);

  // Apps, and the Steam tools in the library (Lossless Scaling, Wallpaper Engine…), which live under Tools.
  const all = useMemo<AppFacts[]>(() => {
    const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase();
    const words = query ? fold(query).split(/\s+/).filter(Boolean) : [];
    return games
      .filter((game) => !game.hidden && (game.kind === "app" || (isSteamUtility(game) && game.installed)))
      .map((game) => ({ ...game, tool: game.kind !== "app" || isTool(game) }))
      .filter((game) => words.every((word) => fold(`${game.name} ${game.site ?? ""}`).includes(word)));
  }, [games, query]);
  const lists = useMemo(() => Object.fromEntries(APP_SECTIONS.map((section) => [section, appsIn(section, all, pins)])) as Record<AppSection, AppFacts[]>, [all, pins]);
  const sections = shownSections(Object.fromEntries(APP_SECTIONS.map((section) => [section, lists[section].length])));
  const section = sections[Math.min(sectionIndex, sections.length - 1)];
  // 2.5.0: the section's apps, then, in Recent, one "N apps found" chip (Start › Add an app); "add" only when it's empty.
  const showFound = section === "recent" && query === null && found.length > 0;
  const tiles: Tile[] = useMemo(() => {
    const apps = lists[section].map((app) => ({ kind: "app" as const, app }));
    if (showFound) return [...apps, { kind: "found" as const }];
    return apps.length || query !== null ? apps : [{ kind: "add" as const }];
  }, [lists, section, query, showFound]);

  const placeId = places[section];
  const at = Math.max(0, placeId === null ? tiles.length - 1 : tiles.findIndex((tile) => tile.kind === "app" && tile.app.id === placeId));
  const tile: Tile | undefined = tiles[at];
  const app = tile?.kind === "app" ? tile.app : undefined;
  const isRunning = !!app && running.some((entry) => entry.id === app.id);
  const closing = !!app && closingIds.includes(app.id);

  useEffect(() => {
    if (!active) return;
    setSelected(app?.id ?? null);
    if (app) setFocus(app);
  }, [active, app]);
  useEffect(() => api.on("app-focus-returned", (id) => {
    if (typeof id !== "string") return;
    const index = sections.indexOf("recent");
    if (index >= 0 && lists.recent.some((entry) => entry.id === id)) { setSectionIndex(index); setPlaces((p) => ({ ...p, recent: id })); }
  }), [sections, lists]);

  const placeAt = (index: number) => {
    const next = tiles[index];
    setPlaces((before) => ({ ...before, [section]: next?.kind === "app" ? next.app.id : null }));
  };
  const move = (way: "up" | "down" | "left" | "right") => {
    const next = gridStep(at, tiles.length, GRID_COLS, way);
    return next === "edge" ? "edge" as const : placeAt(next);
  };
  const switchSection = (side: number) => {
    const next = sections.indexOf(section) + side;
    if (next < 0 || next >= sections.length) return "edge" as const;
    setSectionIndex(next);
  };

  const open = () => {
    if (!tile) return;
    if (tile.kind === "add" || tile.kind === "found") return setAdding(true);
    launch(tile.app);
    return "silent" as const;
  };
  const forceClose = (target: Game) => {
    void core("app_force_close", { id: target.id }).catch((error) => toast(errorText(error), "warn"));
  };

  const busy = adding || searching || !!removing || !!sheet;
  useMeanings("screen", {
    select: () => open(),
    options: () => (app ? setSheet("app") : tile ? setSheet("page") : "edge"),
    search: () => setSearching(true),
    tabs: (side) => switchSection(side),
    more: () => setSheet("page"),
    back: () => (query !== null ? setQuery(null) : false),
  }, Layer.view, active && !busy);
  useInput((action) => {
    switch (action) {
      case "left": case "right": case "up": case "down": return move(action);
      default: return false;
    }
  }, Layer.view, active && !busy);

  const hints: Hint[] = [
    ["a", !tile ? "Select" : tile.kind === "add" || tile.kind === "found" ? "Add an app" : isRunning ? "Resume" : "Open"],
    ["x", "Options"],
    hint("more", "Add an app"),
  ];
  if (sections.length > 1) hints.push([["lb", "rb"], "Sections"]);
  if (query !== null) hints.push(["b", "Show all apps"]);
  useHints(hints, Layer.view, active && !busy);

  // The app's Options, from the right.
  const pinned = !!app && pins.includes(app.id);
  const appRows: SheetRow[] = !app ? [] : [
    { id: "open", label: isRunning ? t("Resume") : t("Open"), sub: isRunning ? t("Running") : lastOpened(app), icon: SHEET_ICONS.play, run: () => launch(app) },
    ...(isRunning ? [{ id: "close", label: closing ? t("Closing…") : t("Close app"), sub: t("A closes it · hold A forces it"), icon: SHEET_ICONS.close,
      disabled: closing, run: () => void closeRunning(app.id), forGood: () => forceClose(app), forGoodLabel: t("force it closed") }] : []),
    { id: "pin", label: t("Pin"), sub: t("In Pinned, at the front of Apps"), icon: SHEET_ICONS.pin, value: pinned ? t("On") : t("Off"),
      run: () => { void setEternal({ appPins: togglePin(pins, app.id) }); return "stay" as const; } },
    { id: "more", label: t("Artwork and launch options"), sub: t("Tile, logo, background, arguments"), icon: SHEET_ICONS.sliders, chevron: true,
      run: () => useStore.setState({ gameMenu: app }) },
    ...(app.kind === "app" ? [{ id: "remove", label: t("Remove from Core"), sub: t("Uninstalls nothing"), icon: SHEET_ICONS.trash, danger: true,
      run: () => setRemoving(app) }] : []),
  ];
  const pageRows: SheetRow[] = [
    { id: "add", label: t("Add an app"), sub: t("Programs, Microsoft Store apps and websites"), icon: SHEET_ICONS.download, chevron: true, run: () => setAdding(true) },
    ...(query !== null ? [{ id: "all", label: t("Show all apps"), sub: t("Clears the search"), icon: SHEET_ICONS.list, run: () => setQuery(null) }] : []),
  ];

  // 2.5.0: one centred grid, two rows in view (a long section slides a row at a time), and one line under it.
  const firstRow = firstRowShown(at, tiles.length);
  const line = tile?.kind === "app" ? tile.app.name : tile?.kind === "found" ? t("{n} apps found", { n: found.length }) : t("Add an app");
  const lineSub = tile?.kind === "app" ? (isRunning ? null : lastOpened(tile.app))
    : tile?.kind === "found" ? t("On this PC, not in Apps yet") : t("Programs, Microsoft Store apps and websites");

  return <main className="apps-scene core-apps is-grid">
    {/* 2.4.0 (2.3.0 tour): the sections sit on the shared bar in the top bar, as Orbit's, the Library's and Emulation's
        (libraryBar.tsx): icons, the one you're on with its name on the gliding glass pill. */}
    {sections.length > 1 && <SectionRibbon active={active && !busy} preserveSpace={false} showAll coreBar label={t("Sections")} value={section}
      items={sections.map((entry) => ({ id: entry, label: t(SECTION_NAMES[entry]), icon: SECTION_ICONS[entry] }))}
      onSelect={(id) => setSectionIndex(sections.indexOf(id))} />}
    {query !== null && <p className="core-apps-search" role="status">{t(lists[section].length ? "Results for «{query}»" : "No apps match «{query}»", { query })}</p>}
    <div className="core-apps-window" aria-label={t(SECTION_NAMES[section])}>
      <div className="core-apps-grid" style={{ translate: `0 calc(${-firstRow} * (var(--core-apps-tile) + var(--core-apps-gap)))` }}>
        {tiles.map((entry, index) => {
          const focused = index === at;
          const key = entry.kind === "app" ? entry.app.id : entry.kind;
          if (entry.kind === "found") return <button key={key} type="button" className={`core-apps-found${focused ? " is-focused" : ""}`}
            onClick={() => { placeAt(index); if (focused) setAdding(true); }}>{t("{n} apps found", { n: found.length })}{CHEVRON}
            {focused && <span className="core-apps-line is-chip" aria-hidden="true" />}</button>;
          return <AppTileView key={key} tile={entry} focused={focused} running={entry.kind === "app" && running.some((r) => r.id === entry.app.id)}
            onClick={() => { placeAt(index); if (focused) open(); }} />;
        })}
      </div>
    </div>
    <div className="core-apps-focus" aria-live="polite">
      <b>{line}</b>
      {tile?.kind === "app" && isRunning ? <span className="core-apps-running"><i aria-hidden="true" />{closing ? t("Closing") : t("Running")}</span>
        : lineSub && <span className="core-apps-quiet">{lineSub}</span>}
    </div>
    {searching && <TextPrompt title={t("Search apps")} hint={t("Apps")} initial={query ?? ""} maxLength={60}
      onDone={(value) => { setSearching(false); if (value !== null) { setQuery(value.trim() || null); setPlaces({}); } }} />}
    {adding && <AddApp onClose={() => { setAdding(false); reloadFound(); }} />}
    <OptionsSheet open={sheet === "app" && !!app} context={app?.name} sections={[{ rows: appRows }]} onClose={() => setSheet(null)} />
    <OptionsSheet open={sheet === "page"} title={t("Apps")} sections={[{ rows: pageRows }]} onClose={() => setSheet(null)} />
    <AnimatePresence>{active && removing && <AppRemovalConfirmation key={removing.id} name={removing.name}
      close={() => setRemoving(null)} confirm={async () => {
        await removeAppFromAster(removing);
        if (pins.includes(removing.id)) void setEternal({ appPins: pins.filter((id) => id !== removing.id) });
        setRemoving(null);
      }} />}</AnimatePresence>
  </main>;
}

function lastOpened(app: Game) {
  return app.lastPlayed ? t("Last opened {when}", { when: agoText(app.lastPlayed * 1000) }) : t("Not opened from Core yet");
}

function AppTileView({ tile, focused, running, onClick }: { tile: Tile; focused: boolean; running: boolean; onClick: () => void }) {
  if (tile.kind === "add") return <button type="button" className={`core-apps-tile is-add${focused ? " is-focused" : ""}`} onClick={onClick} aria-label={t("Add app")} tabIndex={focused ? 0 : -1}>
    <span className="core-apps-tile-plus">{PLUS}</span>
    {focused && <span className="core-apps-line" aria-hidden="true" />}
  </button>;
  if (tile.kind !== "app") return null;
  const name = tile.app.name;
  const color = tile.app.color;
  const art = tile.app.art.squareCover?.length ? tile.app.art.squareCover : tile.app.art.icon;
  const cover = !!tile.app.art.squareCover?.length;
  return <button type="button" className={`core-apps-tile${focused ? " is-focused" : ""}`} onClick={onClick} aria-label={name} title={name} tabIndex={focused ? 0 : -1}
    style={{ "--tile": color ?? undefined } as CSSProperties}>
    {art.length ? <Img srcs={[...art]} className={cover ? "core-apps-tile-cover" : "core-apps-tile-icon"} trim={!cover} lazy
      fallback={<span className="core-apps-tile-letter">{name}</span>} /> : <span className="core-apps-tile-letter">{name}</span>}
    {running && <span className="core-apps-tile-run" aria-hidden="true" />}
    {focused && <span className="core-apps-line" aria-hidden="true" />}
  </button>;
}
