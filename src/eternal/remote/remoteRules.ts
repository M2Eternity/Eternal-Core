// Core 4.1.0 (drawing 113, M41Remote): what each button of his Sofabaton X2 and its small WB1 button does in Core. Pure, so
// remote.test.mjs runs it with node. Rust (src-tauri/src/eternal/remote.rs) hears the remote and sends a button's name, how it
// was pressed and what is in front; this decides the action. Each button has one address at the remote's end, so what it does
// is changed here and never in its app again.

export type RemoteKind = "press" | "again" | "release" | "twice" | "long" | "paired";
export type RemoteFront = "core" | "game" | "other";
export type RemoteEvent = { button: string; kind: RemoteKind; count: number; front: RemoteFront };

/** A choice he can give a button. `safe`: it also works while a game (or anything else) is in front. */
export type RemoteAction = { id: string; label: string; safe?: boolean };

const ACTIONS: readonly RemoteAction[] = [
  { id: "pad", label: "As on a controller" },
  { id: "none", label: "Nothing" },
  { id: "volume:tv", label: "The TV's own", safe: true }, { id: "volume:pc", label: "Windows' volume", safe: true },
  { id: "media", label: "What's playing", safe: true }, { id: "playPause", label: "Play and pause", safe: true },
  { id: "channel", label: "Next channel, or next page" }, { id: "ends", label: "Top and end of a list" },
  { id: "seek", label: "Back and forward in a film" },
  { id: "x", label: "Options" }, { id: "menu", label: "More" }, { id: "search", label: "Search" }, { id: "jarvis", label: "Jarvis" },
  { id: "home", label: "Home" }, { id: "orbit", label: "Orbit" }, { id: "activities", label: "Activities" }, { id: "controlCenter", label: "Control Center" },
  { id: "back", label: "Back" }, { id: "fullPage", label: "Full page" },
  { id: "run", label: "Runs until you let go" },
  { id: "screen", label: "The other screen" },
  { id: "open:stremio", label: "Stremio" }, { id: "open:youtube", label: "YouTube" }, { id: "open:discord", label: "Discord" }, { id: "open:music", label: "Music" },
  { id: "open:quickResume", label: "Quick Resume" }, { id: "open:library", label: "Library" }, { id: "open:club", label: "Club" },
  { id: "tvOff", label: "TV off", safe: true },
  { id: "suspendTvOff", label: "Suspend the game, TV off", safe: true },
];

/** One line he can change, with what it may be. The first choice is how it comes. */
export type RemoteSlot = { id: string; label: string; choices: readonly string[]; home?: boolean };
export type RemoteGroup = { id: string; label: string; buttons: readonly string[]; slots: readonly RemoteSlot[] };

const APPS = ["open:stremio", "open:youtube", "open:discord", "open:quickResume", "jarvis", "screen", "open:music", "open:library", "open:club", "search", "activities", "none"] as const;
const first = (id: string) => [id, ...APPS.filter((one) => one !== id)];

