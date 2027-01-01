// Core 4.1.0: what opens over the pages for the backlog and the journal (BacklogLayer.tsx draws them), apart from the page
// code so a game's page, its Options and the watchers can open them without loading it.
import { create } from "zustand";
import { openGameDetails, useStore } from "../../store";
import type { Game } from "../../types";
import { api } from "../../api";
import type { Kind } from "./rules";
import type { TitleRef } from "./store";

type Layers = {
  /** X on a title: where it goes. */
  move: TitleRef | null;
  /** The finish moment: a title that was just finished. */
  finish: (TitleRef & { season?: number }) | null;
  /** The year's goal and what counts. */
  goal: boolean;
  /** A game's journal. `story`: shown start to end, once, after finishing. */
  journal: { game: Game; story?: boolean } | null;
  /** "Anything to remember?", after a backlog game closed. */
  after: { game: Game; minutes: number; day: string } | null;
};
export const useBacklogLayers = create<Layers>(() => ({ move: null, finish: null, goal: false, journal: null, after: null }));

export const openMove = (title: TitleRef) => useBacklogLayers.setState({ move: title });
export const openFinish = (title: TitleRef & { season?: number }) => useBacklogLayers.setState({ finish: title });
export const openGoal = () => useBacklogLayers.setState({ goal: true });
export const openJournal = (game: Game, story = false) => { api.log("info", "[core:backlog] journal opened"); useBacklogLayers.setState({ journal: { game, story } }); };

/** A title's own page: the game's, or Streaming on the show or film (it resumes where he was). */
export function openTitle(title: { key: string; kind: Kind; name: string; poster?: string; background?: string }, games: readonly Game[] = useStore.getState().games) {
  const id = title.key.slice(title.key.indexOf(":") + 1);
  if (title.kind === "game") {
    const game = games.find((item) => item.id === id);
    if (game) openGameDetails(game);
    return;
  }
  useStore.setState({ view: "streaming", detailsId: null });
  window.dispatchEvent(new CustomEvent("core:open-title", { detail: { type: title.kind === "film" ? "movie" : "series", id, name: title.name, poster: title.poster, background: title.background } }));
}
