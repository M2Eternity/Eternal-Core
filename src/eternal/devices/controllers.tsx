// Settings › Controllers (Core 1.2.0, approved preview 19 Dec 2026): a category right after Gaming Mode: the controllers
// connected now, pairing, Core Control, the button prompts, the controller as a mouse in launchers, and the Wii Remote on a
// DolphinBar. Beside the rows, the list of Vonn's controllers and how Core treats each.
// Core 4.1.0 (board M41Menu, "One menu for every controller"): everything about one controller (its buttons in Core's menus, light
// bar, feel, A and B, the remote's pointer, its check, player, unpairing) is in Core Control's menu (control/menu/); each
// controller's row here opens it. What stays here belongs to the PC, not to one controller. Where each old row went:
// control/menu/menuRows.ts OLD_ROWS.
//
// Only what Core can really apply is here. Left out of the preview, because neither Windows nor
// Aster's input lets Core set them: the microphone light, idle switch-off and player lights.
// Core 2.0.0: the player order, vibration strength and the DualSense's trigger resistance in games come with
// Core Control (src/eternal/control): its rows here, the rest on its page.
import { useNuvio } from "../nuvio/nuvioLink"; // Core 4.1.0
import { AnimatePresence } from "motion/react";
import { useEffect, type ReactNode } from "react";
import { create } from "zustand";
import { api, isTauri, type ConnectedController } from "../../api";
import { saveSetupPad } from "../../aster";
import { controllerBatteriesSnapshot, useControllerBatteries, type ControllerBatteryItem } from "../../controllerBatteryState";
import { errorText, t } from "../../i18n";
import { toast, useStore } from "../../store";
import { BluetoothMark, ControllerMark, connectionLabel } from "../../components/DevicesPanel";
import { eternalSettings, setEternal, type EternalSettings } from "../settings";
import { setSteamIgnoresWiimote, setSteamRemoteControl, refreshSteamTools, useSteamTools } from "./steam";
import { useWiimote, type WiimoteRemote } from "./wiimote";
import { identify } from "../pads/identify.ts"; // Core 2.4.0: the one list of which controller is which
import { PadIcon } from "../pads/PadIcon"; // Core 3.1.0: his small controller icons
import { useCoreMarks } from "../shell/marks";
import { useEmulationSettings } from "../emulation/emulators";
import { useReadiness } from "../emulation/readiness";
import { useSources } from "../emulation/sources";
import { amdRows, refreshAmdDriver, useAmdDriver } from "./amd";
import "./devices.css";
import { useMotionSettings } from "../motion/settingsRows";
import { useForgeLegacySettings } from "../forge/legacyImport"; // Core 3.0.0 (R3)
import { controlShowAll, driversReady, useControl, watchControl } from "../control/api"; // Core 2.0.0: Core Control
import { openControlPage } from "../control/open";
import { loadPictures, pickPictures, usePictureStore } from "../control/photos/photos"; // Core 3.0.0
import { ShortcutsPage } from "../controls/ShortcutsPage"; // Core 2.3.0
import { shortcutTable } from "../controls/shortcuts";
import { openDownloadsCheck } from "../downloads/check"; // Core 2.4.0
import { quiet, reportProblem } from "../notices/problem"; // Core 3.0.0 (M6): failures that mattered are logged, not swallowed
import { refreshSteamDesktop, useSteamDesktop } from "../controls/steamDesktop"; // Core 3.1.0 (A6); 3.2.0: restarts via steamQuiet
import { steamDesktopRow } from "../controls/steamDesktopWords.ts";
import { DriverFlow, refreshCoreDrivers, useCoreDrivers } from "./drivers"; // Core 3.3.0
import { useXboxAgain } from "../accounts/xboxAgain"; // Core 3.3.0
import { useDirectStores } from "./directStores"; // Core 3.3.0
import { refreshSteamQuiet, restartSteamQuietly, setSteamOverlay, useSteamQuiet } from "./steamQuiet"; // Core 3.2.0 (P3, P4)
import { overlayRowDetail, steamQuietRow } from "./steamQuietWords.ts";
import { useSaves } from "../saves/api"; // Core 3.1.0: Settings › Emulation's save, pairing and version rows


