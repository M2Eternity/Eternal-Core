// Core 4.1.0 (board M41Copy, "One layout, moved to another controller"): matches one controller's layout onto another by what
// each button does and where the fingers are, never by its printed name. Core Control's ids already are finger places (`a` is the
// lower face button on every pad, whatever is printed on it), so a button's twin is the same place on the other controller; only a
// button with a job and no such place is asked about. The layout it came from is never changed. Pure (copyModel.test.mjs).
import type { Profile } from "../api.ts";
import type { ButtonSet, PadTune, Presses, ProfileM3 } from "../gyro/api.ts";
import { defaultBinding, normalBinding } from "../bindingData.ts";
import { capabilities } from "../gyro/model.ts";

/** What matching needs to know about a controller (controls.ts Pad). */
export type CopyPad = { kind: string; names: readonly (readonly [string, string])[]; analog: boolean; rumble: boolean; sticks: readonly string[] };

const CORES_OWN = new Set(["home", "capture", "view", "menu"]);
const NOT_BUTTONS = new Set(["ls", "rs", "dpad", "extra"]);
/** The buttons of a pad that can carry a job. */
const buttonsOf = (pad: CopyPad) => pad.names.map(([id]) => id).filter((id) => !CORES_OWN.has(id) && !NOT_BUTTONS.has(id));

/** Nearest free places first, by the hand that presses it: a back button or pad for a button that had one. */
const NEAR: Record<string, string[]> = {
  l4: ["l5", "touchpad", "l3", "r4"], l5: ["l4", "touchpad", "l3", "r5"], r4: ["r5", "misc2", "r3", "l4"], r5: ["r4", "misc2", "r3", "l5"],
  touchpad: ["misc2", "l4", "r4", "l5", "r5"], misc2: ["touchpad", "r4", "l4", "r5", "l5"],
  l3: ["l4", "l5", "touchpad", "misc2"], r3: ["r4", "r5", "misc2", "touchpad"], x: ["r4", "r5", "l4"], y: ["r5", "r4", "l5"],
  lb: ["l4", "l5"], rb: ["r4", "r5"], lt: ["l5", "l4"], rt: ["r5", "r4"],
};

export type Missing = { control: string; binding: string };
export type Match = {
  /** Controls that keep their place. */
  twins: string[];
  /** Controls with a job and no such place on the other one. */
  missing: Missing[];
  /** Places on the other one that do nothing yet. */
  free: string[];
  /** Core's first idea for each missing one ("" leaves it out). */
  places: Record<string, string>;
  /** What else can't come along, in words ("motion", "trackpads", "rumble"). */
  left: ("motion" | "trackpads" | "touchpad" | "sticks")[];
};

const jobOf = (profile: Profile, control: string) => normalBinding(profile.bindings[control] ?? defaultBinding(control));
const hasJob = (profile: ProfileM3, control: string) => jobOf(profile, control) !== "none" || profile.shift.button === control
  || !!profile.presses?.[control] || (profile.sets ?? []).some((set) => set.switch === control || (set.bindings[control] ?? "none") !== "none");

export function match(from: CopyPad, to: CopyPad, profile: ProfileM3): Match {
  const there = new Set(buttonsOf(to));
  const source = buttonsOf(from);
  const twins = source.filter((id) => there.has(id));
  const missing = source.filter((id) => !there.has(id) && hasJob(profile, id)).map((control) => ({ control, binding: jobOf(profile, control) }));
  const free = buttonsOf(to).filter((id) => defaultBinding(id) === "none" && (!source.includes(id) || !hasJob(profile, id)));
  const taken = new Set<string>();
  const places: Record<string, string> = {};
  for (const { control } of missing) {
    const place = [...(NEAR[control] ?? []), ...free].find((id) => free.includes(id) && !taken.has(id)) ?? "";
    if (place) taken.add(place);
    places[control] = place;
  }
  const left: Match["left"] = [];
  const has = capabilities(to.kind);
  if (profile.gyro && profile.gyro.mode !== "off" && !has.gyro) left.push("motion");
  const used = Object.entries(profile.pads ?? {}).filter(([, pad]) => pad.mode !== "none").map(([id]) => id);
  if (used.some((id) => id !== "touchpad" && !has.pads.includes(id as "trackpad_l"))) left.push("trackpads");
  if (used.includes("touchpad") && !has.pads.includes("touchpad")) left.push("touchpad");
  if (Object.keys(profile.sticks).length && !to.sticks.length) left.push("sticks");
  return { twins, missing, free, places, left };
}

