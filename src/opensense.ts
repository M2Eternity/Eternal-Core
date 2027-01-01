// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useSyncExternalStore, type RefObject } from "react";
import { isTauri } from "./api";
import type { RadeonScale } from "./components/amdControls";
import { errorText, t } from "./i18n";
import { toast } from "./store";

type Pick = { value: string; options: string[] };
type Light = { id: string; location: string; effect: string; effects: string[]; brightness: number; levels: number[];
  /** Now, slowest and fastest. */
  speed: [number, number, number] | null; direction: Pick | null; color: string | null; random: boolean | null };
type Controls = {
  fanMode: string | null; boosts: { id: string; percent: number; curve: boolean }[]; antiThrottle: boolean | null; coolBoost: boolean | null;
  operatingMode: Pick | null; gpuMode: Pick | null; lights: Light[]; backlightAutoOff: boolean | null; windowsKey: boolean | null;
  lcdOverdrive: boolean | null; fnLock: boolean | null; chargeLimit: boolean | null; usbCharging: boolean | null; usbFloor: number | null;
  bootAnimation: boolean | null; dustDefender: boolean | null; calibration: boolean | null;
};
type Telemetry = { cpu: number | null; gpu: number | null; gpuAsleep: boolean; fans: { id: string; rpm: number | null }[];
  onAcPower: boolean; battery: number | null; failsafe: boolean };
/** What src-tauri/src/opensense.rs says of the laptop. */
export type OpenSenseStatus = { installed: boolean; ready: boolean; problem: string | null; telemetry: Telemetry | null; controls: Controls | null };
type Change = { kind: string; value?: string | number | boolean; fan?: string; light?: string };

export type OpenSenseGroup = "fans" | "lights" | "power";
type Base = { id: string; label: string; group: OpenSenseGroup;
  /** Said first; the same button pressed again does it. */
  confirm?: string };
export type OpenSenseControl = Base & (
  | { kind: "toggle"; checked: boolean; set: (value: boolean) => void }
  | { kind: "choice"; value: string; options: { id: string; label: string }[]; select: (id: string) => void }
  | { kind: "level"; value: number; scale: RadeonScale; set: (value: number) => void; adjust: (direction: -1 | 1) => void }
  | { kind: "action"; detail?: string; run: () => void });

let status: OpenSenseStatus | undefined;
let turn = 0;
let reading: Promise<void> | undefined;
let writing: Promise<void> | undefined;
/** The latest value of each setting still to be sent: a slider moves faster than the laptop answers. */
const waiting = new Map<string, Change>();
const viewers = new Set<() => void>();
const subscribe = (viewer: () => void) => { viewers.add(viewer); return () => { viewers.delete(viewer); }; };

function publish(next: OpenSenseStatus) {
  status = next;
  viewers.forEach((viewer) => viewer());
}

function refresh(): Promise<void> {
  if (!isTauri) { if (!status) publish(sample()); return Promise.resolve(); }
  // What is being written answers with the laptop's new state by itself.
  if (writing) return writing;
  return reading ??= (async () => {
    const asked = turn;
    const next = await invoke<OpenSenseStatus>("opensense_status").catch((error): OpenSenseStatus =>
      ({ installed: status?.installed ?? false, ready: false, problem: String(error), telemetry: null, controls: null }));
    // A change made meanwhile makes this answer old.
    if (asked === turn && !writing) publish(next);
  })().finally(() => { reading = undefined; });
}

/** Shows the change at once, then sends it. */
function change(next: Change, patch: Partial<Controls>) {
  ++turn;
  if (status?.controls) publish({ ...status, controls: { ...status.controls, ...patch } });
  if (!isTauri) return;
  waiting.set([next.kind, next.fan, next.light].join(":"), next);
  writing ??= (async () => {
    for (const [key, entry] of waiting) {
      waiting.delete(key);
      const mine = turn;
      try {
        const answer = await invoke<OpenSenseStatus>("opensense_set", { change: entry });
        if (mine === turn && !waiting.size) publish(answer);
        if (entry.kind === "gpuMode") toast(t("Restart the PC to use the new graphics mode"));
      } catch (error) {
        toast(errorText(error), "warn");
        const real = await invoke<OpenSenseStatus>("opensense_status").catch(() => undefined);
        if (real && !waiting.size) publish(real);
      }
    }
  })().finally(() => { writing = undefined; });
}

