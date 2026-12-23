// Core 3.1.0 (emulation item 4): the pure rules behind Settings › Emulation › Consoles and the game page's Play check
// (readiness.tsx). No imports, so node's tests read them as they are.

export type ReadyState = "ready" | "emulator" | "core" | "bios";

/** The row's value: the state in two words or fewer. */
export function stateLabel(state: ReadyState): string {
  switch (state) {
    case "ready": return "Ready";
    case "emulator": return "No emulator";
    case "core": return "No core";
    case "bios": return "BIOS missing";
  }
}

/** The consoles to check: each once, in the order first seen, DS always (item 4 names it). */
export function consolesToCheck(platforms: ReadonlyArray<string | null | undefined>): string[] {
  const seen = new Set<string>();
  for (const platform of [...platforms, "nds"]) if (platform && !seen.has(platform)) seen.add(platform);
  return [...seen].slice(0, 64);
}

/** "Play · BIOS missing": the button keeps its word and adds the note. */
export function playLabel(play: string, note: string | null): string {
  return note ? `${play} · ${note}` : play;
}
