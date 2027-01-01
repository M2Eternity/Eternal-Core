// Core 4.1.0 (drawings 114 to 116): the one store behind the backlog, the journal and Jarvis's picks. One file in Core's own
// folder on this PC (backlog.rs), in Core's backup, never OneDrive. Everything he says about a title goes through here; the
// rules are pure in rules.ts. Logged as [core:backlog]: kinds and counts only, never a title or a word of a note.
import { create } from "zustand";
import { api, isTauri } from "../../api";
import { core } from "../coreApi";
import { completedOn } from "../game/complete";
import { gamePref, setGamePrefs } from "../game/prefs";
import { dayOf } from "../datedLog/rules";
import { addFinish, emptyBacklog, idOf, moveTitle, readBacklog, type Backlog, type Counts, type Finish, type Kind, type Note, type Place, type Status } from "./rules";

const WEB_KEY = "core.backlog.mock"; // outside the app (the browser build) there's no file
export const backlogLog = (line: string) => { if (isTauri) void api.log("info", `[core:backlog] ${line}`); };

/** `ready`: the file was read (or there is none yet). Until then, and after a file that can't be read, nothing is saved. */
type State = { data: Backlog; ready: boolean; /** The file is there but can't be read: shown on the page, never written over. */ broken: boolean };
export const useBacklog = create<State>(() => ({ data: emptyBacklog(), ready: false, broken: false }));
export const backlog = () => useBacklog.getState().data;

let loading: Promise<void> | null = null;
export function loadBacklog(): Promise<void> {
  return loading ??= (async () => {
    try {
      const text = isTauri ? await core<string | null>("backlog_load") : localStorage.getItem(WEB_KEY);
      const data = text ? readBacklog(JSON.parse(text)) : emptyBacklog();
      if (!data) throw new Error("not a backlog");
      useBacklog.setState({ data, ready: true, broken: false });
      backlogLog(`read: ${Object.keys(data.entries).length} title(s), ${data.finishes.length} finished, ${data.notes.length} note(s)`);
    } catch {
      useBacklog.setState({ broken: true });
      if (isTauri) void api.log("warn", "[core:backlog] its file couldn't be read, nor the copy before it; nothing is saved over them");
    }
  })();
}

let timer = 0;
let failed = false;
let saving = false;
async function save() {
  // One save at a time: a slow disk never lets an older one land after a newer one.
  if (saving) { timer = window.setTimeout(() => void save(), 300); return; }
  saving = true;
  timer = 0;
  const text = JSON.stringify(backlog());
  try {
    if (isTauri) await core<void>("backlog_save", { text });
    else localStorage.setItem(WEB_KEY, text);
    failed = false;
  } catch (error) {
    if (isTauri) void api.log("warn", `[core:backlog] not saved: ${String(error)}`);
    // Once more a little later: a folder busy for a moment; after that, the next change tries again.
    if (!failed) { failed = true; if (!timer) timer = window.setTimeout(() => void save(), 5_000); }
  } finally { saving = false; }
}

/** One change, kept at once in memory and in the file a moment later. Nothing changes before the file was read. */
export function change(next: (data: Backlog) => Partial<Backlog>): boolean {
  const { ready, data } = useBacklog.getState();
  if (!ready) return false;
  useBacklog.setState({ data: { ...data, ...next(data) } });
  if (!timer) timer = window.setTimeout(() => void save(), 300);
  return true;
}

// ——— What he says ———

export type TitleRef = { key: string; kind: Kind; name: string; place?: Place; poster?: string; background?: string };

/** His press on X: playing, waiting or dropped (finished goes through `finishTitle`). Returns the title that made room. */
export function setStatus(title: TitleRef, status: Exclude<Status, "finished">): string | null {
  let madeRoom: string | null = null;
  const was = backlog().entries[title.key]?.status;
  change((data) => {
    const moved = moveTitle(data, title, status, Date.now());
    madeRoom = moved.madeRoom;
    return { entries: moved.entries, finishes: moved.finishes };
  });
  if (title.kind === "game" && was === "finished" && status === "playing") markComplete(idOf(title.key), false);
  backlogLog(`a ${title.kind} moved to ${status}`);
  return madeRoom;
}

/** First in Up next (it waits until a place opens). */
export function putNext(title: TitleRef) {
  change((data) => {
    const moved = moveTitle(data, title, "waiting", Date.now());
    return { entries: { ...moved.entries, [title.key]: { ...moved.entries[title.key], next: true } }, finishes: moved.finishes };
  });
  backlogLog(`a ${title.kind} put first in Up next`);
}

/** Finished: the mark for the goal. `how` is "saw" only for a film or a season Core itself saw end. */
export function finishTitle(title: TitleRef, finish: Partial<Finish> & { how: Finish["how"] }) {
  change((data) => {
    const moved = moveTitle(data, title, "finished", Date.now());
    return { entries: moved.entries, finishes: addFinish(moved.finishes, { key: title.key, kind: title.kind, name: title.name, at: Date.now(), ...finish }) };
  });
  if (title.kind === "game") markComplete(idOf(title.key), true);
  backlogLog(`a ${title.kind} finished (${finish.how === "said" ? "he said so" : "Core saw the end"})`);
}

/** Stars and the one line, on the finish just made. */
export function rateFinish(key: string, season: number | undefined, rating: { stars?: number; line?: string }) {
  change((data) => {
    const at = data.finishes.findLastIndex((item) => item.key === key && (item.season ?? 0) === (season ?? 0));
    return at < 0 ? {} : { finishes: data.finishes.map((item, index) => index === at ? { ...item, ...rating } : item) };
  });
}

/** Mark as complete on the game's page and finished here are one thing (game/complete.ts keeps the day). */
function markComplete(id: string, on: boolean) {
  if (!!completedOn(id) === on) return;
  const marks = { ...gamePref("completed") };
  if (on) marks[id] = dayOf(Date.now()); else delete marks[id];
  void setGamePrefs({ completed: marks }).catch(() => {});
}

export const setGoal = (year: number, goal: number | null) => { change((data) => ({ goals: { ...data.goals, [year]: goal } })); };
export const setCounts = (counts: Partial<Counts>) => { change((data) => ({ counts: { ...data.counts, ...counts } })); };
export const askedOnce = (what: string) => { change((data) => data.asked.includes(what) ? {} : { asked: [...data.asked, what].slice(-2000) }); };
export const notForMe = (key: string) => { change((data) => ({ notForMe: [...data.notForMe.filter((item) => item !== key), key].slice(-2000) })); backlogLog("not for me, remembered"); };

// ——— Journal notes ———

/** One note a day for a game: saving again changes that day's note; an empty one takes it away. */
export function saveNote(gameId: string, day: string, text: string) {
  const words = text.trim().slice(0, 2000);
  change((data) => {
    const rest = data.notes.filter((note) => !(note.gameId === gameId && note.day === day));
    const note: Note = { id: `${gameId}:${day}`, gameId, day, at: Date.now(), text: words };
    return { notes: words ? [...rest, note] : rest };
  });
  backlogLog(words ? "a note saved" : "a note removed");
}