// ——— What Core knows about a controller ———

type Kind = "dualsense" | "xbox" | "steam" | "steam2026" | "nintendo" | "8bitdo-nintendo" | "8bitdo-arcade" | "8bitdo" | "wiimote" | "guitar" | "other";

/** Core 2.4.0: from the one shared list (../pads/kinds.json, which Rust and Core Control read too), mapped to how this
 *  screen groups pads. */
function kindOf(c: Pick<ConnectedController, "vendorId" | "productId" | "name">): Kind {
  const who = identify(c.vendorId, c.productId, c.name);
  switch (who.kind) {
    case "dualsense": case "xbox": case "steam": case "steam2026": case "wiimote": case "guitar": return who.kind;
    case "n64": case "gamecube": return "8bitdo-nintendo";
    case "arcade": return "8bitdo-arcade";
    case "pro3": return "8bitdo";
    case "generic": return who.family === "nintendo" ? "nintendo" : c.vendorId === 0x2dc8 ? "8bitdo" : "other";
    default: return "other";
  }
}

const FRIENDLY: Partial<Record<Kind, string>> = {
  dualsense: "DualSense", steam: "Steam Controller", steam2026: "Steam Controller", wiimote: "Wii Remote", guitar: "CRKD Gibson guitar",
};

const TREATMENT: Record<Kind, string> = {
  dualsense: "PlayStation buttons, light bar and vibration.",
  xbox: "Xbox buttons and vibration.",
  steam: "Core reads it directly, with Steam open or closed. Its … button opens Activities.",
  steam2026: "Core reads it directly, with Steam open or closed. Its … button opens Activities.",
  nintendo: "Nintendo layout. A and B can swap below.",
  "8bitdo-nintendo": "Nintendo layout, best in Emulation.",
  "8bitdo-arcade": "Works like an Xbox pad; best for fighting games.",
  "8bitdo": "Works like an Xbox pad.",
  wiimote: "Through the DolphinBar in mode 4, one row per remote that's on: Core uses them to move around and hands them to Dolphin while Dolphin runs.",
  guitar: "Strum and frets move around Core. Guitar Hero II, Clone Hero and YARG play it as a guitar. Slider on PC, dial on 1.",
  other: "Works like an Xbox pad.",
};

/** Vonn's controllers (19 Dec 2026), for the list beside the rows. */
const YOURS: [string, string][] = [
  ["DualSense · Spider-Man 2", "PlayStation buttons, light bar, vibration"],
  ["Xbox Series · Starfield", "Xbox buttons, vibration"],
  ["Steam Controller", "Read by Core directly, Steam open or closed"],
  ["8BitDo Pro 3", "Xbox-style pad"],
  ["8BitDo Leverless Arcade", "Xbox-style, for fighting games"],
  ["8BitDo N64", "Nintendo layout, best in Emulation"],
  ["8BitDo GameCube · Spice Orange", "Nintendo layout, best in Emulation"],
  ["LEGO Wii Remote", "DolphinBar mode 4: moves around Core, Dolphin's while Dolphin runs"],
  ["Red Wii Remote + Nunchuk", "DolphinBar mode 4, beside the LEGO remote"],
  ["CRKD Gibson guitar · Black Tribal", "A guitar in Guitar Hero II, Clone Hero and YARG"],
];

const nameOf = (c: ConnectedController) => FRIENDLY[kindOf(c)] ?? (c.name || t("Controller"));

function batteryOf(c: ConnectedController, batteries: readonly ControllerBatteryItem[], count: number) {
  const name = (c.name ?? "").toLowerCase();
  const item = batteries.find((b) => b.name && (b.name.toLowerCase().includes(name) || name.includes(b.name.toLowerCase())))
    ?? (batteries.length === 1 && count === 1 ? batteries[0] : undefined);
  const battery = item?.battery;
  if (battery?.kind === "percent") return t("battery {n}%", { n: Math.floor(battery.percent) });
  if (battery?.kind === "level") return t(`battery ${battery.level}`);
  if (battery?.kind === "charging") return t("charging");
  return undefined;
}

