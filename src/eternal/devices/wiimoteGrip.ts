// Core 4.1.0 (board M41Menu, a Wii Remote's "Held" row): held sideways like an old controller, with the D-pad at the left, the
// D-pad's directions turn with it and 2 and 1 take over as A and B. Pure (wiimoteGrip.test.mjs); wiimote.ts asks it per press.
const SIDEWAYS: Record<string, string> = { up: "left", right: "up", down: "right", left: "down", y: "a", x: "b", a: "y", b: "x" };

/** The action a press gives for how the remote is held. The Nunchuk's own presses never turn. */
export const gripped = <A extends string>(action: A, held: "upright" | "sideways" | undefined, nunchuk = false): A =>
  held === "sideways" && !nunchuk ? (SIDEWAYS[action] ?? action) as A : action;
