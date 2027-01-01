// Core 4.1.0 (board M41Sort, "Start: Sort and filter"): one sheet for every Library and Emulation page. The order, then the
// filters, every change at once and kept for that page; a console's own options (emulator, picture, saves, system files) one
// step down in the same sheet; on Other stores it changes store, which L2 and R2 used to do. No saved views, as he decided.
import { useState } from "react";
import { t } from "../../i18n";
import { sourceLabel } from "../../store";
import type { Game } from "../../types";
import { resetLibraryView, setLibraryView, type LibrarySort, type LibraryView, type LibraryViewOptions, type StoredLibraryView } from "../../views/libraryView";
import { emulationConsoleName } from "../../components/EmulationConsoleMark";
import { rommSignedIn, useCoreSecrets } from "../coreApi";
import { consoleShortName } from "../emulation/consoleShort";
import { useConsolePage } from "../emulation/consolePage";
import { moveTabRow } from "../emulation/tabs";
import { ALL_STORES, coreStoreChoices, OTHER_STORES } from "../library";
import { eternalSettings, setEternal, useEternal } from "../settings";
import { OptionsSheet, SHEET_ICONS, sheetIcon, type SheetRow } from "../ui/OptionsSheet";
import { BEAT_WORDS, sourceKey, type Beat, type CoreFilters } from "./filterRules";
import { consoleOf, coreChanges, hoursUnknown, resetCoreView, setCoreFilter } from "./view";

/** The orders by the words the line uses, and in full in the sheet's list. */
export const SORT_WORDS: Record<LibrarySort, string> = {
  az: "Name", za: "Name, Z to A", played: "Last played", playtime: "Most played", added: "Recently added",
  newest: "Newest first", oldest: "Oldest first", size: "Largest first", smallest: "Smallest first",
};
const SORT_DETAIL: Partial<Record<LibrarySort, string>> = { newest: "By release date", oldest: "By release date", size: "Space on the drive", smallest: "Space on the drive", playtime: "Hours played" };

const ICONS = {
  sort: sheetIcon("M4 7h16M4 12h11M4 17h6"),
  first: SHEET_ICONS.download,
  source: sheetIcon(<><path d="M4 5h7l9 9-6.5 6.5L4.5 11.5z" /><circle cx="8.5" cy="9" r="1.3" /></>),
  beat: sheetIcon(<><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>),
  here: sheetIcon(<><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>),
  fresh: sheetIcon("M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18.5 16v4M16.5 18h4"),
  pad: sheetIcon(<><rect x="3" y="7" width="18" height="11" rx="4" /><path d="M8 11v3M6.5 12.5h3M15.5 11.5h.01M17.5 13.5h.01" /></>),
  favorite: SHEET_ICONS.star,
  server: sheetIcon("M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 9.6 4.2 4.2 0 0 0 7 18Z"),
  options: SHEET_ICONS.sliders,
  move: SHEET_ICONS.move,
  reset: SHEET_ICONS.undo,
};

/** A page's filters as the line names them. */
export function filterNames(id: string, entry: object, view: LibraryView, core: CoreFilters | undefined, onlyHere: boolean): string[] {
  const names: string[] = [];
  if (!view.show.uninstalled) names.push("Installed");
  if (!view.show.installed) names.push("Not installed");
  if (view.show.favorites) names.push("Favorites");
  if (core?.source) names.push(sourceName(core.source, entry));
  if (core?.here || (onlyHere && consoleOf(id))) names.push("On this PC");
  if (core?.fresh) names.push("Not started");
  if (core?.pad) names.push("With a controller");
  if (core?.beat) names.push(BEAT_WORDS[core.beat]);
  return names;
}
function sourceName(source: string, entry: object): string {
  const store = coreStoreChoices(entry).find((choice) => choice.id === source);
  if (store) return store.label;
  if (source.startsWith("console:")) { const id = source.slice(8); return consoleShortName(id, emulationConsoleName(id)); }
  return sourceLabel({ source, sourceId: "" } as unknown as Game);
}

