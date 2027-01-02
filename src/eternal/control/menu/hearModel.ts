// Core 4.1.0 (board M41Test, "See what the game really gets"): what each console's buttons are, which of Core's stand-in's
// buttons reaches each (as Core sets that emulator up, or as its own settings file says), and what to say when nothing arrives.
// It checks the setup, not the running emulator, and the page says so. Pure (hearModel.test.mjs); Rust: control/hears.rs.

export type ConsoleButton = { id: string; label: string; from: string };

const DPAD: ConsoleButton[] = [["up", "Up"], ["down", "Down"], ["left", "Left"], ["right", "Right"]].map(([id, label]) => ({ id, label, from: id }));
const make = (list: [id: string, label: string, from: string][]): ConsoleButton[] => [...DPAD, ...list.map(([id, label, from]) => ({ id, label, from }))];
const PLAYSTATION = make([["cross", "Cross", "a"], ["circle", "Circle", "b"], ["square", "Square", "x"], ["triangle", "Triangle", "y"],
  ["l1", "L1", "lb"], ["r1", "R1", "rb"], ["l2", "L2", "lt"], ["r2", "R2", "rt"], ["select", "Select", "view"], ["start", "Start", "menu"]]);
const SUPER = make([["b", "B", "a"], ["a", "A", "b"], ["y", "Y", "x"], ["x", "X", "y"], ["l", "L", "lb"], ["r", "R", "rb"], ["select", "Select", "view"], ["start", "Start", "menu"]]);
const NINTENDO = make([["b", "B", "a"], ["a", "A", "b"], ["y", "Y", "x"], ["x", "X", "y"], ["l", "L", "lb"], ["r", "R", "rb"], ["zl", "ZL", "lt"], ["zr", "ZR", "rt"],
  ["minus", "−", "view"], ["plus", "+", "menu"]]);
const SMALL = make([["a", "A", "b"], ["b", "B", "a"], ["select", "Select", "view"], ["start", "Start", "menu"]]);
/** The stand-in's own names, for an emulator whose buttons Core doesn't write. */
const XBOX = make([["a", "A", "a"], ["b", "B", "b"], ["x", "X", "x"], ["y", "Y", "y"], ["lb", "LB", "lb"], ["rb", "RB", "rb"], ["lt", "LT", "lt"], ["rt", "RT", "rt"],
  ["view", "View", "view"], ["menu", "Menu", "menu"]]);

/** By console and emulator, where Core (or the emulator's own list of known controllers) puts an Xbox pad's buttons. */
const KNOWN: Record<string, ConsoleButton[]> = {
  "nes:retroarch": SMALL, "fds:retroarch": SMALL, "gb:retroarch": SMALL, "gbc:retroarch": SMALL, "gba:retroarch": make([["a", "A", "b"], ["b", "B", "a"], ["l", "L", "lb"], ["r", "R", "rb"], ["select", "Select", "view"], ["start", "Start", "menu"]]),
  "snes:retroarch": SUPER, "nds:retroarch": SUPER, "nds:melonds": SUPER,
  "ps1:retroarch": PLAYSTATION, "ps1:duckstation": PLAYSTATION, "ps2:pcsx2": PLAYSTATION, "ps3:rpcs3": PLAYSTATION,
  "gc:dolphin": make([["a", "A", "a"], ["b", "B", "b"], ["x", "X", "x"], ["y", "Y", "y"], ["z", "Z", "rb"], ["l", "L", "lt"], ["r", "R", "rt"], ["start", "Start", "menu"]]),
  "switch:eden": NINTENDO, "wiiu:cemu": NINTENDO, "3ds:azahar": SUPER,
};
export const knowsNames = (platform: string, emulator: string) => `${platform}:${emulator}` in KNOWN;

/** The console's buttons, with what the emulator's own file says over what Core sets up. */
export function buttonsFor(platform: string, emulator: string, file: Readonly<Record<string, string>> = {}): ConsoleButton[] {
  return (KNOWN[`${platform}:${emulator}`] ?? XBOX).map((button) => ({ ...button, from: file[button.id] ?? button.from }));
}
/** The console buttons that light for what the stand-in sends now. */
export const heard = (buttons: readonly ConsoleButton[], sent: ReadonlySet<string>) => new Set(buttons.filter((button) => sent.has(button.from)).map((button) => button.id));

