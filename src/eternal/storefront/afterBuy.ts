// A new game showing up after you buy it (Core 1.4.0, signed off 20 Dec).
//
// Core reads the owned Steam games only on a full rescan, so a game bought through Buy used to show up only after a
// restart. Now, after any Buy, Core asks Steam whether the game is owned when it gets the screen back (the shop's
// window closes, Big Picture's store closes, Core's store window closes, or Core's window takes the focus again) and
// every 15 seconds for two minutes after that; as soon as Steam lists it, Core rescans and puts "New in your
// library" in Activities with its cover, where A installs it (a one-line hook in shell/CoreActivities.tsx).
// Downloads started in Big Picture get their row too: Rust follows Steam's records every 15 seconds
// (src-tauri/src/eternal/library_watch.rs) and says "core-download-found"; a game the library doesn't have yet
// brings a rescan.
import { isTauri } from "../../api";
import { notify, type Notice } from "../../notifications";
import { gameById, gameNoticeMedia, rescan, startInstall, useStore } from "../../store";
import type { Game } from "../../types";
import { core } from "../coreApi";
import { coreLog } from "../downloads/log";

const CHECK_EVERY_MS = 15_000;
/** How long Core keeps checking once it has the screen back. */
const AFTER_BACK_MS = 2 * 60_000;
/** A purchase Core never got the screen back from stops being watched after this. */
const AWAY_MS = 60 * 60_000;
/** The notice's id prefix: Activities installs the game on A. */
const NEW_GAME = "core-new-game:";

type Pending = { game: Game; route: string; since: number; backAt: number | null; checking: boolean };
const pending = new Map<number, Pending>();
let timer: number | undefined;

const inLibrary = (id: string) => useStore.getState().games.some((game) => game.id === id && !game.hidden);

/** Starts watching for a game bought through one of Buy's routes (or a key being activated). */
export function watchForPurchase(game: Game, route: string) {
  const appid = game.steamAppId;
  if (!appid || inLibrary(game.id)) return;
  const known = pending.get(appid);
  pending.set(appid, { game, route, since: Date.now(), backAt: known?.backAt ?? null, checking: false });
  coreLog("info", "[core] after buy: watching", game.id, route);
  tick();
}

/** Core has the screen back: check now, then every 15 seconds for two minutes. */
export function purchaseScreenBack() {
  if (!pending.size) return;
  const now = Date.now();
  for (const entry of pending.values()) entry.backAt = now;
  void checkAll();
  tick();
}

function tick() {
  if (timer !== undefined) return;
  timer = window.setInterval(() => {
    const now = Date.now();
    for (const [appid, entry] of pending) {
      const over = entry.backAt != null ? now - entry.backAt > AFTER_BACK_MS : now - entry.since > AWAY_MS;
      if (over) { pending.delete(appid); coreLog("info", "[core] after buy: stopped watching", entry.game.id); }
    }
    if (!pending.size) { window.clearInterval(timer); timer = undefined; return; }
    void checkAll(true);
  }, CHECK_EVERY_MS);
}

async function checkAll(onlyBack = false) {
  for (const [appid, entry] of pending) {
    if (entry.checking || (onlyBack && entry.backAt == null)) continue;
    entry.checking = true;
    try {
      const owned = inLibrary(entry.game.id) || await core<boolean | null>("steam_owns", { appid });
      if (owned) await found(appid, entry);
    } catch (error) {
      coreLog("warn", "[core] after buy", error);
    } finally {
      entry.checking = false;
    }
  }
}

/** Waits for a scan under way, then rescans if the game still isn't there. */
async function rescanFor(id: string) {
  for (let n = 0; n < 60 && useStore.getState().scanning; n++) await new Promise((done) => setTimeout(done, 500));
  if (!inLibrary(id)) await rescan(true);
  return inLibrary(id);
}

async function found(appid: number, entry: Pending) {
  if (!(await rescanFor(entry.game.id))) return; // Steam's list and the library disagree for a moment: next check.
  pending.delete(appid);
  const game = useStore.getState().games.find((g) => g.id === entry.game.id)!;
  coreLog("info", "[core] after buy: in the library", game.id);
  notify({ key: "New in your library" }, "good", "installs", false,
    { ...gameNoticeMedia(game), detail: game.name, eventId: `${NEW_GAME}${game.id}` });
}

/** A "New in your library" notice whose game can be installed now. */
function installable(notice: Notice): Game | null {
  const id = notice.media?.eventId?.startsWith(NEW_GAME) ? notice.media.eventId.slice(NEW_GAME.length) : null;
  const game = id ? gameById(id) : null;
  return game && !game.installed && !useStore.getState().installs[game.id] ? game : null;
}

/** Activities: the A button's word on a notice, when Core gives it one ("Install"). */
export function coreNoticeAction(notice: Notice): string | null {
  return installable(notice) ? "Install" : null;
}

/** Activities: A on a notice. True when Core took it (the download starts and shows as a row). */
export function runCoreNotice(notice: Notice): boolean {
  const game = installable(notice);
  if (!game) return false;
  void startInstall(game);
  return true;
}

// ---- Downloads started outside Core, and Core getting the screen back -----------------------------------

let rescanAt = 0;
let started = false;
export function watchNewGames() {
  if (started || !isTauri) return;
  started = true;
  void (async () => {
    const { listen } = await import("@tauri-apps/api/event");
    await listen("core-buy-back", () => purchaseScreenBack());
    await listen("core-store-window-closed", () => purchaseScreenBack());
    await listen<string>("core-download-found", ({ payload }) => {
      if (typeof payload !== "string" || inLibrary(payload)) return;
      // A game bought in Big Picture and downloading before Core has it: one rescan, at most every 30 seconds.
      if (Date.now() - rescanAt < 30_000) return;
      rescanAt = Date.now();
      void rescanFor(payload);
    });
    window.addEventListener("focus", () => purchaseScreenBack());
    // From now on Rust follows new Steam downloads every 15 seconds.
    await core<string[]>("steam_follow_downloads").catch((error) => coreLog("warn", "[core] downloads", error));
  })();
}