type Page = "sort" | "source" | "beat" | "installed";
export function SortSheet({ id, entry, games, view, options, stored, initial, onClose }: {
  id: string;
  /** Library's own entry for the page (Other stores keeps its stores on it). */
  entry: object;
  /** The page's games before any filter. */
  games: readonly Game[];
  view: LibraryView; options: LibraryViewOptions; stored: StoredLibraryView | undefined;
  initial: "sort" | "filter"; onClose: () => void;
}) {
  const [page, setPage] = useState<Page | null>(null);
  const below = useConsolePage((state) => state.step && state.options !== null); // the console's own options, one step down: B there comes back here
  const [from, setFrom] = useState<string>(initial === "filter" ? "source" : "sort");
  const core = stored?.core ?? {};
  const console = consoleOf(id);
  const emulation = id.startsWith("emulation:");
  const onlyHere = useEternal("consoleOnlyHere").includes(console ?? "");
  const server = useEternal("rommServerGames");
  const url = useEternal("rommUrl");
  const signedIn = rommSignedIn(useCoreSecrets((state) => state.set));
  const go = (next: Page) => { setFrom(next); setPage(next); return "stay" as const; };
  const filter = (patch: CoreFilters) => { setCoreFilter(id, patch); return "stay" as const; };
  const word = (on: boolean) => t(on ? "On" : "Off");

  const unknown = core.beat ? hoursUnknown(games) : 0;
  const stores = coreStoreChoices(entry);
  const sources: [string, string][] = id === OTHER_STORES ? stores.filter((choice) => choice.id !== ALL_STORES).map((choice) => [choice.id, t(choice.label)])
    : console ? [] : [...new Set(games.map(sourceKey))].map((key): [string, string] => [key, sourceName(key, entry)]).sort((a, b) => a[1].localeCompare(b[1]));
  const installed = !view.show.installed ? "Not installed" : !view.show.uninstalled ? "Installed" : "All";
  const tab = moveTabRow(id, onClose);
  const changed = coreChanges(stored) > 0 || onlyHere || !!stored && Object.keys(stored).length > 0;

  const rows: SheetRow[] = [
    { id: "sort", icon: ICONS.sort, label: t("Sort by"), value: t(SORT_WORDS[view.sort]), chevron: true, run: () => go("sort") },
    ...(options.first ? [{ id: "first", icon: ICONS.first, label: t(emulation ? "On this PC first" : "Installed first"), value: word(view.first),
      run: () => { setLibraryView(id, { first: !view.first }); return "stay" as const; } }] : []),
  ];
  const filters: SheetRow[] = [
    ...(sources.length > 1 ? [{ id: "source", icon: ICONS.source, label: t("Console or store"), value: core.source ? t(sourceName(core.source, entry)) : t("All"), chevron: true, run: () => go("source") }] : []),
    ...(options.shows.includes("installed") ? [{ id: "installed", icon: ICONS.here, label: t("Installed"), value: t(installed), chevron: true, run: () => go("installed") }] : []),
    ...(emulation ? [{ id: "here", icon: ICONS.here, label: t("Only on this PC"), value: word(console ? onlyHere : !!core.here),
      run: () => {
        if (!console) return filter({ here: !core.here });
        const list = eternalSettings().consoleOnlyHere.filter((entry) => entry !== console);
        void setEternal({ consoleOnlyHere: onlyHere ? list : [...list, console] });
        return "stay" as const;
      } }] : []),
    { id: "beat", icon: ICONS.beat, label: t("Time to beat"), value: core.beat ? t(BEAT_WORDS[core.beat]) : t("Any"), chevron: true,
      sub: core.beat && unknown > 0 ? t(unknown === 1 ? "1 game still being looked up" : "{n} games still being looked up", { n: unknown }) : undefined, run: () => go("beat") },
    { id: "fresh", icon: ICONS.fresh, label: t("Not started"), value: word(!!core.fresh), run: () => filter({ fresh: !core.fresh }) },
    ...(emulation ? [] : [{ id: "pad", icon: ICONS.pad, label: t("Plays with a controller"), value: word(!!core.pad), run: () => filter({ pad: !core.pad }) }]),
    ...(options.shows.includes("favorites") ? [{ id: "favorites", icon: ICONS.favorite, label: t("Favorites only"), value: word(view.show.favorites),
      run: () => { setLibraryView(id, { show: { favorites: !view.show.favorites } }); return "stay" as const; } }] : []),
    ...(emulation && url && signedIn ? [{ id: "server", icon: ICONS.server, label: t("Games on your RomM server"), value: word(server),
      run: () => { void setEternal({ rommServerGames: !server }); return "stay" as const; } }] : []),
  ];
  const more: SheetRow[] = [
    ...(console ? [{ id: "console", icon: ICONS.options, label: t("Console options"), sub: t("Emulator, picture, saves and your server"), chevron: true,
      run: () => { setFrom("console"); useConsolePage.setState({ options: console, step: true }); return "stay" as const; } }] : []),
    ...(tab ? [{ id: "move", icon: ICONS.move, label: t("Move this tab"), run: tab.run }] : []),
    { id: "reset", icon: ICONS.reset, label: t("Back to how it was"), disabled: !changed, run: () => { resetLibraryView(id); resetCoreView(id); return "stay" as const; } },
  ];

  const choices = (list: readonly [string, string, string?][], chosen: string, pick: (id: string) => void): SheetRow[] =>
    list.map(([key, label, sub]) => ({ id: key, label, sub, chosen: key === chosen, run: () => { pick(key); } }));
  const pages: Record<Page, { title: string; rows: SheetRow[]; chosen: string }> = {
    sort: { title: "Sort by", chosen: view.sort, rows: choices(options.sorts.map((sort) => [sort, t(SORT_WORDS[sort]), SORT_DETAIL[sort] && t(SORT_DETAIL[sort]!)]), view.sort,
      (key) => setLibraryView(id, { sort: key as LibrarySort, ...(options.first ? { first: view.first } : {}) })) },
    source: { title: "Console or store", chosen: core.source ?? "", rows: choices([["", t("All")], ...sources], core.source ?? "", (key) => { filter({ source: key || undefined }); }) },
    installed: { title: "Installed", chosen: installed, rows: choices([["All", t("All")], ["Installed", t("Installed")], ["Not installed", t("Not installed")]], installed,
      (key) => setLibraryView(id, { show: { installed: key !== "Not installed", uninstalled: key !== "Installed" } })) },
    beat: { title: "Time to beat", chosen: core.beat ?? "", rows: choices([["", t("Any")], ...Object.entries(BEAT_WORDS).sort(([a], [b]) => Number(a === "more") - Number(b === "more") || Number(a) - Number(b)).map(([key, label]): [string, string] => [key, t(label)])],
      core.beat ?? "", (key) => { filter({ beat: (key || undefined) as Beat | undefined }); }) },
  };
  const shown = page ? pages[page] : null;
  return <OptionsSheet open={!below} title={t(shown?.title ?? "Sort and filter")} page={page ?? "root"} context={shown ? undefined : t("For this page")}
    sections={shown ? [{ rows: shown.rows }] : [{ rows }, { title: t("Show"), rows: filters }, { rows: more }]}
    initialId={shown ? shown.chosen : from === "source" && !filters.some((row) => row.id === "source") ? filters[0]?.id : from}
    onClose={() => page ? setPage(null) : onClose()} />;
}