export const GROUPS: readonly RemoteGroup[] = [
  { id: "channel", label: "Channel up and down", buttons: ["chup", "chdown"], slots: [
    { id: "channel", label: "Press", choices: ["channel", "ends", "none"] }, { id: "channelHold", label: "Hold", choices: ["run", "none"] }] },
  { id: "arrows", label: "OK and arrows", buttons: ["ok", "up", "down", "left", "right"], slots: [
    { id: "arrows", label: "Press", choices: ["pad"] }, { id: "okHold", label: "Hold OK", choices: ["x", "fullPage", "jarvis", "none"] }] },
  { id: "volume", label: "Volume", buttons: ["volup", "voldown", "mute"], slots: [
    { id: "volume", label: "Press", choices: ["volume:tv", "volume:pc", "none"] }, { id: "volumeHold", label: "Hold", choices: ["run", "none"] }] },
  { id: "play", label: "Play and skip", buttons: ["previous", "play", "next"], slots: [
    { id: "play", label: "Press", choices: ["media", "seek", "none"] }, { id: "playHold", label: "Hold play", choices: ["none", "open:music", "jarvis"] }] },
  { id: "menu", label: "Menu", buttons: ["menu"], slots: [
    { id: "menu", label: "Press", choices: ["x", "menu", "search", "orbit", "none"] }, { id: "menuHold", label: "Hold", choices: ["controlCenter", "fullPage", "jarvis", "none"] }] },
  { id: "home", label: "Home", buttons: ["home"], slots: [
    { id: "home", label: "Press", choices: ["home", "controlCenter", "orbit"] }, { id: "homeTwice", label: "Twice", choices: ["screen"] },
    { id: "homeHold", label: "Hold", choices: ["controlCenter", "orbit", "activities", "none"] }] },
  { id: "back", label: "Back", buttons: ["back"], slots: [
    { id: "back", label: "Press", choices: ["back"] }, { id: "backHold", label: "Hold", choices: ["home", "none"] }] },
  { id: "touch", label: "Touch shortcuts", buttons: ["touch1", "touch2", "touch3", "touch4", "touch5", "touch6"], slots:
    (["open:stremio", "open:youtube", "open:discord", "open:quickResume", "jarvis", "screen"] as const).map((id, at) => ({ id: `touch${at + 1}`, label: `Shortcut ${at + 1}`, choices: first(id) })) },
  { id: "small", label: "The small button", buttons: ["one", "two"], slots: [
    { id: "one", label: "Once", choices: ["scene:auto", "playPause", "tvOff", "none"], home: true },
    { id: "two", label: "Twice", choices: ["suspendTvOff", "tvOff", "scene:auto", "playPause", "none"], home: true }] },
];

const SLOTS: ReadonlyMap<string, RemoteSlot> = new Map(GROUPS.flatMap((group) => group.slots.map((slot) => [slot.id, slot] as const)));

export const groupOf = (button: string): RemoteGroup | undefined => GROUPS.find((group) => group.buttons.includes(button));

/** What of his house a button may do: a scene he labelled for Core, or a light. Never a lock, the garage, the alarm, a switch or
 *  anything else, whatever the settings say; Rust refuses those again (home_assistant.rs). */
export type HomeThing = { id: string; name: string; kind: string };
export function mayRun(thing: HomeThing | undefined): thing is HomeThing {
  return !!thing && (thing.kind === "scene" && /^scene\.[a-z0-9_]+$/.test(thing.id) || thing.kind === "toggle" && /^light\.[a-z0-9_]+$/.test(thing.id));
}

/** The scene the small button starts with: his movie lights when he has them, else his first scene. */
export function firstScene(things: readonly HomeThing[]): HomeThing | undefined {
  const scenes = things.filter((thing) => thing.kind === "scene" && mayRun(thing));
  return scenes.find((thing) => /movie|film|cinema/i.test(thing.name)) ?? scenes[0];
}

export type RemoteChoices = Readonly<Record<string, string>>;

/** What a slot does: his choice when it is one the slot may have, else how it comes. */
export function choiceOf(slotId: string, chosen: RemoteChoices): string {
  const slot = SLOTS.get(slotId);
  if (!slot) return "none";
  const mine = chosen[slotId];
  if (mine && (slot.choices.includes(mine) || slot.home && /^scene:(scene|light)\.[a-z0-9_]+$/.test(mine))) return mine;
  return slot.choices[0];
}

export const actionLabel = (id: string): string => ACTIONS.find((action) => action.id === id)?.label ?? "";
/** Works while a game is in front: volume, what's playing, the lights and the TV. Nothing that opens a page or presses a button. */
export const worksOverGame = (action: string): boolean => action.startsWith("scene:") || !!ACTIONS.find((one) => one.id === action)?.safe;

const ARROWS = new Set(["up", "down", "left", "right"]);
const PLUS = new Set(["volup", "chup", "next"]);

