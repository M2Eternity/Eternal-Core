// Core 4.1.0 (board M41Menu, drawing 97, "One menu for every controller"): Core Control opens on his controllers, the rows of the
// one in focus under them. Settings › Controllers and a controller's button in the Control Center open here; the old controller
// sheet is gone (menuRows.ts OLD_ROWS says where each of its rows went). A on a controller opens its page: its picture grows, the
// rows follow, and B plays it backwards (M41Motion). Each controller shows only the rows it has. Every other page of Core Control
// opens from here and B comes back (../open.ts).
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { UnpairConfirmation } from "../../../components/DevicesPanel";
import { useHints } from "../../../components/Hints";
import { t } from "../../../i18n";
import { Layer, useInput } from "../../../input";
import { patchAster } from "../../../aster";
import { toast, useStore } from "../../../store";
import type { ConnectedController } from "../../../api";
import { BluetoothPanelHost, openBluetoothPanel, useBluetoothPanel } from "../../controlCenter/bluetoothPanel";
import { core } from "../../coreApi";
import { remapKey, buttonMap, setButton } from "../../devices/remap";
import { useWiimote } from "../../devices/wiimote";
import { CURVE, SEC } from "../../look/motion";
import { identify } from "../../pads/identify";
import { eternalSettings, setEternal, useEternal } from "../../settings";
import { OptionsSheet, SHEET_ICONS, type SheetRow } from "../../ui/OptionsSheet";
import { useControl } from "../api";
import { ControlPage } from "../ControlPage";
import { AskPadSheet, useAskPad } from "../identify/AskPad";
import { FEELS, label, PAD_MODES, TICKS } from "../gyro/model";
import { closeControlPage, goControl, useControlPage, viewOf, type ControlPageOptions } from "../open";
import { isWiiKey } from "../wiiPads";
import { batteryOf, changesOf, connectionOf, makeFirstPlayer, nextPlayerPlace, useBatteries, useConnections, usePadVariant } from "../widgetModel";
import { padFor } from "../controls";
import { CopyPage } from "./CopyPage";
import { useUndo } from "./copyUndo";
import { HearPage } from "./HearPage";
import { lastUsed, shortDate } from "./known";
import { MenusPage } from "./MenusPage";
import { rowsFor, stepRow, type RowId } from "./menuRows";
import { MOTION_WORDS, nameOf as motionName } from "./motionNames";
import { MotionPage } from "./MotionPage";
import { NewPad } from "./NewPad";
import { connectionTip } from "./newSteps";
import { Icon, MenuPage, PadPicture, useEntries, useHere, useLayout, usePads, type Entry } from "./parts";
import { SeesPage } from "./SeesPage";

/** Core Control, whichever page it's on. */
export function ControlMenu({ active }: { active: boolean }) {
  const options = useControlPage((state) => state.options);
  const view = viewOf(options);
  const PAGES = { menu: MenuHub, buttons: Buttons, menus: MenusPage, motion: MotionPage, sees: SeesPage, copy: CopyPage, hear: HearPage, new: NewPad } as const;
  const Page = PAGES[view];
  return <motion.div className="core-cm-root" exit={{ opacity: 0 }} transition={{ duration: SEC.base, ease: CURVE.in }}>
    <AnimatePresence initial={false}><Page key={view} active={active} options={options} /></AnimatePresence>
  </motion.div>;
}
/** Buttons and sticks: the page Core Control always had, for every game or just one. */
function Buttons({ active }: { active: boolean; options: ControlPageOptions }) { return <ControlPage active={useHere(active)} />; }

