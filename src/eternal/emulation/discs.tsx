// Core 3.1.0 (Mark III plan, emulation item 10, "disc change while playing"; signed off 23 Dec 2026): a Change disc row
// in Now Playing's options (Control Center) and in Core's in-game menu, for a game with more than one disc. RetroArch and
// DuckStation take the next disc from Core (started from the game's disc list); Dolphin changes discs by itself when the
// game asks; PCSX2 and the rest say how in their own menu (src-tauri/src/eternal/disc_change.rs). No new page.
import { useEffect } from "react";
import { create } from "zustand";
import { isTauri } from "../../api";
import { errorText, t } from "../../i18n";
import { toast } from "../../store";
import type { Game } from "../../types";
import { core } from "../coreApi";
import { quiet } from "../notices/problem";
import { discValue, canChange, type DiscState } from "./discRules";

export const useDiscs = create<{ states: Record<string, DiscState | null>; asked: Record<string, number> }>(() => ({ states: {}, asked: {} }));

/** Asks Rust for a running game's discs, at most every 20 seconds per game. */
export function askDiscs(id: string, force = false) {
  if (!isTauri || !id.startsWith("custom:")) return;
  const asked = useDiscs.getState().asked[id] ?? 0;
  if (!force && Date.now() - asked < 20_000) return;
  useDiscs.setState((state) => ({ asked: { ...state.asked, [id]: Date.now() } }));
  void core<DiscState | null>("disc_state", { id }).then((found) => useDiscs.setState((state) => ({ states: { ...state.states, [id]: found } })))
    .catch(quiet("emulation", "the game's discs weren't read"));
}

/** Puts the next disc in, once Core has given the game the screen back. */
export async function nextDisc(id: string) {
  try {
    const found = await core<DiscState>("disc_next", { id });
    useDiscs.setState((state) => ({ states: { ...state.states, [id]: found } }));
    toast(t("Disc {n} is in", { n: found.current }), "good");
  } catch (error) {
    toast(errorText(error), "warn");
  }
}

export function useDiscState(game: Game | null | undefined): DiscState | null {
  const id = game?.emulationPlatform ? game.id : null;
  const found = useDiscs((state) => id ? state.states[id] ?? null : null);
  useEffect(() => { if (id) askDiscs(id); }, [id]);
  return found;
}

const DISC = <svg className="core-xi" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
  aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="2.2" /><path d="M15.5 6.5a6.5 6.5 0 0 1 2.4 3.2" /></svg>;

type Leave = (action: () => void, restore?: boolean, showMain?: boolean) => void;
type Row = { id: string; title: string; sub?: string; icon?: React.ReactNode; value?: string; disabled?: boolean; press: () => void };

/** Now Playing's options: the Change disc row for a multi-disc emulated game (none for any other game). Reads what's
 *  known and asks for the rest, so the row is there by the time the sheet opens. */
export function discRows(game: Game, leave: Leave): Row[] {
  if (!game.emulationPlatform) return [];
  const state = useDiscs.getState().states[game.id];
  if (state === undefined) { askDiscs(game.id); return []; }
  if (!state) return [];
  return [{
    id: "disc", title: t("Change disc"), icon: DISC, value: discValue(state), sub: state.line, disabled: !canChange(state),
    press: () => leave(() => void nextDisc(game.id), true),
  }];
}
