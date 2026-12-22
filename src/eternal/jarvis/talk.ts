// Core 2.5.0, the Jarvis hub's Talk (board T24Jarvis): what he asked lately and what Jarvis said, kept on this PC only (the
// page's own storage, never the settings file, never a backup) and never logged. X › Forget conversations clears it.
// home.ts's `rememberExchange` adds to it (the hold-Y panel, the widget and the Talk section's keyboard all end there).
import { create } from "zustand";
import { addTalk, readTalk, type TalkEntry } from "./hubRules";

const KEY = "core.jarvis.talk";

function load(): TalkEntry[] {
  try { return readTalk(JSON.parse(localStorage.getItem(KEY) ?? "[]")); } catch { return []; }
}
function save(list: TalkEntry[]) {
  try { if (list.length) localStorage.setItem(KEY, JSON.stringify(list)); else localStorage.removeItem(KEY); } catch { /* full: kept for this run only */ }
}

export const useTalkList = create<{ list: TalkEntry[] }>(() => ({ list: typeof localStorage === "undefined" ? [] : load() }));

export function keepTalk(entry: TalkEntry) {
  const list = addTalk(useTalkList.getState().list, entry);
  useTalkList.setState({ list });
  save(list);
}

export function forgetTalk() {
  useTalkList.setState({ list: [] });
  save([]);
}