// ——— State the rows read (Settings re-renders through useCoreDevices) ———

export const useControllers = create<{ list: ConnectedController[] | null }>(() => ({ list: null }));

/** Called once in Settings.tsx: polls what the Controllers, Gaming Mode and Video rows show while
 *  their category is open, and re-renders Settings when it changes. Returns the side list for the
 *  Controllers category's explanation panel. */
export function useCoreDevices(active: boolean, category: string): { context?: ReactNode } {
  const controllers = active && category === "controllers";
  useEffect(() => {
    if (!controllers || !isTauri) return;
    let live = true;
    let timer = 0;
    const read = () => api.connectedControllers()
      .then((list) => { if (live) useControllers.setState({ list }); })
      .catch(() => { if (live && !useControllers.getState().list) useControllers.setState({ list: [] }); })
      .finally(() => { if (live) timer = window.setTimeout(read, 5000); });
    void read();
    void refreshSteamTools();
    void refreshSteamDesktop(); // Core 3.1.0 (A6)
    void refreshCoreDrivers(); // Core 3.3.0
    return () => { live = false; window.clearTimeout(timer); };
  }, [controllers]);
  useEffect(() => { if (active && (category === "gaming" || category === "library")) { /* 3.3.0: in Core these rows are in Library */ void refreshSteamTools(); void refreshSteamQuiet(); } }, [active, category]);
  useEffect(() => controllers ? watchControl() : undefined, [controllers]); // Core 2.0.0: Core Control's players and drivers
  useEffect(() => { if (active && category === "system") void refreshAmdDriver(); }, [active, category]); // 1.3.0: in System
  // Subscriptions only: a change re-renders Settings, whose rows read these stores.
  useControllers((s) => s.list);
  useControllerBatteries();
  useWiimote((s) => s.status);
  useWiimote((s) => s.remotes);
  useSteamTools((s) => s.state);
  useSteamDesktop((s) => s.status); // Core 3.1.0 (A6)
  useSteamQuiet((s) => s.status); // Core 3.2.0 (P3, P4)
  useAmdDriver((s) => s.driver);
  useAmdDriver((s) => s.newest); useAmdDriver((s) => s.checking); // Core 3.5.0 (item 31): the newest driver row follows
  useAmdDriver((s) => s.watch); // Core 4.0.0 (tour 22): the row follows AMD Software
  useCoreDrivers((s) => s.own); useCoreDrivers((s) => s.removing); // Core 3.3.0: Controller drivers
  useStore((s) => s.settings?.aster?.eternal);
  useNuvio(); // Core 4.1.0 (M41Nuvio): Settings, Accounts
  useXboxAgain((s) => s.busy); // Core 3.3.0: Settings › Accounts
  useDirectStores(); // Core 3.3.0: Settings › Library's two direct download switches
  useMotionSettings(active, category); // 1.4.0: the LG TV's rows (motion/settingsRows.ts)
  useForgeLegacySettings(active, category); // 3.0.0: "Bring over Forge Legacy's mods again" (forge/legacyImport.ts)
  useEmulationSettings((s) => s.found); // Core 1.4.0: Settings › Emulation's found emulators and shortcuts
  useEmulationSettings((s) => s.statuses);
  useSources((s) => s.list);
  useReadiness((s) => s.list); // Core 3.1.0 (emulation item 4): Settings › Emulation › Consoles
  useReadiness((s) => s.busy);
  useControl((s) => s.state);
  usePictureStore((s) => s.pictures); // Core 3.0.0: Controller pictures row
  usePictureStore((s) => s.problem);
  useSaves((s) => s.status); useSaves((s) => s.pair); useSaves((s) => s.versions); useSaves((s) => s.ps2); useSaves((s) => s.busy); // Core 3.1.0 (saves/rows.tsx)
  return { context: controllers ? <YourControllers /> : undefined };
}

