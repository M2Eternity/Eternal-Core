// Core 4.1.0 (board M41Menu, "In Core's menus"): what each button does outside games, one list and nothing hidden. A map he made
// here wins; otherwise a change in Buttons and sticks comes along (menuMap.ts), and the row says which of the two it is. It was the
// old controller sheet's "Buttons in Core"; the maps he made there are the very same ones (`eternal.buttonMaps`).
import { useEffect, useState } from "react";
import { useHints } from "../../../components/Hints";
import { t } from "../../../i18n";
import { Layer, useInput } from "../../../input";
import { toast } from "../../../store";
import { buttonMap, changedButtons, remapKey, REMAP_ACTIONS, REMAPPABLE, resetButtons, setButton } from "../../devices/remap";
import { eternalSettings, setEternal, useEternal } from "../../settings";
import { OptionsSheet, SHEET_ICONS } from "../../ui/OptionsSheet";
import { nameOf, padFor } from "../controls";
import { keepsOwnButtons, menuMap } from "../menuMap";
import { closeControlPage, type ControlPageOptions } from "../open";
import { ChoiceLayer, Icon, MenuPage, PadPicture, useEntries, useHere, useLayout, usePads, type Choosing } from "./parts";

const PRIORITY = Layer.page;

export function MenusPage({ active, options }: { active: boolean; options: ControlPageOptions }) {
  const here = useHere(active);
  const entries = useEntries(usePads(here));
  const entry = entries.find((item) => item.id === options.pad) ?? entries.find((item) => item.kind === options.kind) ?? entries[0];
  const maps = useEternal("buttonMaps");
  const resting = useEternal("buttonMapsOff");
  const withProfiles = useEternal("controlMenus");
  const { profile } = useLayout(entry?.kind, null);
  const [at, setAt] = useState(0);
  const [list, setList] = useState<Choosing | null>(null);
  const [sheet, setSheet] = useState(false);
  const def = padFor(entry?.kind);
  const key = entry ? remapKey(entry.vendor, entry.product, entry.name) : null;
  const own = key ? maps[key] ?? {} : {};
  const off = !!key && resting.includes(key);
  const map = buttonMap(key);
  const fromProfile = withProfiles && entry && !keepsOwnButtons(entry.kind) ? menuMap(profile) : null;
  const buttons = REMAPPABLE.filter(([, standard]) => def.names.some(([id]) => id === standard));
  const words = (action: string) => t(REMAP_ACTIONS.find(([id]) => id === action)?.[1] ?? action);
  const rows = buttons.map(([index, standard]) => {
    const mine = !off && own[String(index)] !== undefined;
    const theirs = fromProfile?.get(index);
    return { index, name: nameOf(def, standard), value: mine ? words(map[index]) : theirs ? words(theirs) : words(standard), from: mine ? t("Your own map") : theirs ? t("From Buttons and sticks") : "" };
  });
  useEffect(() => { if (at >= rows.length) setAt(Math.max(0, rows.length - 1)); }, [rows.length, at]);
  const change = (index: number) => {
    if (!key) return;
    setList({ title: t("{button} in Core's menus", { button: rows.find((row) => row.index === index)?.name ?? "" }), selected: off ? undefined : map[index], items: REMAP_ACTIONS.map(([value, label]) => ({ value, label: t(label) })),
      pick: (value) => {
        setList(null);
        void setButton(key, index, value as Parameters<typeof setButton>[2]).then((done) => {
          // Core 3.4.0 (code check 55): a change that would leave no Select or Back button isn't made.
          if (done === false) toast(t("Another button needs to do Select (A) and Back (B) first."), "warn");
          else if (off) void setEternal({ buttonMapsOff: eternalSettings().buttonMapsOff.filter((item) => item !== key) });
        });
      } });
  };
  const free = here && !list && !sheet;
  useInput((action) => {
    if (action === "home" || action === "y") return false;
    if (action === "b") { closeControlPage(); return; }
    if (action === "x" || action === "menu") { setSheet(true); return; } // meaning: options
    if (action === "up" || action === "down") { const next = at + (action === "up" ? -1 : 1); if (next < 0 || next >= rows.length) return "edge"; setAt(next); return; }
    if (action === "a" && rows[at]) { change(rows[at].index); return; }
    return "silent";
  }, PRIORITY, free);
  useHints([["a", "Change"], ["x", "Options"], ["b", "Back"]], PRIORITY, free);
  const focused = buttons[at]?.[1];
  const changed = changedButtons(key);
  return <MenuPage over={entry?.name ?? t("Core Control")} title={t("In Core's menus")} className="core-cm-menus">
    <OptionsSheet open={sheet && here} title={t("Options")} context={entry?.name} onClose={() => setSheet(false)} sections={[{ rows: [
      { id: "on", label: t("Your own menu map"), sub: changed ? t("{n} changed, kept exactly", { n: changed }) : t("Nothing changed here yet"), icon: SHEET_ICONS.list, value: changed && !off ? t("On") : t("Off"), disabled: !changed,
        run: () => { if (key) void setEternal({ buttonMapsOff: off ? resting.filter((item) => item !== key) : [...resting, key] }); return "stay"; } },
      { id: "reset", label: t("Put every button back"), sub: t("Takes your own map off this controller"), icon: SHEET_ICONS.undo, disabled: !changed, danger: true, run: () => { if (key) void resetButtons(key); } },
    ] }]} />
    <p className="core-cm-lead">{off ? t("Your own map is off. The buttons do their usual jobs.") : t("Games never see this. In a game, its layout in Buttons and sticks counts.")}</p>
    {entry && <div className="core-cm-left"><PadPicture kind={entry.kind} padKey={entry.pad?.key} focused={focused} width={720} height={520} /></div>}
    <div className="core-cm-list">
      {rows.map((row, n) => <button key={row.index} type="button" tabIndex={-1} onClick={() => { setAt(n); change(row.index); }} className={`core-cm-row is-plain${n === at ? " is-focused" : ""}`}>
        <b className="core-cm-key">{row.name}</b><span><strong>{row.value}</strong>{row.from && <small>{row.from}</small>}</span><Icon name="chevron" className="core-cm-go" />
      </button>)}
    </div>
    <ChoiceLayer list={list} active={here} priority={PRIORITY + 5} onClose={() => setList(null)} />
  </MenuPage>;
}