const PRIORITY = Layer.page;
const CARD = 27.7; // rem from one card to the next
const LINE = 5.5; // rem from one row to the next
const SHOWN = 4;
type Drawn = { icon: string; label: string; sub: string; value?: string; run: () => void; info?: boolean };
const LIGHTS = [["accent", "Core crimson"], ["cyan", "Jarvis cyan"], ["purple", "Purple"], ["white", "White"], ["off", "Off"]] as const;
const BRIGHTNESS = [["low", "Low"], ["medium", "Medium"], ["high", "High"]] as const;
const STRENGTHS = [0, 50, 100, 150];
const strengthWord = (n: number) => n <= 0 ? "Off" : n <= 60 ? "Low" : n <= 110 ? "Medium" : "Strong";
const next = <T,>(list: readonly T[], now: T) => list[(list.indexOf(now) + 1) % list.length];

type Check = { key: string; kind: string; savedAt: number; parts: { state: string }[] };
type Memory = { zone: "cards" | "rows"; row: RowId | null; opened: boolean };
/** Where he was, kept while Core Control stays open, so B from a page lands on its row. */
let memory: (Memory & { pad: string }) | null = null;

function MenuHub({ active, options }: { active: boolean; options: ControlPageOptions }) {
  const here = useHere(active);
  const reduced = !!useReducedMotion();
  const pads = usePads(here);
  const entries = useEntries(pads);
  const back = memory && (!options.pad || options.pad === memory.pad) ? memory : null;
  const [picked, setPicked] = useState<string | null>(options.pad ?? null);
  const [zone, setZone] = useState<"cards" | "rows">(back?.zone ?? "cards");
  const [rowId, setRowId] = useState<RowId | null>(back?.row ?? null);
  const [opened, setOpened] = useState(back?.opened ?? false);
  useEffect(() => { memory = null; }, []);
  const at = Math.max(0, entries.findIndex((entry) => entry.id === picked));
  const entry: Entry | undefined = entries[at];
  const pad = entry?.pad ?? null;
  const kind = entry?.kind;

  const batteries = useBatteries();
  const connections = useConnections(here);
  const remotes = useWiimote((state) => state.remotes);
  const remote = pad && isWiiKey(pad.key) ? remotes.find((item) => `wiimote:${item.slot}` === pad.key) : undefined;
  const connected: ConnectedController | undefined = pad ? connections.find((item) => item.vendorId === pad.vendor && item.productId === pad.product) : undefined;
  const { profile, edit } = useLayout(kind, null);
  const [checks, setChecks] = useState<Check[]>([]);
  useEffect(() => { let live = true; void core<Check[]>("pad_check_list").then((list) => { if (live) setChecks(list); }).catch(() => {}); return () => { live = false; }; }, []);
  const [sheet, setSheet] = useState<null | "options" | "light" | "feel">(null);
  const [unpairing, setUnpairing] = useState<ConnectedController | null>(null);
  const ask = useAskPad(pads, pad, here && !isWiiKey(pad?.key));
  const [variant, setVariant] = usePadVariant(pad?.key);
  const state = useControl((s) => s.state);
  const undo = useUndo();

  const maps = useEternal("buttonMaps");
  const resting = useEternal("buttonMapsOff");
  const swapped = useEternal("nintendoSwap");
  const light = useEternal("lightBar");
  const bright = useEternal("lightBrightness");
  const mic = useEternal("controllerMic");
  const pointer = useEternal("wiimotePointer");
  const held = useEternal("wiimoteHeld");
  const buzz = useEternal("wiimoteBuzz");
  const taps = useStore((s) => s.settings?.aster?.padHaptics !== false);
  const key = entry ? remapKey(entry.vendor, entry.product, entry.name) : null;
  const map = key ? maps[key] : undefined;
  const mapOn = !!map && !resting.includes(key!);
  const family = entry ? identify(entry.vendor, entry.product, entry.name).family : "xbox";

  const leave = (view: Parameters<typeof goControl>[0], to: Omit<ControlPageOptions, "view"> = {}) => {
    memory = { zone, row: rowId, opened, pad: entry?.id ?? "" };
    goControl(view, { pad: pad?.key ?? null, kind, ...to }, { pad: entry?.id ?? null });
  };
  const check = entry && checks.find((item) => item.key.split("|")[0] === entry.kind && (entry.kind !== "generic" || item.key.includes(`${entry.vendor.toString(16).padStart(4, "0")}:`)));
  const silent = check?.parts.filter((part) => part.state === "silent").length ?? 0;
  const padMode = (id: string) => t(label(PAD_MODES, profile?.pads?.[id]?.mode ?? "none"));
  const needsOn = (run: () => void) => () => { if (pad) run(); else toast(t("Switch this controller on first"), "info"); };
  const swapAB = () => {
    if (family === "nintendo") return void setEternal({ nintendoSwap: !swapped });
    if (key) void setButton(key, 0, buttonMap(key)[0] === "b" ? "a" : "b").then(() => setEternal({ buttonMapsOff: eternalSettings().buttonMapsOff.filter((item) => item !== key) }));
  };
  const changes = kind && profile ? changesOf(padFor(kind), profile).length : 0;
  const draw: Record<RowId, () => Drawn> = {
    buttons: () => kind === "guitar" ? { icon: "pad", label: t("Frets, strum and whammy"), sub: t("For every game"), run: needsOn(() => leave("buttons")) }
      : { icon: "pad", label: t("Buttons and sticks"), sub: t("For every game, or just one"), value: changes ? t(changes === 1 ? "1 changed" : "{n} changed", { n: changes }) : t("Every game"), run: needsOn(() => leave("buttons")) },
    motion: () => ({ icon: "aim", label: t("Motion"), sub: t("Aim by tilting"), value: t(MOTION_WORDS[motionName(kind!, profile?.gyro)]), run: () => leave("motion") }),
    trackpads: () => ({ icon: "touch", label: t("Trackpads"), sub: t("Left and right"), value: padMode("trackpad_l") === padMode("trackpad_r") ? padMode("trackpad_l") : `${padMode("trackpad_l")} · ${padMode("trackpad_r")}`, run: needsOn(() => leave("buttons", { control: "m3:trackpad_l" })) }),
    touchpad: () => ({ icon: "touch", label: t("Touchpad"), sub: t("In games. Its press is Jarvis in Core"), value: padMode("touchpad"), run: needsOn(() => leave("buttons", { control: "m3:touchpad" })) }),
    light: () => ({ icon: "light", label: t("Light bar"), sub: t("Its colour, and how bright"), value: t(LIGHTS.find(([id]) => id === light)?.[1] ?? "Off"), run: () => setSheet("light") }),
    mic: () => ({ icon: "mic", label: t("Microphone"), sub: t("Yours while it's plugged in. A mic you pick always wins"), value: mic ? t("On") : t("Off"), run: () => void setEternal({ controllerMic: !mic }) }),
    menus: () => ({ icon: "grid", label: t("In Core's menus"), sub: t("What each button does outside games"), value: mapOn ? t("Your own") : t("As usual"), run: () => leave("menus") }),
    ab: () => family === "nintendo"
      ? { icon: "swap", label: t("A and B"), sub: t("Nintendo puts them the other way round"), value: swapped ? t("As printed") : t("By place"), run: swapAB }
      : { icon: "swap", label: t("A and B"), sub: t("Nintendo puts them the other way round"), value: mapOn && map?.["0"] === "b" ? t("Swapped") : t("As usual"), run: swapAB },
    ownmap: () => ({ icon: "pen", label: t("Your own menu map"), sub: t("Kept exactly as you made it"), value: mapOn ? t("On") : t("Off"),
      run: () => { if (key) void setEternal({ buttonMapsOff: mapOn ? [...resting, key] : resting.filter((item) => item !== key) }); } }),
    feel: () => ({ icon: "wave", label: t("Feel"), sub: kind === "steam2026" ? t("Rumble and the trackpads' clicks") : t("Rumble"), value: profile ? t(strengthWord(profile.rumble.strength)) : undefined, run: () => setSheet("feel") }),
    check: () => ({ icon: "check", label: t("Check it"), sub: t("Buttons, battery and connection"), value: check ? silent ? t(silent === 1 ? "1 part didn't answer" : "{n} parts didn't answer", { n: silent }) : t("Fine on {date}", { date: shortDate(check.savedAt * 1000) }).replace("on Today", "today") : t("Not yet"),
      run: needsOn(() => leave("buttons", { tester: true })) }),
    hear: () => ({ icon: "ear", label: t("What emulators hear"), sub: t("One check for each console"), run: () => leave("hear") }),
    copy: () => ({ icon: "copy", label: t("Copy a layout"), sub: t("From another controller of yours"), run: () => leave("copy") }),
    unpair: () => ({ icon: "link", label: t("Unpair"), sub: t("Forgets it on this PC"), run: () => { if (connected) setUnpairing(connected); } }),
    pointer: () => ({ icon: "aim", label: t("Pointer"), sub: t("Aim at the screen and press A where it points"), value: pointer ? t("On") : t("Off"), run: () => void setEternal({ wiimotePointer: !pointer }) }),
    held: () => ({ icon: "remote", label: t("Held"), sub: t("Sideways, 2 and 1 are A and B"), value: held === "sideways" ? t("Sideways") : t("Upright"), run: () => void setEternal({ wiimoteHeld: held === "sideways" ? "upright" : "sideways" }) }),
    nunchuk: () => ({ icon: "link", label: t("With a Nunchuk"), sub: t("Its stick moves, C is L1 and Z is R1"), value: remote?.nunchuk ? t("Connected") : t("Not plugged in"), run: () => {}, info: true }),
    buzz: () => ({ icon: "wave", label: t("A small buzz in Core's menus"), sub: t("Only in your hand, never in a game"), value: buzz ? t("On") : t("Off"), run: () => void setEternal({ wiimoteBuzz: !buzz }) }),
  };
  const rows = useMemo(() => kind ? rowsFor({ kind, nintendo: family === "nintendo", ownMap: !!map && Object.keys(map).length > 0, paired: !!connected?.bluetoothId }) : [],
    [kind, family, map, connected?.bluetoothId]);
  const rowAt = Math.max(0, rows.indexOf(rowId as RowId));
  const columns = opened ? 1 : 2;
  const inRows = zone === "rows" && rows.length > 0;

  const pairing = useBluetoothPanel((state) => state.open);
  const busy = !here || !!sheet || !!unpairing || ask.shown || pairing;
  const close = () => { if (opened) { setOpened(false); setZone("cards"); return; } closeControlPage(); };
  useInput((action) => {
    if (action === "home" || action === "y" || action === "lb" || action === "rb") return false;
    if (action === "b") { close(); return; }
    if (action === "x") { setSheet("options"); return; } // meaning: options
    if (action === "menu") { setSheet("options"); return; } // meaning: more
    if (!entry) return "silent";
    if (action === "up" || action === "down" || action === "left" || action === "right") {
      if (!inRows) {
        if (action === "down") { if (!rows.length) return "edge"; setZone("rows"); setRowId(rows[0]); return; }
        if (action === "up") return "edge";
        const to = entries[at + (action === "left" ? -1 : 1)];
        if (!to) return "edge";
        setPicked(to.id); setRowId(null); return;
      }
      const to = stepRow(rowAt, rows.length, action, columns);
      if (to === "edge") return "edge";
      if (to === "out") { if (opened) return "edge"; setZone("cards"); return; }
      setRowId(rows[to]); return;
    }
    if (action === "a") {
      if (!inRows) { setPicked(entry.id); setOpened(true); setZone("rows"); setRowId(rows[0] ?? null); return; }
      const drawn = draw[rows[rowAt]]();
      if (drawn.info) return "edge";
      drawn.run(); return;
    }
    return "silent";
  }, PRIORITY, !busy);
  useHints([["a", inRows ? "Select" : "Open"], ["x", "Options"], ["b", "Back"]], PRIORITY, !busy);

  const optionRows: SheetRow[] = !entry ? [] : [
    ...(pad && !isWiiKey(pad.key) && pads.filter((item) => item.kind !== "wiimote").length > 1 ? [{ id: "player", label: t("Player"), sub: t("A moves it on. The others move along"), icon: SHEET_ICONS.list, value: pad.player ? t("Player {n}", { n: pad.player }) : t("None"),
      run: () => { const real = pads.filter((item) => item.kind !== "wiimote"); if (pad.player) nextPlayerPlace(real, pad.key); else makeFirstPlayer(real, pad.key); return "stay" as const; } }] : []),
    ...(pad && ask.canAsk ? [{ id: "which", label: t("Which controller is this?"), sub: t("Tell Core which of yours it is"), icon: SHEET_ICONS.list, run: () => { ask.open(); } }] : []),
    ...(pad && kind !== "wiimote" && kind !== "guitar" ? [{ id: "steps", label: t("Set it up again"), sub: t("Three short steps"), icon: SHEET_ICONS.play, run: () => leave("new") }] : []),
    ...(pad && isWiiKey(pad.key) ? [{ id: "drawn", label: t("Drawn as"), sub: t("A changes it"), icon: SHEET_ICONS.list, value: variant === "lego" ? t("LEGO Wii Remote") : t("Standard Wii Remote"),
      run: () => { setVariant(variant === "lego" ? "red" : "lego"); return "stay" as const; } }] : []),
    ...(undo.row ? [undo.row] : []),
    { id: "pair", label: t("Pair a controller"), sub: t("Opens Bluetooth pairing"), icon: SHEET_ICONS.list, run: openBluetoothPanel },
  ];
  const lightRows: SheetRow[] = [
    ...LIGHTS.map(([id, name]): SheetRow => ({ id, label: t(name), sub: id === "accent" ? t("Follows the accent colour you chose") : undefined, chosen: light === id, run: () => { void setEternal({ lightBar: id }); return "stay"; } })),
    { id: "bright", label: t("Brightness"), sub: t("A changes it"), icon: <Icon name="light" />, value: t(BRIGHTNESS.find(([id]) => id === bright)?.[1] ?? "High"), disabled: light === "off",
      run: () => { void setEternal({ lightBrightness: next(BRIGHTNESS.map(([id]) => id), bright) }); return "stay"; } },
  ];
  const ticks = profile?.pads?.trackpad_r?.ticks ?? profile?.pads?.trackpad_l?.ticks ?? "light";
  const feelRows: SheetRow[] = !profile ? [] : [
    { id: "strength", label: t("Rumble strength"), sub: t("In every game without a layout of its own"), icon: <Icon name="wave" />, value: t(strengthWord(profile.rumble.strength)),
      run: () => { const now = STRENGTHS.find((n) => strengthWord(n) === strengthWord(profile.rumble.strength)) ?? 100; void edit((draft) => { draft.rumble.strength = next(STRENGTHS, now); }); return "stay"; } },
    { id: "kind", label: t("Rumble feel"), sub: t(FEELS.find(([id]) => id === (profile.rumble.feel ?? "sent"))?.[2] ?? ""), icon: <Icon name="wave" />, value: t(label(FEELS, profile.rumble.feel ?? "sent")),
      run: () => { void edit((draft) => { draft.rumble.feel = next(FEELS.map(([id]) => id), draft.rumble.feel ?? "sent"); }); return "stay"; } },
    ...(kind === "steam2026" ? [{ id: "ticks", label: t("Trackpad clicks"), sub: t("As your thumb moves, once a trackpad has a job"), icon: <Icon name="touch" />, value: t(label(TICKS, ticks)), disabled: !profile.pads?.trackpad_l && !profile.pads?.trackpad_r,
      run: () => { const to = next(TICKS.map(([id]) => id), ticks); void edit((draft) => { for (const tune of [draft.pads?.trackpad_l, draft.pads?.trackpad_r]) if (tune) tune.ticks = to; }); return "stay" as const; } }] : []),
    ...(kind === "dualsense" ? [{ id: "taps", label: t("A light tap as you move"), sub: t("In Core's menus"), icon: <Icon name="pad" />, value: taps ? t("On") : t("Off"), run: () => { void patchAster({ padHaptics: !taps }); return "stay" as const; } }] : []),
    { id: "try", label: t("Try it"), sub: t("A short rumble now"), icon: SHEET_ICONS.play, disabled: !pad, run: () => { if (pad) void core("pad_check_rumble", { id: pad.id }).catch(() => {}); return "stay"; } },
  ];

  const first = Math.max(0, Math.min(at - 1, entries.length - 4)) * (entries.length > 4 ? 1 : 0);
  const half = Math.ceil(rows.length / 2);
  const line = opened ? rowAt : rowAt >= half ? rowAt - half : rowAt;
  const lines = opened ? rows.length : half;
  const shown = opened ? 7 : SHOWN;
  const from = useRef(0);
  from.current = Math.max(0, Math.min(line < from.current ? line : line >= from.current + shown ? line - shown + 1 : from.current, lines - shown));
  const tip = entry && pad ? connectionTip(entry.kind, entry.vendor, connectionOf(pad, connections)) : null;
  const battery = remote ? { percent: remote.battery, text: remote.battery != null ? `${remote.battery}%` : null } : batteryOf(pad ?? undefined, batteries);

  return <MenuPage over={opened ? t("Your controllers") : t("Core Control")} title={opened && entry ? entry.name : t("Your controllers")} label={t("Core Control")} className={opened ? "is-open" : ""}>
    <OptionsSheet open={!!sheet && here} title={sheet === "light" ? t("Light bar") : sheet === "feel" ? t("Feel") : t("Options")} context={entry?.name}
      sections={[{ rows: sheet === "light" ? lightRows : sheet === "feel" ? feelRows : optionRows }]} onClose={() => setSheet(null)} />
    <AskPadSheet ask={ask} active={here} />
    {here && <BluetoothPanelHost priority={PRIORITY + 5} />}
    <AnimatePresence>{unpairing && <UnpairConfirmation key="unpair" controller={unpairing} close={() => setUnpairing(null)} done={() => { setUnpairing(null); setOpened(false); setZone("cards"); }} />}</AnimatePresence>
    {!entry ? <p className="core-cm-none">{t("Switch a controller on and press anything. It shows up here.")}</p> : <>
      <AnimatePresence initial={false}>
        {!opened ? <motion.div key="cards" className="core-cm-cards" role="tablist" aria-label={t("Your controllers")} initial={{ opacity: 0, scale: reduced ? 1 : .94 }} animate={{ opacity: 1, scale: 1, transition: { duration: .36, ease: CURVE.out } }}
          exit={{ opacity: 0, scale: reduced ? 1 : .94, transition: { duration: SEC.move, ease: CURVE.in } }}>
          <div className="core-cm-track" style={{ transform: `translateX(-${first * CARD}rem)` }}>
            {entries.map((item) => <Card key={item.id} entry={item} on={item.id === entry.id} focused={item.id === entry.id && !inRows} remotes={remotes} batteries={batteries} connections={connections}
              onPick={() => { setPicked(item.id); setZone("cards"); }} />)}
          </div>
        </motion.div> : <motion.div key={`big-${entry.id}`} className="core-cm-big" initial={{ opacity: 0, x: reduced ? 0 : "-7.5rem", y: reduced ? 0 : "-1.875rem", scale: reduced ? 1 : .56 }}
          animate={{ opacity: 1, x: 0, y: 0, scale: 1, transition: { duration: .48, ease: CURVE.out, delay: .12, opacity: { duration: SEC.fast, delay: .12 } } }}
          exit={{ opacity: 0, x: reduced ? 0 : "-7.5rem", y: reduced ? 0 : "-1.875rem", scale: reduced ? 1 : .56, transition: { duration: SEC.move, ease: CURVE.in } }}>
          <PadPicture kind={entry.kind} padKey={pad?.key} width={720} height={500} />
          <p>{[pad ? pad.player ? t("Player {n}", { n: pad.player }) : t("Ready") : t("Last used {when}", { when: t(lastUsed(entry.seen)) }), pad && connectionOf(pad, connections), battery.text].filter(Boolean).join(" · ")}</p>
          {tip && <p className={`core-cm-tip${tip.warn ? " is-warn" : ""}`}><Icon name={tip.warn ? "warn" : "link"} />{t(tip.text)}</p>}
        </motion.div>}
      </AnimatePresence>
      {!opened && <h2 className="core-cm-of">{entry.name}</h2>}
      <div key={`${entry.id}-${opened}`} className={`core-cm-rows${opened ? " is-one" : ""}${from.current + shown < lines ? " is-more" : ""}`}>
        <div className="core-cm-lines" style={{ transform: `translateY(-${from.current * LINE}rem)` }}>
          {(opened ? [rows] : [rows.slice(0, half), rows.slice(half)]).map((column, side) => <div key={side}>{column.map((id, n) => {
            const drawn = draw[id]();
            const focused = inRows && rows[rowAt] === id;
            return <button key={id} type="button" tabIndex={-1} data-row={id} className={`core-cm-row${focused ? " is-focused" : ""}${drawn.info ? " is-info" : ""}`} style={{ ["--n" as string]: Math.min(opened ? n : 0, 8) }}
              onClick={() => { setZone("rows"); setRowId(id); if (!drawn.info) drawn.run(); }}>
              <Icon name={drawn.icon} /><span><strong>{drawn.label}</strong><small>{drawn.sub}</small></span>
              {drawn.value && <em>{drawn.value}</em>}{!drawn.info && <Icon name="chevron" className="core-cm-go" />}
            </button>;
          })}</div>)}
        </div>
      </div>
      {state && !state.hidhide && !state.driver ? <p className="core-cm-foot is-warn">{t("Core Control's drivers aren't installed: run Core setup again")}</p> : null}
    </>}
  </MenuPage>;
}