/** Temperatures and speeds are read again every two seconds, only while someone looks at them. Over a game the
 *  Control Center is a window of its own: `host` tells which one is looked at. */
export function useOpenSense(host: RefObject<HTMLElement | null>) {
  const now = useSyncExternalStore(subscribe, () => status);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { if (!(host.current?.ownerDocument ?? document).hidden) void refresh(); }, 2000);
    return () => window.clearInterval(timer);
  }, [host]);
  return now;
}

const FAN_MODES = [["Auto", "Automatic"], ["Max", "Maximum"], ["Custom", "Manual"]] as const;

const COLORS = [["#FFFFFF", "White"], ["#FF0000", "Red"], ["#FF6A00", "Orange"], ["#FFD500", "Yellow"], ["#00FF00", "Green"], ["#00E5FF", "Light blue"],
  ["#0040FF", "Blue"], ["#8000FF", "Purple"], ["#FF00A0", "Pink"]] as const;
const MODES: Record<string, string> = { Quiet: "Quiet", Balanced: "Balanced", Performance: "Performance", Turbo: "Turbo", Eco: "Eco",
  Hybrid: "Hybrid", Discrete: "Dedicated graphics only", Automatic: "Automatic", Left: "Left", Right: "Right", Up: "Upward", Down: "Downward",
  Wave: "Waves", MotionPoint: "Motion point", ZoomIn: "Zoom in", Raindrop: "Raindrops", RowWave: "Row wave", PingPong: "Ping-pong", LightShow: "Light show",
  FollowOperatingMode: "Follows the operating mode", PerKey: "Key by key", LightBar: "Light bar", FrontLightBar: "Front light bar", LeftLightBar: "Left light bar",
  RightLightBar: "Right light bar", RearLightBar: "Rear light bar", TurboKey: "Turbo key", ModeKey: "Mode key", CoverLogo: "Lid logo", BaseLogo: "Base logo",
  MagKey: "MagForce keys" };
const named = (value: string) => t(MODES[value] ?? words(value));
/** «LightBar» and «Gpu2» as they are read. */
function words(value: string) { return value.replace(/^Cpu$/, "CPU").replace(/^Gpu/, "GPU ").replace(/([a-z])([A-Z])/g, "$1 $2").trim(); }