/** What a real controller the emulator reads itself gives, in the same places. */
const SDL: Record<string, number> = { a: 0, b: 1, x: 2, y: 3, view: 4, menu: 6, l3: 7, r3: 8, lb: 9, rb: 10, up: 11, down: 12, left: 13, right: 14 };
export function direct(pad: { buttons: number; axes: readonly number[] } | undefined): Set<string> {
  const out = new Set<string>();
  if (!pad) return out;
  for (const [id, at] of Object.entries(SDL)) if (Math.floor(pad.buttons / 2 ** at) % 2 === 1) out.add(id);
  if ((pad.axes[4] ?? 0) / 32767 >= 0.3) out.add("lt");
  if ((pad.axes[5] ?? 0) / 32767 >= 0.3) out.add("rt");
  return out;
}

export type Hears = {
  /** Its settings file could be read. */
  read: boolean;
  /** Console button → the stand-in's button, from that file. */
  map: Record<string, string>;
  /** The controller its file names for player 1, when it isn't an Xbox pad or a plain place in the list. */
  other: string | null;
  /** When the emulator's program last changed (epoch s; 0 unknown). */
  updated: number;
};
export type Trouble = { id: "off" | "player" | "drivers" | "file" | "shown"; title: string; words: string; fix: "player" | null };

/** Why nothing arrives, the first cause that holds, in the order a press would meet them. */
export function trouble(now: { emulator: string; pad: string | null; player: number; leader: string | null; drivers: boolean; real: boolean; showAll: boolean; hears: Hears | null }): Trouble | null {
  const title = "The game hears nothing";
  if (!now.pad) return { id: "off", title: "No controller is on", words: "Switch one on and press anything.", fix: null };
  if (now.player !== 1) return { id: "player", title, words: now.leader ? `${now.emulator} listens to player 1, and that is your ${now.leader}.` : `${now.emulator} listens to another controller.`, fix: "player" };
  if (!now.real && !now.drivers) return { id: "drivers", title, words: "Core Control's drivers aren't installed. Run Core setup again, and the game gets this controller.", fix: null };
  if (now.hears?.other) return { id: "file", title, words: `${now.emulator}'s own settings name another controller: ${now.hears.other}. Core leaves a layout you made there alone.`, fix: null };
  return null;
}

// ——— The last game played there ———

/** What the last game on a console really got since Core started (Rust: control/passed.rs). */
export type LastGame = { name: string; sent: number; lost: number };
/** It was played and heard nothing: presses went nowhere (not a stray one or two), and none reached it. */
export const silent = (last: LastGame | undefined) => !!last && last.sent === 0 && last.lost >= 3;

// ——— The list of consoles ———

/** One finished check, kept in Core's settings (`eternal.hearChecks`) by console. */
export type HearCheck = { at: number; pad: string; emulator: string; updated: number };
export type ConsoleState = { tone: "good" | "again" | "none"; words: string; value: string };
export function consoleState(check: HearCheck | undefined, emulator: string, updated: number, date: (at: number) => string, last?: LastGame): ConsoleState {
  if (silent(last)) return { tone: "again", words: "The last game you played got none of your presses", value: "Check" };
  if (!check) return { tone: "none", words: "Not checked yet", value: "Check" };
  if (check.emulator !== emulator) return { tone: "again", words: "Another emulator since the last check", value: "Check" };
  if (updated && check.updated && updated > check.updated) return { tone: "again", words: "Updated since the last check", value: "Check" };
  return { tone: "good", words: check.pad, value: date(check.at) };
}

/** Consoles whose pads shook: a short buzz is tried at the end there. */
const SHAKES = new Set(["n64", "gc", "wii", "wiiu", "switch", "ps1", "ps2", "ps3", "ps4", "dreamcast", "xbox", "xbox360"]);
export const shakes = (platform: string) => SHAKES.has(platform);
