// Core 1.4.0: one Game settings page for every game (board T13GameSettings, signed off 20 Dec), from Options ›
// Game settings. Before, only some ROMs had a page and PC games had a few scattered rows.
// Performance: Lossless Scaling (Core's existing per-game switch), OptiScaler, frame limit, HDR and the performance
// overlay; Launch: launch options (Aster's own) and skipping a launcher that is only a menu; Controls: Steam's
// controller layout for the game; Emulator (ROMs only): Aster's emulation pages for this game.
// Aster's own pages are used as they are (PanelList in the game's workspace), so the page looks like Properties.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "../../api";
import { gameLaunchOptionsAvailable } from "../../asterApi";
import { patchAster } from "../../aster";
import { EmulatedGameSettings } from "../../components/EmulatedGameSettings";
import { EmulatorNativeSettings } from "../../components/EmulatorNativeSettings";
import { PanelList, PanelRowAction, type PanelRow } from "../../components/PanelList";
import { TextPrompt } from "../../components/TextPrompt";
import { errorText, t } from "../../i18n";
import { toast, useStore } from "../../store";
import type { Game } from "../../types";
import { isEmulatedGame } from "../../views/libraryView";
import { core } from "../coreApi";
import { useLosslessProperty } from "../lossless/lossless";
import { isSteamUtility } from "../utilities";
import { setCoreGameSettings, useCoreGameSettings, useGamePref, type CoreGameSettings } from "./prefs";

const toggle = (on: boolean) => <span aria-hidden="true" className={`switch${on ? " on" : ""}`}><span /></span>;

const OPTISCALER = [
  ["off", "Off"], ["fsr4:quality", "FSR 4 · Quality"], ["fsr4:balanced", "FSR 4 · Balanced"], ["fsr4:performance", "FSR 4 · Performance"],
  ["xess:quality", "XeSS · Quality"], ["dlss:quality", "DLSS · Quality"],
] as const;
const FRAME_LIMITS = [0, 30, 60, 90, 120, 144] as const;
const HDR = [["default", "As Windows has it"], ["on", "On"], ["off", "Off"]] as const;
const OVERLAY = [["default", "As the widget has it"], ["off", "Off"], ["fps", "FPS only"], ["compact", "Compact"], ["full", "Full"]] as const;
const LAUNCH_MAX = 2048;

/** What Core knows about skipping this game's launcher (src-tauri/src/eternal/launch_skip.rs). */
type LauncherSkip = { known: boolean; how?: string };