function YourControllers() {
  return <div className="core-your-controllers">
    <h3>{t("Your controllers")}</h3>
    <ul>{YOURS.map(([name, how]) => <li key={name}><strong>{name}</strong><small>{t(how)}</small></li>)}</ul>
  </div>;
}

// ——— Rows ———

type Choices = { selected: string; options: { id: string; label: string; disabled?: boolean }[]; choose: (value: string) => void;
  selectedOptions?: string[]; display?: string; keepOpen?: boolean };
export type DeviceRow =
  | { kind: "toggle"; id: string; label: string; detail?: string; value: boolean; leading?: ReactNode; set: (value: boolean) => void }
  | { kind: "button"; id: string; label: string; detail?: string; description?: string; value?: string; leading?: ReactNode; run: () => void; choices?: Choices }
  | { kind: "group"; label: string };

const PROMPTS = [["auto", "Match each controller"], ["xbox", "Xbox"], ["playstation", "PlayStation"], ["nintendo", "Nintendo"]] as const;
const WIIMOTE_STATUS = {
  off: "Off", searching: "Looking for it on the DolphinBar (mode 4)", connected: "Connected through the DolphinBar", dolphin: "With Dolphin while it runs",
} as const;

/** Core 1.3.0: which prompts Core shows. Core 4.1.0: A and B on a Nintendo-style controller is that controller's own row in the menu. */
function buttonsRow(prefs: Required<EternalSettings>): DeviceRow {
  const prompts = PROMPTS.find(([id]) => id === prefs.buttonPrompts)?.[1] ?? "Match each controller";
  return { kind: "button", id: "core-button-prompts", label: t("Button prompts"), run: () => {},
    description: t("Shows PlayStation, Xbox or Nintendo buttons for the controller in your hand, or always one kind."),
    choices: {
      selected: prefs.buttonPrompts,
      options: PROMPTS.map(([id, label]) => ({ id, label: t(label) })),
      display: t(prompts),
      choose: (value) => {
        const found = PROMPTS.find(([id]) => id === value);
        if (found) void setEternal({ buttonPrompts: found[0] });
      },
    } };
}

/** Aster's own row, moved from System in 1.3.0: launchers (Steam's, Epic's…) are worked with the pad as a mouse. */
function mouseRow(): DeviceRow {
  const on = useStore.getState().settings?.aster?.setupPad !== false;
  return { kind: "toggle", id: "setup-pad", label: t("Use the controller as a mouse in launchers"), value: on,
    set: (enabled) => void saveSetupPad(enabled).catch((error) => toast(errorText(error), "warn")) };
}

/** Core 2.4.0: a Wii Remote on the DolphinBar, by slot, with its battery and Nunchuk. */
function remoteDetail(remote: WiimoteRemote): string {
  return [t("DolphinBar slot {n}", { n: remote.slot }), remote.nunchuk ? t("with Nunchuk") : "",
    remote.battery != null ? t("battery {n}%", { n: remote.battery }) : ""].filter(Boolean).join(" · ");
}

function wiimoteRows(prefs: Required<EternalSettings>): DeviceRow[] {
  const { status, remotes } = useWiimote.getState();
  const blacklisted = useSteamTools.getState().state?.blacklisted.length ?? 0;
  return [
    // Core 1.4.0: off means off. Core's reader is the remote's only owner in Core (SDL leaves it alone), so with
    // this switch off nothing in Core reads the remote.
    { kind: "toggle", id: "core-wiimote", label: t("Use the Wii Remote in Core"),
      detail: !prefs.wiimote ? t("Off: Core doesn't read the remote at all")
        : status === "connected" && remotes.length > 1 ? t("{n} remotes on the DolphinBar", { n: remotes.length }) : t(WIIMOTE_STATUS[status]),
      value: prefs.wiimote, set: (wiimote) => void setEternal({ wiimote }) },
    { kind: "toggle", id: "core-steam-wiimote", label: t("Keep Steam away from the Wii Remote"),
      detail: prefs.steamIgnoresWiimote && blacklisted < 2 ? t("Waiting for Steam to close to make the change")
        : t("So Dolphin gets the remote while Steam runs. Steam restarts to take the change."),
      value: prefs.steamIgnoresWiimote, set: (on) => void setSteamIgnoresWiimote(on) },
  ];
}

