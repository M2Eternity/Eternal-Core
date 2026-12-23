// Core 3.0.0: the in-game shortcut actions (Home + right stick in emulators, Home + left stick in PC games) and the
// small dial over the game (boards ScStick, ScLeft). The controls worker reads Home and the sticks and calls these;
// nothing here reads the pad.
//
// Contract (docs: common.md, "In-game shortcut actions"):
//   runIngameAction(id, phase)  phase "press" | "hold" | "release"
//   showDial(stick, game)       stick "left" | "right"
//   hideDial()
// Plus moveDial(x, y): the stick's position while the dial shows, so it can light the direction you're on.
//
// FIRST COMMIT: the API with stubbed bodies, so the controls worker can import it. The working bodies follow.

export type IngameActionId =
  | "emu.save" | "emu.load" | "emu.ffToggle" | "emu.rewind"
  | "pc.clip30" | "pc.gameMute" | "pc.lossless" | "pc.fps";
export type IngamePhase = "press" | "hold" | "release";
export type DialStick = "left" | "right";
/** What the caller knows about the game in front. Every field is optional: Core works out the rest itself. */
export type IngameGame = { id?: string; title?: string; name?: string; emulated?: boolean } | null | undefined;

export type IngameResult = { ok: boolean; title: string; sub?: string };

export const INGAME_ACTIONS: readonly IngameActionId[] = [
  "emu.save", "emu.load", "emu.ffToggle", "emu.rewind", "pc.clip30", "pc.gameMute", "pc.lossless", "pc.fps",
];

export async function runIngameAction(id: IngameActionId, phase: IngamePhase): Promise<IngameResult> {
  void id; void phase;
  return { ok: false, title: "Not ready yet" };
}

export function showDial(stick: DialStick, game?: IngameGame): void { void stick; void game; }

/** The stick's position, -1..1 on each axis, y down positive (the gamepad API's convention). */
export function moveDial(x: number, y: number): void { void x; void y; }

export function hideDial(): void {}
