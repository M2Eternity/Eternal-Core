// Core 4.1.0 (board M41New, "A new controller, ready in a minute"): the three steps' rules. Pure (newSteps.test.mjs); NewPad.tsx
// draws them. No figures about delay anywhere, and a tip only where Core knows it changes something.
import { pro3Mode } from "../padNotes.ts";

export const FEELS = [
  { id: "standard", name: "Standard", words: "As the game's makers meant it", curve: "linear", power: 1 },
  { id: "steady", name: "Steady", words: "Small moves stay small, for aiming", curve: "precise", power: 2 },
  { id: "quick", name: "Quick", words: "Small moves go further, for turning", curve: "fast", power: 0.6 },
] as const;
export type Feel = (typeof FEELS)[number];

/** Where the circle's dot sits for a stick pushed to x, y (-1 to 1), as Core Control's own curve moves it (engine.rs shape_stick). */
export function feltAt(x: number, y: number, power: number, inner = 0.06, outer = 0.98): [number, number] {
  const length = Math.hypot(x, y);
  if (length <= inner) return [0, 0];
  const out = Math.min(1, (length - inner) / (outer - inner)) ** power;
  return [x / length * out, y / length * out];
}

/** The buttons of step 3: everything the controller prints, but Home (Core's own, and it would open the Control Center). */
export const stepButtons = (names: readonly (readonly [string, string])[]) =>
  names.map(([id]) => id).filter((id) => !["ls", "rs", "home", "extra"].includes(id));

/** Step 1: what the press on the lit button means. The lit one is the controller's own A (Nintendo's sits at the right). */
export function firstPress(pressed: ReadonlySet<string>, nintendo: boolean): "none" | "as-read" | "swap" | "leave" {
  if (pressed.has("a")) return "as-read";
  if (pressed.has("b")) return nintendo ? "swap" : "leave";
  return "none";
}

export type Tip = { text: string; value: string; warn: boolean };
/** One true line about the connection, only where it would change something for him. */
export function connectionTip(kind: string, vendor: number, connection: string | null): Tip | null {
  const bluetooth = /bluetooth/i.test(connection ?? "");
  if (kind === "dualsense" && bluetooth) return { text: "Plug in for full haptics", value: "Bluetooth", warn: false };
  if (kind === "pro3" && pro3Mode(vendor) !== "D") return { text: "Set its back switch to D for motion", value: `On ${pro3Mode(vendor)}`, warn: true };
  return null;
}