function Card({ entry, on, focused, remotes, batteries, connections, onPick }: { entry: Entry; on: boolean; focused: boolean; remotes: { slot: number; battery: number | null }[];
  batteries: Parameters<typeof batteryOf>[1]; connections: Parameters<typeof connectionOf>[1]; onPick: () => void }) {
  const { pad } = entry;
  const remote = pad && isWiiKey(pad.key) ? remotes.find((item) => `wiimote:${item.slot}` === pad.key) : undefined;
  const battery = remote ? { percent: remote.battery, text: remote.battery != null ? `${remote.battery}%` : null } : batteryOf(pad ?? undefined, batteries);
  const how = pad ? remote ? t("DolphinBar") : connectionOf(pad, connections) ?? t("Ready") : t("Last used {when}", { when: t(lastUsed(entry.seen)) });
  return <button type="button" role="tab" aria-selected={on} tabIndex={-1} onClick={onPick} className={`core-cm-card${focused ? " is-focused" : ""}${on ? " is-on" : ""}${pad ? "" : " is-off"}`}>
    <span className="core-cm-art"><PadPicture kind={entry.kind} padKey={pad?.key} width={320} height={186} /></span>
    <strong>{entry.name}</strong><em className={pad?.player === 1 ? "is-first" : undefined}>{pad?.player ? t("Player {n}", { n: pad.player }) : ""}</em>
    <small>{how}</small><small className={`core-cm-charge${battery.percent != null && battery.percent <= 15 ? " is-low" : ""}`}>{battery.text ?? ""}</small>
  </button>;
}