/** Core 3.1.0 (his small controller icons, signed off 23 Dec): a row's mark is that pad's own small drawing; Aster mode
 *  keeps Aster's Home-button glyph (components/DevicesPanel.tsx). */
function PadMark({ controller, nunchuk }: { controller: ConnectedController; nunchuk?: boolean }) {
  const core = useCoreMarks();
  if (!core) return <ControllerMark controller={controller} />;
  return <span className="devices-mark"><PadIcon kind={identify(controller.vendorId, controller.productId, controller.name).kind} nunchuk={nunchuk} /></span>;
}

/** Core 4.1.0: Core Control's key for a controller in Windows' list, so its row opens the menu on it. */
const keyOf = (controller: ConnectedController) => useControl.getState().state?.pads.find((pad) => pad.vendor === controller.vendorId && pad.product === controller.productId)?.key ?? null;

function controllerRows(setFlow: (flow: string) => void): DeviceRow[] {
  const prefs = eternalSettings();
  const list = useControllers.getState().list ?? [];
  const batteries = controllerBatteriesSnapshot();
  const wiimote = useWiimote.getState().status;
  // Core 4.1.0 (board M41Menu, "One menu for every controller"): each row opens Core Control's menu on that controller.
  const rows: DeviceRow[] = [{ kind: "button", id: "core-pad-menu", label: t("Your controllers"), detail: t("Buttons, motion, feel, lights and checks, each controller with its own"), run: () => openControlPage({ from: "settings" }) }];
  for (const controller of list) {
    const kind = kindOf(controller);
    const battery = batteryOf(controller, batteries, list.length);
    rows.push({ kind: "button", id: `core-pad-${controller.id}`, label: nameOf(controller),
      detail: [kind === "steam2026" && controller.connection === "wireless" ? t("On the puck") : connectionLabel(controller), battery].filter(Boolean).join(" · "),
      description: t(TREATMENT[kind]), leading: <PadMark controller={controller} />,
      run: () => openControlPage({ pad: keyOf(controller), from: "settings" }) });
  }
  // Core 2.4.0: one row per remote that's on (the bar's empty slots never show); with Dolphin running, one row says so.
  const remotes = useWiimote.getState().remotes;
  const remoteCard: ConnectedController = { id: "wiimote", name: "Nintendo Wii Remote", vendorId: 0x057e, productId: 0x0306, kind: "gamepad", connection: "wireless", bluetoothId: null };
  const mark = <PadMark controller={remoteCard} />;
  for (const remote of remotes) rows.push({ kind: "button", id: `core-pad-wiimote-${remote.slot}`, label: t("Wii Remote"),
    detail: remoteDetail(remote), description: t(TREATMENT.wiimote), leading: <PadMark controller={remoteCard} nunchuk={remote.nunchuk} />,
    run: () => openControlPage({ pad: `wiimote:${remote.slot}`, from: "settings" }) });
  if (!remotes.length && wiimote === "dolphin") rows.push({ kind: "button", id: "core-pad-wiimote", label: t("Wii Remote"),
    detail: t(WIIMOTE_STATUS.dolphin), description: t(TREATMENT.wiimote), leading: mark,
    run: () => openControlPage({ from: "settings" }) });
  if (!list.length && !remotes.length && wiimote !== "dolphin") rows.push({ kind: "button", id: "core-pad-none", label: t("No controller connected"),
    detail: t("Switch a controller on, or plug it in: it appears here."), run: () => setFlow("bluetooth") });
  rows.push({ kind: "button", id: "core-pad-pair", label: t("Pair a controller"), detail: t("Opens Bluetooth pairing"),
    leading: <BluetoothMark />, run: () => setFlow("bluetooth") });
  rows.push(...coreControlRows());
  // Core 3.0.0: Home + a button (src/eternal/controls/ShortcutsPage.tsx).
  rows.push({ kind: "group", label: t("Shortcuts") },
    { kind: "button", id: "core-shortcuts", label: t("Shortcuts"), detail: t("{n} set · Home plus a button", { n: Object.keys(shortcutTable()).length }),
      description: t("Home is the shortcut key: hold it and press another button. Picture in picture, a screenshot, mute, the next track and more. Select is Jarvis."),
      run: () => setFlow("core:devices:shortcuts") });
  // Core 3.1.0 (review A6): the Steam Controller's X opened Steam's keyboard outside games (Steam's Desktop layout).
  const desktop = steamDesktopRow(useSteamDesktop.getState().status);
  if (desktop) rows.push({ kind: "button", id: "core-steam-desktop", label: t("Steam Controller outside games"),
    detail: t(desktop.detail), description: t(desktop.description), value: t(desktop.value),
    run: () => { void (desktop.restart ? restartSteamQuietly() : refreshSteamDesktop()); } });
  rows.push(
    { kind: "group", label: t("Buttons and feel") },
    buttonsRow(prefs),
    mouseRow(),
    // Core 3.0.0: the old Button test row is gone; Check a controller (Core Control rows above) takes its place.
    { kind: "group", label: t("Wii Remote") },
    ...wiimoteRows(prefs),
  );
  return rows;
}