export function GameSettingsPage({ game, onClose }: { game: Game; onClose: () => void }) {
  const live = useStore((state) => state.games.find((entry) => entry.id === game.id)) ?? game;
  const saved = useCoreGameSettings(live.id);
  const skipAll = useGamePref("skipLaunchers");
  const rom = isEmulatedGame(live);
  const steamAppId = live.source === "steam" ? live.steamAppId ?? Number(live.sourceId) : 0;
  const pc = !rom && live.kind !== "app" && !live.site && !isSteamUtility(live);
  const [popin, setPopin] = useState<"launch" | "emulation" | "emulator" | null>(null);
  const [launchAvailable, setLaunchAvailable] = useState(false);
  const [skip, setSkip] = useState<LauncherSkip>({ known: false });
  const [ownEmulatorSettings, setOwnEmulatorSettings] = useState(false);
  const launchOptions = useStore((state) => state.settings?.aster?.gameLaunchOptions?.[live.id] ?? "");
  const lossless = useLosslessProperty(live, pc && live.installed);

  useEffect(() => {
    let active = true;
    if (pc) void gameLaunchOptionsAvailable(live).then((value) => { if (active) setLaunchAvailable(value); }, () => {});
    if (pc && isTauri) void core<LauncherSkip>("launch_skip_known", { id: live.id }).then((value) => { if (active) setSkip(value); }, () => {});
    if (rom && isTauri) void invoke("emulator_game_settings", { game: live.id }).then(() => { if (active) setOwnEmulatorSettings(true); }, () => {});
    return () => { active = false; };
  }, [live.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (patch: Partial<CoreGameSettings>) => void setCoreGameSettings(live.id, patch).catch((error) => toast(errorText(error), "warn"));
  const saveLaunchOptions = async (value: string | null) => {
    setPopin(null);
    if (value === null) return;
    const options = value.trim();
    if (options === launchOptions) return;
    if (options.length > LAUNCH_MAX || /[\x00-\x1F\x7F-\x9F]/.test(options)) return toast(t("Invalid launch options"), "warn");
    const next = { ...useStore.getState().settings?.aster?.gameLaunchOptions };
    if (options) next[live.id] = options; else delete next[live.id];
    try { await patchAster({ gameLaunchOptions: next }); }
    catch (error) { toast(t("Couldn't save launch options: {error}", { error: errorText(error) }), "warn"); }
  };

  const performance: PanelRow[] = [
    ...lossless.map((item): PanelRow => ({ id: "lossless", label: t("Lossless Scaling"), detail: t("Frame generation for this game"),
      checked: item.checked, value: toggle(item.checked), run: item.run })),
    ...(pc ? [{
      id: "optiscaler", label: t("OptiScaler"), detail: t("Upscaler and quality"),
      choice: { value: saved.optiscaler ?? "off", options: OPTISCALER.map(([id, label]) => ({ id, label: t(label) })),
        onSelect: (id: string) => change({ optiscaler: id === "off" ? undefined : id }) },
    }, {
      id: "frame-limit", label: t("Frame limit"), detail: t("Caps the game's frame rate"),
      choice: { value: String(saved.frameLimit ?? 0), options: FRAME_LIMITS.map((fps) => ({ id: String(fps), label: fps ? t("{n} fps", { n: fps }) : t("No limit") })),
        onSelect: (id: string) => change({ frameLimit: Number(id) || undefined }) },
    }] satisfies PanelRow[] : []),
    {
      id: "hdr", label: t("HDR"), detail: t("Windows HDR while this game runs"),
      choice: { value: saved.hdr ?? "default", options: HDR.map(([id, label]) => ({ id, label: t(label) })),
        onSelect: (id) => change({ hdr: id === "on" || id === "off" ? id : undefined }) },
    },
    {
      id: "overlay", label: t("Performance overlay"), detail: t("Off, FPS, Compact or Full"),
      choice: { value: saved.overlay ?? "default", options: OVERLAY.map(([id, label]) => ({ id, label: t(label) })),
        onSelect: (id) => change({ overlay: id === "default" ? undefined : id as CoreGameSettings["overlay"] }) },
    },
  ];
  const launch: PanelRow[] = [
    ...(pc && launchAvailable ? [{ id: "launch-options", label: t("Launch options"), detail: t("Added to the game's command line"),
      value: launchOptions || t("None"), run: () => setPopin("launch") }] : []),
    ...(pc && skip.known ? [{
      id: "skip-launcher", label: t("Skip the launcher when possible"),
      detail: skipAll ? t("Goes straight to the game where its launcher allows it") : t("Off for every game in Settings › Library"),
      disabled: !skipAll, checked: skipAll && saved.skipLauncher !== false, value: toggle(skipAll && saved.skipLauncher !== false),
      run: () => change({ skipLauncher: saved.skipLauncher === false ? undefined : false }),
    }] : []),
  ];
  const controls: PanelRow[] = steamAppId > 0 && !rom ? [{
    id: "controller-layout", label: t("Controller layout"), detail: t("Steam's layout for this game"),
    value: <PanelRowAction label={t("Open Steam Input")} />,
    run: () => void core("steam_controller_layout", { appid: steamAppId }).catch((error) => toast(errorText(error), "warn")),
  }] : [];
  const emulator: PanelRow[] = rom && live.installed ? [
    { id: "emulation", label: t("Emulator and ROM file"), detail: t("Which emulator runs this game, and its file"), run: () => setPopin("emulation") },
    ...(ownEmulatorSettings ? [{ id: "emulator", label: t("Emulator settings"), detail: t("The emulator's own settings, for this game alone"), run: () => setPopin("emulator") }] : []),
  ] : [];
  const section = (title: string, rows: PanelRow[]) => rows.map((row, index) => index === 0 ? { ...row, sectionTitle: title } : row);
  const rows = [...section(t("Performance"), performance), ...section(t("Launch"), launch), ...section(t("Controls"), controls), ...section(t("Emulator"), emulator)];

  if (popin === "emulation") return <EmulatedGameSettings game={live} onClose={() => setPopin(null)} />;
  if (popin === "emulator") return <EmulatorNativeSettings game={{ id: live.id, name: live.name }} onClose={() => setPopin(null)} />;
  return <>
    <PanelList game={live} title={t("Game settings")} rows={rows} active={!popin} themedScroll onClose={onClose} />
    {popin === "launch" && <TextPrompt title={t("Launch options")} initial={launchOptions} hint={t("Example: -windowed")}
      maxLength={LAUNCH_MAX} onDone={(value) => void saveLaunchOptions(value)} />}
  </>;
}
