// Core 4.1.0 (board M41Menu, "One menu for every controller"): which rows a controller has, and where every row of the old
// controller sheet went. Each controller shows only what it has. Pure (menuRows.test.mjs); ControlMenu.tsx puts words, values
// and presses on them.

export type RowId = "buttons" | "motion" | "trackpads" | "touchpad" | "light" | "mic" | "pointer" | "held" | "nunchuk" | "buzz"
  | "menus" | "ab" | "ownmap" | "feel" | "check" | "hear" | "copy" | "unpair";

export type MenuPad = {
  kind: string;
  /** Nintendo's layout: A sits where others have B. */
  nintendo: boolean;
  /** He made a map of his own for Core's menus. */
  ownMap: boolean;
  /** Paired over Bluetooth, and here now. */
  paired: boolean;
};

const MOTION = new Set(["dualsense", "steam2026", "steam", "pro3"]);
const RUMBLE = new Set(["dualsense", "xbox", "steam", "steam2026", "pro3", "gamecube", "generic"]);

export function rowsFor(pad: MenuPad): RowId[] {
  const { kind } = pad;
  if (kind === "wiimote") return ["pointer", "held", "nunchuk", "buzz", "check"];
  if (kind === "guitar") return ["buttons", "check", ...(pad.paired ? ["unpair" as const] : [])];
  return [
    "buttons",
    ...(MOTION.has(kind) ? ["motion" as const] : []),
    ...(kind === "steam2026" ? ["trackpads" as const] : []),
    ...(kind === "dualsense" ? ["light" as const, "touchpad" as const, "mic" as const] : []),
    "menus",
    ...(pad.nintendo || kind === "pro3" ? ["ab" as const] : []),
    ...(pad.ownMap ? ["ownmap" as const] : []),
    ...(RUMBLE.has(kind) ? ["feel" as const] : []),
    "check", "hear", "copy",
    ...(pad.paired ? ["unpair" as const] : []),
  ];
}

/** Every row the old sheet and Settings › Controllers had for one controller, and its place now ("menu:<row>", or "settings" for
 *  what belongs to the PC and not to one controller). The test reads this, so nothing he used can go missing. */
export const OLD_ROWS: Readonly<Record<string, string>> = {
  "core-pad-about": "menu:check",
  "core-light-bar": "menu:light",
  "core-vibration": "menu:feel",
  "core-nintendo-swap": "menu:ab",
  "core-remap-0": "menu:menus", "core-remap-1": "menu:menus", "core-remap-2": "menu:menus", "core-remap-3": "menu:menus",
  "core-remap-4": "menu:menus", "core-remap-5": "menu:menus", "core-remap-6": "menu:menus", "core-remap-7": "menu:menus",
  "core-remap-10": "menu:menus", "core-remap-11": "menu:menus",
  "core-remap-reset": "menu:menus",
  "core-wiimote": "settings",
  "core-wiimote-pointer": "menu:pointer",
  "core-steam-wiimote": "settings",
  "core-pad-unpair": "menu:unpair",
  "core-button-test": "menu:check",
  "core-control-tester": "menu:check",
  "core-control-player": "menu:options",
};

/** The next place in the rows, two columns wide, read down each column as drawn (the first half left, the second half right). */
export function stepRow(at: number, count: number, action: "up" | "down" | "left" | "right", columns: 1 | 2): number | "out" | "edge" {
  if (columns === 1) {
    if (action === "left" || action === "right") return "edge";
    const next = at + (action === "up" ? -1 : 1);
    return next < 0 ? "out" : next >= count ? "edge" : next;
  }
  const half = Math.ceil(count / 2);
  const right = at >= half;
  const line = right ? at - half : at;
  if (action === "up") return line === 0 ? "out" : at - 1;
  if (action === "down") return at + 1 >= (right ? count : half) ? "edge" : at + 1;
  if (action === "left") return right ? line : "edge";
  return right || half + line >= count ? (right ? "edge" : count > half ? count - 1 : "edge") : half + line;
}
