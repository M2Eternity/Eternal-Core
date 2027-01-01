// Core 4.1.0 (board M41Props; motion M41Motion4, "The mark slides, and the rows follow one by one"): Game settings in seven
// sections, in the page Aster calls Properties (GameQuickMenu.tsx). Core's rows (GameSettingsPage.tsx), Aster's, and the ways to
// this game's saves, mods, add-ons and pictures are all here, each once (gameSections.ts). Left and right moves between
// the sections and the rows, and it opens on the section he was last in. Aster mode keeps its own Properties.
import { useState, type ReactNode } from "react";
import { GameChoiceField } from "../../components/GameChoiceField";
import type { PanelRow } from "../../components/PanelList";
import { t } from "../../i18n";
import type { Game } from "../../types";
import { CORE_ROW, coreSections, openingSection, type CoreSectionId } from "./gameSections";
import { useGameSettingsRows } from "./GameSettingsPage";
import "./game-settings.css";

type Item = { id: string; label?: string; icon?: ReactNode; checked?: boolean; busy?: boolean; note?: string; value?: string; sub?: string; opens?: boolean; run: () => void };
export type CoreItem = Item & { core?: PanelRow; disabled?: boolean };

const PATHS: Record<string, ReactNode> = {
  play: <path d="M7 4v16l13 -8z" />,
  performance: <><path d="M4.6 18a9 9 0 1 1 14.8 0" /><path d="m12 14 4-5" /><circle cx="12" cy="14.5" r="1.4" /></>,
  picture: <><rect x="3" y="4" width="18" height="12.5" rx="2" /><path d="M8 20h8M12 16.5V20" /></>,
  controller: <path d="M8 7h8a4.5 4.5 0 0 1 4.3 3.2l1.2 4.5a2.1 2.1 0 0 1-3.5 2l-2.2-2.1H8.2l-2.2 2.1a2.1 2.1 0 0 1-3.5-2l1.2-4.5A4.5 4.5 0 0 1 8 7Z" />,
  saves: <path d="M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.5 1.3 3.9 3.9 0 0 1-.4 7.7z" />,
  mods: <><path d="M4 20 15 9" /><path d="M15 3.5v3M20.5 9h-3M19 5l-2 2M11 4.5l1.2 1.2M19.5 13l-1.2-1.2" /></>,
  look: <><rect x="3" y="4.5" width="18" height="15" rx="2.5" /><circle cx="8.5" cy="9.5" r="1.7" /><path d="m21 16-5-5-8.5 8.5" /></>,
  layers: <><path d="m12 4 9 4.5-9 4.5-9-4.5z" /><path d="m3.5 13 8.5 4.3L20.5 13" /></>,
  bolt: <path d="M13 3 5 13.5h6L10 21l9-11h-6.5z" />,
  chip: <><rect x="7" y="7" width="10" height="10" rx="1.5" /><path d="M10 3.5V7M14 3.5V7M10 17v3.5M14 17v3.5M3.5 10H7M3.5 14H7M17 10h3.5M17 14h3.5" /></>,
  eye: <><path d="M2.8 12S6 5.8 12 5.8 21.2 12 21.2 12 18 18.2 12 18.2 2.8 12 2.8 12z" /><circle cx="12" cy="12" r="2.8" /></>,
  mouse: <><rect x="7" y="3.5" width="10" height="17" rx="5" /><path d="M12 7v3.5" /></>,
  file: <><path d="M13.5 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8.5z" /><path d="M13.5 3.5v5h5" /></>,
  skip: <path d="M4 5v14l12-7zM20 5v14" />,
  words: <path d="M4 6h9M8.5 4v2c0 4-2 7.5-5 9M5.5 10c1.4 2.6 3.6 4.4 6.5 5.2M12.5 20l4-9.5 4 9.5M14 16.8h5" />,
  folder: <path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4l2 2.5h8A1.5 1.5 0 0 1 20.5 9.500v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.500z" />,
  check: <><circle cx="12" cy="12" r="8.5" /><path d="m8.2 12.3 2.6 2.6 5-5.4" /></>,
  link: <path d="M12 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6M11 13l9-9M15 4h5v5" />,
  cup: <path d="M8 4h8v6a4 4 0 0 1-8 0zM8 6H4.500c0 3 1.5 4.5 3.7 4.800M16 6h3.500c0 3-1.5 4.5-3.7 4.800M12 14v3.500M8.5 20h7" />,
};
const ICON_OF: Record<string, string> = {
  lossless: "layers", optiscaler: "layers", "frame-limit": "bolt", "frame-room": "bolt", "four-k": "picture", hdr: "picture", overlay: "performance",
  "power-mode": "chip", "aster-vision": "eye", "steam-way": "play", program: "file", "launch-options": "file", "skip-launcher": "skip", "mouse-on-open": "mouse",
  "controller-layout": "controller", "controller-sees": "eye", "controller-pin": "controller", "controller-buttons": "controller", emulation: "chip", emulator: "chip", hardcore: "cup", "files-move": "folder", "files-check": "check", "files-language": "words",
  "files-wiki": "link", "saves-none": "saves",
};
const NAMES: Record<CoreSectionId, string> = {
  play: "Play", performance: "Performance", picture: "Picture and sound", controller: "Controller", saves: "Saves", mods: "Mods and extras", look: "Look",
};
/** Rows of Options that belong in a section too: they stay in Options, one press away. */
const FROM_OPTIONS = ["core-romm-version", "core-second-open", "core-second-tv", "core-lights-game", "core-saves", "core-store-saves", "core-forge-profile",
  "core-forge-rom-choice", "core-dlc", "core-walkthrough"];