/** Only the settings this laptop has. */
export function openSenseControls(now: OpenSenseStatus | undefined): OpenSenseControl[] {
  const own = now?.controls;
  if (!own) return [];
  const toggle = (group: OpenSenseGroup, field: "antiThrottle" | "coolBoost" | "backlightAutoOff" | "windowsKey" | "lcdOverdrive" | "fnLock"
    | "chargeLimit" | "usbCharging" | "bootAnimation" | "calibration", label: string, confirm?: string): OpenSenseControl[] => {
    const checked = own[field];
    return checked === null ? [] : [{ id: "opensense:" + field, group, label: t(label), kind: "toggle", checked, confirm: checked ? undefined : confirm,
      set: (value) => change({ kind: field, value }, { [field]: value }) }];
  };
  const level = (id: string, group: OpenSenseGroup, label: string, value: number, [min, max, step]: [number, number, number], unit: string,
    put: (value: number) => void): OpenSenseControl => {
    const set = (offset: number) => {
      const next = min + Math.max(0, Math.min(max - min, Math.round(offset / step) * step));
      if (Number.isFinite(next) && next !== value) put(next);
    };
    return { id, group, label, kind: "level", value: value - min, set, adjust: (direction) => set(value - min + direction * step),
      scale: { max: max - min, step, text: (offset) => min + offset + unit } };
  };
  const pick = (id: string, group: OpenSenseGroup, label: string, choice: Pick | null, kind: string, patch: (value: string) => Partial<Controls>,
    target: Partial<Change> = {}): OpenSenseControl[] => choice ? [{ id, group, label, kind: "choice", value: choice.value,
    options: choice.options.map((id) => ({ id, label: named(id) })), select: (value) => { if (value !== choice.value) change({ kind, value, ...target }, patch(value)); } }] : [];

  const boosts = own.fanMode !== "Custom" ? [] : own.boosts.flatMap((fan): OpenSenseControl[] => {
    const patch = (next: Partial<typeof fan>) => ({ boosts: own.boosts.map((entry) => entry.id === fan.id ? { ...entry, ...next } : entry) });
    return [
      level("opensense:boost:" + fan.id, "fans", t("{name} fan boost", { name: named(fan.id) }), fan.percent, [0, 100, 10], "%",
        (percent) => change({ kind: "fanBoost", fan: fan.id, value: percent }, patch({ percent, curve: false }))),
      { id: "opensense:curve:" + fan.id, group: "fans", label: t("{name} fan follows its curve", { name: named(fan.id) }), kind: "toggle", checked: fan.curve,
        set: (curve) => change({ kind: "fanCurve", fan: fan.id, value: curve }, patch({ curve })) },
    ];
  });

  const lights = own.lights.flatMap((light): OpenSenseControl[] => {
    const id = (name: string) => `opensense:${name}:${light.id}`;
    // With one light its name says nothing more.
    const label = (text: string) => own.lights.length > 1 ? `${named(light.location)} · ${t(text)}` : t(text);
    const patch = (next: Partial<Light>) => ({ lights: own.lights.map((entry) => entry.id === light.id ? { ...entry, ...next } : entry) });
    const target = { light: light.id };
    const steps = light.levels;
    const evenly = steps.length > 1 && steps.every((value, index) => value === steps[0] + index * (steps[1] - steps[0]));
    const color = light.color?.toUpperCase();
    return [
      ...(evenly ? [level(id("brightness"), "lights", label("Light brightness"), light.brightness, [steps[0], steps[steps.length - 1], steps[1] - steps[0]], "%",
        (brightness) => change({ kind: "lightBrightness", value: brightness, ...target }, patch({ brightness })))] : []),
      ...(light.effects.length > 1 ? pick(id("effect"), "lights", label("Light effect"), { value: light.effect, options: light.effects }, "lightEffect",
        (effect) => patch({ effect }), target) : []),
      ...(color ? [{ id: id("color"), group: "lights" as const, label: label("Light color"), kind: "choice" as const, value: color,
        options: [...(COLORS.some(([known]) => known === color) ? [] : [{ id: color, label: color }]), ...COLORS.map(([id, name]) => ({ id, label: t(name) }))],
        select: (value: string) => { if (value !== color) change({ kind: "lightColor", value, ...target }, patch({ color: value })); } }] : []),
      ...(light.random !== null ? [{ id: id("random"), group: "lights" as const, label: label("Random colors"), kind: "toggle" as const, checked: light.random,
        set: (random: boolean) => change({ kind: "lightRandom", value: random, ...target }, patch({ random })) }] : []),
      ...(light.speed ? [level(id("speed"), "lights", label("Effect speed"), light.speed[0], [light.speed[1], light.speed[2], 1], "",
        (speed) => change({ kind: "lightSpeed", value: speed, ...target }, patch({ speed: [speed, light.speed![1], light.speed![2]] })))] : []),
      ...pick(id("direction"), "lights", label("Effect direction"), light.direction, "lightDirection",
        (value) => patch({ direction: { value, options: light.direction?.options ?? [] } }), target),
    ];
  });

  return [
    ...pick("opensense:operating", "fans", t("Operating mode"), own.operatingMode, "operatingMode",
      (value) => ({ operatingMode: { value, options: own.operatingMode?.options ?? [] } })),
    ...(own.fanMode !== null ? [{ id: "opensense:fans", group: "fans" as const, label: t("Fan mode"), kind: "choice" as const, value: own.fanMode,
      options: FAN_MODES.map(([id, label]) => ({ id, label: t(label) })),
      select: (value: string) => { if (value !== own.fanMode) change({ kind: "fanMode", value }, { fanMode: value }); } }] : []),
    ...boosts,
    ...(own.fanMode === "Auto" ? toggle("fans", "antiThrottle", "Speed up near the heat limit") : []),
    ...toggle("fans", "coolBoost", "CoolBoost"),
    ...(own.dustDefender !== null ? [{ id: "opensense:dust", group: "fans" as const, label: t("Clean the fans"), kind: "action" as const,
      detail: own.dustDefender ? t("Cleaning…") : undefined, confirm: t("The fans will run backwards for a moment to clear the dust. Press again to start."),
      run: () => change({ kind: "dustDefender" }, { dustDefender: true }) }] : []),
    ...lights,
    ...toggle("lights", "backlightAutoOff", "Turn the keyboard light off when idle"),
    ...toggle("power", "chargeLimit", "Stop charging at 80%"),
    ...toggle("power", "usbCharging", "USB charging while off"),
    ...(own.usbFloor !== null ? [level("opensense:usbFloor", "power", t("Stop USB charging at"), own.usbFloor, [10, 30, 10], "%",
      (usbFloor) => change({ kind: "usbFloor", value: usbFloor }, { usbFloor }))] : []),
    ...toggle("power", "windowsKey", "Windows key"),
    ...toggle("power", "fnLock", "Fn lock"),
    ...toggle("power", "lcdOverdrive", "Display overdrive"),
    ...pick("opensense:gpu", "power", t("Graphics mode"), own.gpuMode, "gpuMode", (value) => ({ gpuMode: { value, options: own.gpuMode?.options ?? [] } })),
    ...toggle("power", "bootAnimation", "Startup animation and sound"),
    ...toggle("power", "calibration", "Battery calibration",
      t("The battery will charge, empty and charge again. It will take a few hours with the charger plugged in. Press again to start.")),
  ];
}

