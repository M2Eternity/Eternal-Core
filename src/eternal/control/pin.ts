// Core 4.1.0 (board M41Double, "A controller pinned to a game"): Options › Controller. The pinned one is always player 1 in that
// game (src-tauri/src/eternal/control/mod.rs `pinned`), and Core asks before the start when it isn't on.
import { create } from "zustand";
import type { Game } from "../../types";
import { eternalSettings, setEternal } from "../settings";
import { padFor } from "./controls";
import type { Kind, LivePad } from "./api";

export type Pin = { key: string; name: string; kind: string };

export const usePinSheet = create<{ game: Game | null }>(() => ({ game: null }));
export const openPinSheet = (game: Game) => usePinSheet.setState({ game });

export const padLabel = (pad: Pick<LivePad, "kind" | "name">) => (pad.kind === "generic" && pad.name ? pad.name : padFor(pad.kind as Kind).label);

export async function setPin(gameId: string, pin: Pin | null) {
  const next = { ...eternalSettings().controlPins };
  if (pin) next[gameId] = pin; else delete next[gameId];
  await setEternal({ controlPins: next });
}