/** Core 2.0.0, Core Control: its page, players P1 to P4 in the order you choose, and the switch that shows your
 *  controllers to every program (Mark II spec › Players and profiles, Drivers and safety). */
function coreControlRows(): DeviceRow[] {
  const prefs = eternalSettings();
  const state = useControl.getState().state;
  const ready = driversReady(state);
  const drivers = !state ? t("Checking…") : ready ? t("Ready · {drivers}", { drivers: ["HidHide", state.driver === "vibeshine" ? "Vibeshine's virtual pad" : "ViGEmBus"].join(" and ") })
    : !state.hidhide && !state.driver ? t("Its drivers aren't installed yet: run Core setup again") : !state.hidhide ? t("HidHide isn't installed: run Core setup again") : t("The virtual pad driver isn't installed: run Core setup again");
  const rows: DeviceRow[] = [
    { kind: "group", label: t("Core Control") },
    { kind: "button", id: "core-control-open", label: t("Core Control"), detail: drivers,
      // Core 3.1.0 (X1): Steam's Xbox controller support was a row whose A did nothing; it's this plain line now.
      description: t("Remap buttons, tune sticks and triggers, set rumble and turbo, per game and per controller. Games get one Xbox pad per player while your real controllers stay hidden. Steam's Xbox controller support goes off only while a Core Control game runs, then back on by itself."),
      run: () => openControlPage() },
  ];
  // Core 4.1.0: players and Check are each controller's own in the menu (control/menu/).
  // Core 2.1.0 (board T20Control): profiles in the menus, and Steam's Xbox support handled for you.
  rows.push({ kind: "toggle", id: "core-control-menus", label: t("Profiles work in Core's menus"),
    detail: prefs.controlMenus ? t("Your button changes and deadzones move you around Core too") : t("Core's menus read your controllers as they are"),
    value: prefs.controlMenus, set: (on) => { void setEternal({ controlMenus: on }); } });
  rows.push(...pictureRows(prefs));
  rows.push({ kind: "toggle", id: "core-control-show-all", label: t("Show my controllers to every program"),
    detail: prefs.controlShowAll ? t("Nothing is hidden, so Core Control games see your controllers as they are") : t("Core hides them only while a Core Control game runs"),
    value: prefs.controlShowAll, set: (on) => { void setEternal({ controlShowAll: on }); void controlShowAll(on).catch(quiet("control", "Core Control's show-all choice didn't reach Rust")); } });
  return rows;
}

/** Core 3.0.0 (Mark III plan, "Pictures of the ones you own"): his controller pictures come from one packed file he picks
 *  here once (src-tauri/src/eternal/pad_pictures.rs). Nothing ships with Core: without it Core shows its drawings. */
