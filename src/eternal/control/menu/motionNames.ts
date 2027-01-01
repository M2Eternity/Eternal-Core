// Core 4.1.0 (board M41Test, "Motion by name"): three names for the gyro settings Core Control already has (gyro.rs, the Gyro
// stop). Anything he changed himself is "Your own". Pure (motionNames.test.mjs).
import type { GyroTune } from "../gyro/api.ts";
import { GYRO_DEFAULT, whensFor } from "../gyro/model.ts";

export type MotionName = "off" | "casual" | "standard" | "expert" | "own";
export type Preset = { id: "casual" | "standard" | "expert"; name: string; words: string; tune: Pick<GyroTune, "mode" | "when"> };

/** What each name means on this controller. "While you touch the pad" needs a pad that feels a thumb; without one it's always on. */
export function presets(kind: string): Preset[] {
  const touch = whensFor(kind).includes("touch");
  const when = touch ? "touch" as const : "always" as const;
  return [
    { id: "casual", name: "Casual", words: "On while you aim", tune: { mode: "mouse", when: "lt_half" } },
    { id: "standard", name: "Standard", words: touch ? "On while you touch the pad" : "On all the time", tune: { mode: "mouse", when } },
    { id: "expert", name: "Expert", words: "Flick the stick to turn", tune: { mode: "flick", when } },
  ];
}

/** The feel a name keeps: how fast, how much up and down, how smooth. His one full turn and inverted aim stay his. */
const FEEL = ["sensitivity", "vertical", "smoothing"] as const;

export function nameOf(kind: string, gyro: Partial<GyroTune> | undefined): MotionName {
  const tune = { ...GYRO_DEFAULT, ...gyro };
  if (tune.mode === "off") return "off";
  if (FEEL.some((key) => tune[key] !== GYRO_DEFAULT[key])) return "own";
  return presets(kind).find((preset) => preset.tune.mode === tune.mode && preset.tune.when === tune.when)?.id ?? "own";
}
export const MOTION_WORDS: Record<MotionName, string> = { off: "Off", casual: "Casual", standard: "Standard", expert: "Expert", own: "Your own" };

/** His settings with this name's: the turn he matched and his inverted aim come along. */
export function named(kind: string, gyro: Partial<GyroTune> | undefined, id: Preset["id"]): GyroTune {
  const preset = presets(kind).find((entry) => entry.id === id)!;
  const old = { ...GYRO_DEFAULT, ...gyro };
  return { ...GYRO_DEFAULT, turn: old.turn, invertY: old.invertY, stickTo: old.stickTo, ...preset.tune };
}