/** What the card and the page say of the laptop now. */
export function openSenseReadings(now: OpenSenseStatus | undefined) {
  const live = now?.telemetry;
  if (!live) return [];
  const fan = (chip: string) => live.fans.find(({ id }) => id === chip)?.rpm;
  const reading = (id: string, label: string, temperature: number | null, asleep: boolean) => ({ id, label,
    value: asleep ? t("Asleep") : temperature === null ? "–" : `${Math.round(temperature)}°`, detail: fan(id) == null ? "" : `${fan(id)} RPM` });
  return [reading("Cpu", "CPU", live.cpu, false), reading("Gpu", "GPU", live.gpu, live.gpuAsleep)];
}

export const fanModeName = (now: OpenSenseStatus) => {
  const label = FAN_MODES.find(([id]) => id === now.controls?.fanMode)?.[1];
  return label && t(label);
};

/** Whether this is a compatible Acer laptop with OpenSense on it. */
export function useOpenSenseInstalled() {
  useEffect(() => { void refresh(); }, []);
  return useSyncExternalStore(subscribe, () => !!status?.installed);
}

/** A sample laptop for the browser preview (npm run dev). */
function sample(): OpenSenseStatus {
  return { installed: true, ready: true, problem: null,
    telemetry: { cpu: 71, gpu: 58, gpuAsleep: false, fans: [{ id: "Cpu", rpm: 3420 }, { id: "Gpu", rpm: 2980 }], onAcPower: true, battery: 80, failsafe: false },
    controls: { fanMode: "Auto", boosts: [{ id: "Cpu", percent: 30, curve: false }, { id: "Gpu", percent: 40, curve: false }], antiThrottle: true, coolBoost: false,
      operatingMode: { value: "Balanced", options: ["Quiet", "Balanced", "Performance", "Turbo"] }, gpuMode: null,
      lights: [{ id: "Keyboard", location: "Keyboard", effect: "Wave", effects: ["Static", "Breathing", "Wave"], brightness: 75, levels: [0, 25, 50, 75, 100],
        speed: [5, 1, 9], direction: { value: "Right", options: ["Left", "Right"] }, color: null, random: null }],
      backlightAutoOff: false, windowsKey: true, lcdOverdrive: null, fnLock: null, chargeLimit: true, usbCharging: false, usbFloor: null,
      bootAnimation: null, dustDefender: false, calibration: false } };
}