function pictureRows(prefs: Required<EternalSettings>): DeviceRow[] {
  const pictures = usePictureStore.getState();
  if (!pictures.loaded) void loadPictures(); // reads once; the store change re-renders Settings
  const count = pictures.pictures.length;
  const rows: DeviceRow[] = [{ kind: "button", id: "core-control-pictures", label: t("Controller pictures"),
    value: count ? t("Change") : t("Choose file"),
    detail: pictures.problem ? t(pictures.problem) : count ? t("{n} pictures kept on this PC", { n: count }) : t("Core draws your controllers until you pick your pictures file"),
    description: t("Pick the packed pictures file once. Core keeps a copy and backs it up, so you won't need it again."),
    run: () => {
      const pick = () => pickPictures().then((n) => { if (n != null) toast(t("{n} controller pictures kept", { n }), "info"); });
      pick().catch((error) => reportProblem({ area: "pads", what: t("Your controller pictures weren't kept"), why: errorText(error),
        action: { label: t("Try again"), run: pick }, error }));
    } }];
  if (count) rows.push({ kind: "toggle", id: "core-control-pictures-on", label: t("Use my pictures"),
    detail: prefs.padPictures ? t("Core Control shows your own controllers") : t("Core Control shows its drawings"),
    value: prefs.padPictures !== false, set: (on) => { void setEternal({ padPictures: on }); } });
  return rows;
}

function steamRows(): DeviceRow[] {
  const state = useSteamTools.getState().state;
  if (!state?.installed) return [];
  return [
    { kind: "group", label: "Steam" },
    { kind: "toggle", id: "core-steam-remote", label: t("Let Core run Steam updates"),
      detail: t("While this is on, other programs on this PC can operate your signed-in Steam."),
      value: state.remoteControl, set: (on) => void setSteamRemoteControl(on) },
    // Core 2.4.0 (2.3.0 tour, plan item 1): every step from this PC to Steam, read only until a Try.
    { kind: "button", id: "core-steam-downloads-check", label: t("Check downloads"), value: t("Check"),
      detail: t("Every step from this PC to Steam, each with a tick or a cross"), run: () => openDownloadsCheck() },
    ...steamQuietRows(),
  ];
}

/** Core 3.2.0 (3.1.0 tour P3, P4, board Tour31Steam): Steam stays quiet (X, Home, overlay, pop-ups), and the overlay switch
 *  (his default: fully off). Changes reach Steam only while it's closed: before it starts, or in a quiet restart with nothing
 *  running, after his yes once (src-tauri/src/eternal/steam_quiet.rs). */
function steamQuietRows(): DeviceRow[] {
  const status = useSteamQuiet.getState().status;
  const quietRow = steamQuietRow(status);
  if (!quietRow) return [];
  const overlay = eternalSettings().steamOverlay === true;
  return [
    { kind: "button", id: "core-steam-quiet", label: t("Steam stays quiet"), detail: t(quietRow.detail), description: t(quietRow.description),
      value: t(quietRow.value), run: () => { void (quietRow.restart ? restartSteamQuietly() : refreshSteamQuiet()); } },
    { kind: "toggle", id: "core-steam-overlay", label: t("Steam's overlay"), detail: t(overlayRowDetail(overlay)),
      value: overlay, set: (on) => { void setSteamOverlay(on); } },
  ];
}

/** Core's rows for its device categories (settingsRows.ts appends them). */
export function coreDeviceRows(category: string, setFlow: (flow: string) => void): DeviceRow[] {
  if (category === "controllers") return controllerRows(setFlow);
  if (category === "gaming") return steamRows();
  if (category === "system") return amdRows(); // 1.3.0: moved from Video
  return [];
}

// ——— Pop-ups (4.1.0: a controller's own page is Core Control's menu, control/menu/ControlMenu.tsx) ———

export function CoreDeviceFlow({ flow, onClose }: { flow: string; onClose: () => void }) {
  return <>
    <AnimatePresence>{flow === "core:devices:shortcuts" && <ShortcutsPage key="shortcuts" onClose={onClose} />}</AnimatePresence>
    <DriverFlow flow={flow} onClose={onClose} />
  </>;
}