/** The layout as it lands on the other controller: `target` is the profile it goes into (its id, name and game stay). */
export function copied(from: CopyPad, to: CopyPad, profile: ProfileM3, places: Readonly<Record<string, string>>, target: ProfileM3): ProfileM3 {
  const { twins } = match(from, to, profile);
  const moved = new Map<string, string>([...twins.map((id) => [id, id] as const), ...Object.entries(places).filter(([, place]) => place)]);
  const place = (control: string) => moved.get(control) ?? "";
  const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  /** A control's job under its new place; written down only where the new place wouldn't do it by itself. */
  const bindings = (map: Record<string, string>, spare = true) => {
    const out: Record<string, string> = {};
    for (const [control, binding] of Object.entries(map)) { const to2 = place(control); if (to2 && (!spare || normalBinding(binding) !== defaultBinding(to2))) out[to2] = binding; }
    return out;
  };
  const keyed = <T,>(map: Record<string, T> | undefined) => {
    const out: Record<string, T> = {};
    for (const [control, value] of Object.entries(map ?? {})) { const to2 = place(control); if (to2) out[to2] = clone(value); }
    return out;
  };
  const presses = (map: Record<string, Presses> | undefined) => {
    const out = keyed(map);
    for (const press of Object.values(out)) if (press.with) { press.with = place(press.with); if (!press.with) press.withBinding = "none"; }
    return out;
  };
  const has = capabilities(to.kind);
  const gyro = <T extends ProfileM3["gyro"] | null>(tune: T): T | undefined => {
    if (!tune || !has.gyro) return undefined;
    const next = clone(tune);
    // "While touched" and "while gripping" need a pad and grips; aiming works everywhere.
    if ((next.when === "touch" && !has.pads.length) || (next.when === "grip" && !has.grip)) next.when = "lt_half";
    return next;
  };
  const pads = (map: Record<string, PadTune> | undefined) => Object.fromEntries(Object.entries(map ?? {})
    .filter(([id]) => has.pads.includes(id as "touchpad") || (has.pads.includes("touchpad") && !!map?.touchpad?.split)).map(([id, tune]) => [id, clone(tune)]));
  const sticks = <T,>(map: Record<string, T>) => Object.fromEntries(Object.entries(map).filter(([id]) => to.sticks.includes(id)).map(([id, tune]) => [id, clone(tune)]));
  const triggers = <T,>(map: Record<string, T>) => (to.analog ? clone(map) : {});

  const jobs: Record<string, string> = {};
  for (const [control] of moved) {
    const job = profile.bindings[control] ?? defaultBinding(control);
    jobs[control] = job;
  }
  const out: ProfileM3 = {
    ...clone(target),
    bindings: bindings(jobs),
    turbo: keyed(profile.turbo),
    shift: place(profile.shift.button) ? { button: place(profile.shift.button), bindings: bindings(profile.shift.bindings, false) } : { button: "", bindings: {} },
    sticks: sticks(profile.sticks) as ProfileM3["sticks"],
    triggers: triggers(profile.triggers) as ProfileM3["triggers"],
    socd: profile.socd || target.socd,
    rumble: to.rumble ? clone(profile.rumble) : clone(target.rumble),
    gyro: gyro(profile.gyro) ?? target.gyro,
    pads: pads(profile.pads),
    presses: presses(profile.presses),
    sets: (profile.sets ?? []).map((set): ButtonSet => ({ ...clone(set), switch: place(set.switch), bindings: bindings(set.bindings, false),
      sticks: sticks(set.sticks), triggers: triggers(set.triggers), gyro: gyro(set.gyro) ?? null, pads: pads(set.pads), presses: presses(set.presses) })),
  };
  return out;
}

// ——— Undo, for the rest of the evening ———

export type Undo = { at: number; kind: string; game: string | null; label: string;
  /** The profile as it was before. */
  before: Profile;
  /** The game used the "every game" layout before the copy, so undoing goes back to that. */
  followed: boolean };
/** An evening ends at 6 in the morning after the copy. */
export function undoEnds(at: number): number {
  const end = new Date(at);
  if (end.getHours() >= 6) end.setDate(end.getDate() + 1);
  end.setHours(6, 0, 0, 0);
  return end.getTime();
}
export const undoStands = (undo: Undo | null | undefined, now = Date.now()) => !!undo && now >= undo.at && now < undoEnds(undo.at);