export type RemoteStep = { action: string; /** The way it goes, for the pairs: +1 or -1. */ way: 1 | -1; button: string;
  /** start: keep going until the release; stop: it was let go; once: a single press. */ run: "once" | "start" | "stop" };

/** What one event of the remote asks for, or null for nothing. */
export function stepFor(event: RemoteEvent, chosen: RemoteChoices): RemoteStep | null {
  const { button, kind } = event;
  const group = groupOf(button);
  if (!group || kind === "paired") return null;
  const way: 1 | -1 = PLUS.has(button) ? 1 : -1;
  const pressSlot = group.id === "touch" || group.id === "small" ? button === "one" || button === "two" ? button : button : group.id;
  const press = choiceOf(pressSlot, chosen);
  const holdSlot = button === "ok" ? "okHold" : group.id === "channel" ? "channelHold" : group.id === "volume" ? "volumeHold" : button === "play" ? "playHold"
    : ["menu", "home", "back"].includes(group.id) ? `${group.id}Hold` : "";
  const runs = ARROWS.has(button) || holdSlot !== "" && choiceOf(holdSlot, chosen) === "run" && button !== "mute";
  const step = (action: string, run: RemoteStep["run"] = "once"): RemoteStep | null => action === "none" ? null : { action, way, button, run };
  if (kind === "press") return step(press);
  if (kind === "twice") return step(choiceOf("homeTwice", chosen));
  if (kind === "release") return runs ? step(press, "stop") : null;
  if (runs) return kind === "again" && event.count === 2 ? step(press, "start") : null;
  // A button without "run": its hold is its long press, or the third repeat of a hold (two can be two quick presses).
  if (holdSlot && (kind === "long" || kind === "again" && event.count === 3)) return step(choiceOf(holdSlot, chosen));
  return null;
}

/** The controller press an action stands for, when it is one: the page's own input takes it like any other. */
export function padPress(step: RemoteStep): string | null {
  switch (step.action) {
    case "pad": return step.button === "ok" ? "a" : step.button;
    case "back": return "b";
    case "x": case "menu": return step.action;
    case "channel": return step.way > 0 ? "rb" : "lb";
    case "ends": return step.way > 0 ? "lt" : "rt"; // channel up: to the top
    case "seek": return step.button === "play" ? "a" : step.way > 0 ? "rt" : "lt";
    default: return null;
  }
}

/** One screen at a time, and never the game: over a game (or anything else in front of Core) only volume, what's playing, the
 *  lights and the TV. Home twice always moves the remote, and on the monitor its presses go to the monitor's own pages. */
export function allowed(step: RemoteStep, front: RemoteFront, screen: "tv" | "monitor"): boolean {
  return front === "core" || worksOverGame(step.action) || step.action === "screen" || screen === "monitor" && padPress(step) !== null;
}

/** The same press in the words of the monitor's pages (dock_pad.rs). */
export const monitorPress = (press: string): string => press === "lt" ? "l2" : press === "rt" ? "r2" : press;

/** The TV's volume moves this much for a press. */
export const VOLUME_STEP = 2;

/** A group's right-hand words on the page. */
export function groupWords(group: RemoteGroup, chosen: RemoteChoices, t: (text: string, values?: Record<string, string | number>) => string, sceneName: (action: string) => string): string {
  const word = (slot: string) => { const action = choiceOf(slot, chosen); return action.startsWith("scene:") ? sceneName(action) : t(actionLabel(action)); };
  if (group.id === "home") return t("{press}, twice for the other screen", { press: word("home") });
  if (group.id === "touch") {
    const names = group.slots.map((slot) => choiceOf(slot.id, chosen)).filter((action) => action !== "none").map((action) => t(actionLabel(action)));
    return names.length > 3 ? t("{a}, {b} and {n} more", { a: names[0], b: names[1], n: names.length - 2 }) : names.join(", ") || t("Nothing");
  }
  return word(group.slots[0].id);
}