const FROM_ASTER = ["artwork", "theme", "curtain", "enhancements"];
const SUBS: Record<string, string> = { artwork: "Cover, background and logo", theme: "Music on the game's page", curtain: "What shows while it starts", enhancements: "Cheats, patches and texture packs" };

const LAST = "aster.core.gameSettingsSection";
const lastSection = (): string | null => { try { return localStorage.getItem(LAST); } catch { return null; } };
export function keepCoreSection(id: string) { try { localStorage.setItem(LAST, id); } catch { /* private or full: it opens on Play */ } }

const Mark = ({ name }: { name: string }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PATHS[name] ?? PATHS.file}</svg>;

function asItem(row: PanelRow, choose: (id: string) => void): CoreItem {
  const id = CORE_ROW + row.id;
  const still = row.disabled || row.readOnly;
  return { id, label: row.label, core: row, checked: row.checked, disabled: still, sub: typeof row.detail === "string" ? row.detail : undefined,
    value: typeof row.value === "string" ? row.value : undefined, run: still ? () => "edge" : row.choice ? () => choose(id) : row.run ?? (() => "edge") };
}

/** `on`: Core draws this game's settings page; `shown`: it's the page on screen. */
export function useCoreSettings(game: Game, on: boolean, shown: boolean) {
  const own = useGameSettingsRows(game, on && shown);
  const [open, setOpen] = useState<string | null>(null);
  /** Which of Aster's own pages was opened from here, so B comes back here and not to Options. */
  const [away, setAway] = useState<string | null>(null);
  const merged = (aster: readonly Item[], options: readonly Item[], actions: readonly Item[]): CoreItem[] => {
    const core = own.rows.map((row) => asItem(row, setOpen));
    const extras = [...options.filter((item) => FROM_OPTIONS.includes(item.id)), ...actions.filter((item) => FROM_ASTER.includes(item.id))
      .map((item): CoreItem => ({ ...item, sub: item.sub ?? (SUBS[item.id] && t(SUBS[item.id])), run: () => { setAway(item.id); item.run(); } }))];
    const all: CoreItem[] = [...core, ...aster, ...extras];
    if (!all.some((item) => ["core-saves", "core-store-saves", "property-cloud-saves"].includes(item.id))) all.push(asItem({
      id: "saves-none", label: t("Saves"), detail: t("Core keeps no copy of this game's saves"), readOnly: true }, setOpen));
    return all;
  };
  return {
    on, title: t("Game settings"), full: shown ? own.full : null, popins: shown ? own.popins : null, busy: on && shown && (own.busy || open !== null), open, setOpen,
    sections: (aster: readonly Item[], options: readonly Item[], actions: readonly Item[]) => coreSections(merged(aster, options, actions)),
    /** B on one of Aster's pages: whether it was opened from here. */
    returns: (page: string) => { if (away === null) return false; setAway(null); return FROM_ASTER.includes(page); },
    opening: (here: readonly { id: string }[]) => { setAway(null); return openingSection(lastSection(), here as { id: CoreSectionId }[]); },
    name: (id: string): [string, ReactNode] => [t(NAMES[id as CoreSectionId] ?? "Play"), PATHS[id]],
  };
}

/** One of Core's rows, drawn like the rows beside it, with its line of words always there. */
export function CoreSettingRow({ item, focused, open, onOpen, onClose, onSelect }: {
  item: CoreItem; focused: boolean; open: boolean; onOpen: () => void; onClose: () => void; onSelect: () => void;
}) {
  const row = item.core!;
  const icon = <Mark name={ICON_OF[row.id] ?? "file"} />;
  if (row.choice && !item.disabled) return <GameChoiceField id={item.id} label={row.label} detail={item.sub} icon={icon} value={row.choice.value}
    options={row.choice.options as { id: string; label: string }[]} selected={focused} open={open} onOpen={onOpen} onClose={onClose} onSelect={onSelect} onChoose={row.choice.onSelect} />;
  const toggle = row.checked !== undefined;
  return <button type="button" data-game-menu-action={item.id} role={toggle ? "switch" : undefined} aria-checked={row.checked} aria-disabled={item.disabled || undefined}
    className={`setting${toggle ? " game-property-toggle" : ""}${focused ? " is-focused" : ""}`} onFocus={onSelect} onClick={() => { onSelect(); item.run(); }}>
    <span className="game-menu-mark">{icon}</span>
    <span className="setting-label">{row.label}{item.sub && <span className="core-option-sub">{item.sub}</span>}</span>
    {item.value && <span className="setting-value">{item.value}</span>}
    {toggle ? <span aria-hidden="true" className={`switch${row.checked ? " on" : ""}`}><span /></span>
      : !item.disabled && <span className="game-property-end"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg></span>}
  </button>;
}

/** The mark that slides from section to section. */
export function CoreSectionMark({ at }: { at: number }) {
  return <i className="core-section-mark" aria-hidden="true" style={{ "--core-at": at } as React.CSSProperties} />;
}
