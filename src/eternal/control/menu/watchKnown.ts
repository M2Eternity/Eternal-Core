// Core 4.1.0 (boards M41Menu and M41New): keeps the list of controllers Core knows, and brings up a new one's three steps the
// first time it's seen. It looks when the set of controllers changes (Aster's own pad state, which every window already gets) and
// when a game ends; nothing polls. His own controllers from before 4.1.0 all count as set up (known.ts firstList).
import { api } from "../../../api";
import { gamesRunning, setupDone, useStore } from "../../../store";
import { fullScreenVideoPlaying } from "../../controls/overVideo";
import { useCoreShell } from "../../controls/state";
import { core } from "../../coreApi";
import { padKind } from "../../pads/identify";
import { eternalSettings, setEternal } from "../../settings";
import { controlState, type LivePad } from "../api";
import { openControlPage, useControlPage } from "../open";
import { firstList, mayAsk, padId, seen, waiting, withSetup, type KnownPads } from "./known";

const SETTLE_MS = 1500;
let here: LivePad[] = [];
let timer = 0;
let busy = false;

/** What Core keeps about controllers from before 4.1.0. */
async function firstLook(connected: LivePad[]): Promise<KnownPads> {
  const prefs = eternalSettings();
  const checks = await core<{ key: string }[]>("pad_check_list").catch(() => []);
  const found = [...Object.keys(prefs.buttonMaps), ...Object.keys(prefs.padIdentities), ...checks.map((check) => check.key.split("|")[1] ?? ""),
    // A kept player's key is SDL's id in hex: the vendor and product sit at bytes 4 and 8, low byte first.
    ...prefs.controlPlayers.map((key) => /^[0-9a-f]{32}/i.test(key) ? `${key.slice(10, 12)}${key.slice(8, 10)}:${key.slice(18, 20)}${key.slice(16, 18)}` : "")];
  const list = firstList({ usedBefore: setupDone(), found, connected }, Date.now());
  api.log("info", `[core:control] the controllers Core knows: ${Object.keys(list).length} count as set up`);
  return list;
}

async function look() {
  if (busy || !useStore.getState().settings) return;
  busy = true;
  try {
    // A controller that just came on is in Core's list a moment later: the first ask wakes it.
    await controlState();
    await new Promise((done) => window.setTimeout(done, 700));
    here = (await controlState()).pads.filter((pad) => pad.kind !== "wiimote");
    const before = eternalSettings().knownPads ?? await firstLook(here);
    const next = seen(before, here, Date.now());
    if (next !== eternalSettings().knownPads) await setEternal({ knownPads: next });
  } catch { /* the next change looks again */ } finally { busy = false; }
  offer();
}
const soon = () => { window.clearTimeout(timer); timer = window.setTimeout(() => void look(), SETTLE_MS); };

/** The three steps, when a new controller is here and nothing is in the way. Mid-game it just works, and they wait. */
function offer() {
  const pad = waiting(eternalSettings().knownPads ?? undefined, here);
  if (!pad) return;
  const state = useStore.getState();
  const shell = useCoreShell.getState();
  if (!mayAsk({ games: gamesRunning(state).length, launching: !!state.launching, menu: !!state.overlay || shell.navigationBusy || !!shell.dropOpen, video: fullScreenVideoPlaying(),
    page: useControlPage.getState().open, setUp: setupDone() && shell.available, asleep: document.hidden })) return;
  api.log("info", `[core:control] a new controller: ${pad.kind}, its three steps come up`);
  openControlPage({ view: "new", pad: pad.key, from: "new controller" });
}

/** His three steps are done, or he left them: this controller never asks again. */
export function setUpDone(pad: Pick<LivePad, "kind" | "name" | "vendor" | "product">) {
  void setEternal({ knownPads: withSetup(eternalSettings().knownPads ?? {}, pad, Date.now()) });
}
/** Whether this one's steps are done (the menu's Options offer them again). */
export const isSetUp = (pad: Pick<LivePad, "kind" | "vendor" | "product">) => eternalSettings().knownPads?.[padId(pad)]?.setup !== false;

type PadState = { available?: boolean; pads?: { id: number; virtual?: boolean; vendorId?: number | null; productId?: number | null; name?: string | null }[] };
export function watchKnownPads() {
  let last = "";
  void import("@tauri-apps/api/event").then(({ listen }) => listen<PadState>("aster-pad-state", ({ payload }) => {
    const now = (payload.pads ?? []).filter((pad) => !pad.virtual).map((pad) => `${padKind(pad.vendorId, pad.productId, pad.name)}:${pad.id}`).join(" ");
    if (now !== last) { last = now; soon(); }
  }, { target: "main" })).catch(() => {});
  let clear = false;
  useStore.subscribe((state, previous) => {
    if (!previous.settings && state.settings) soon();
    // A game or a menu that was in the way is gone: the steps that waited may come up.
    const free = !state.running.length && !state.launching && !state.overlay;
    if (free && !clear && here.length) window.setTimeout(offer, 2500);
    clear = free;
  });
  if (useStore.getState().settings) soon();
}
