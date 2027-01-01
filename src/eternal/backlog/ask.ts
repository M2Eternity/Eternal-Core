// Core 4.1.0 (drawing 47): an ask for a game, from the bar on Play or spoken anywhere (hold Select). It lives only while
// Jarvis's page is open: never saved, never logged, never sent.
import { create } from "zustand";
import { useStore } from "../../store";
import { isGameAsk, parseAsk, type Pill } from "./askRules";
import { backlogLog } from "./store";

type Ask = { /** His words, or null when he only pressed pills. */ words: string | null; pills: Pill[]; /** When it was asked; 0: nothing yet. */ at: number };
export const useAsk = create<Ask>(() => ({ words: null, pills: [], at: 0 }));
/** Play is the section in front, so a short ask ("an RPG") is taken for a game. */
export const askPlace = { onPlay: false };

export const clearAsk = () => useAsk.setState({ words: null, pills: [], at: 0 });
export const setPills = (pills: Pill[]) => useAsk.setState((now) => pills.length ? { pills, at: now.at || Date.now() } : { words: null, pills: [], at: 0 });
export const askPills = (pills: Pill[]) => useAsk.setState({ words: null, pills, at: Date.now() });

/** Takes the words when they ask for a game: opens Play on the answer. False: not for this. */
export function takeGameAsk(words: string, typed = false): boolean {
  if (!typed && !isGameAsk(words, askPlace.onPlay)) return false;
  const pills = parseAsk(words);
  useAsk.setState({ words: words.trim(), pills, at: Date.now() });
  backlogLog(`asked for a game (${typed ? "typed" : "spoken"}, ${pills.length} rule(s) understood)`);
  if (!askPlace.onPlay) useStore.setState({ view: "tonight", detailsId: null });
  return true;
}
