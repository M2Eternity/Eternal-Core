// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** The timers and the alarms set by voice, in the order they were set. They are kept when Aster closes, and the clock that
 *  waits for the next one is outside the page, which Windows slows down behind a game. */
import { invoke } from "../asterApi";
import type { Alert } from "./clock";

const KEY = "aster.assistant.alerts";
/** One that ended while Aster was closed or the PC slept still rings within this time; later it would only be a scare. */
const LATE = 10 * 60_000;

function read(): Alert[] {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(all) ? all.filter((one) => typeof one?.at === "number") : [];
  } catch { return []; }
}
let list = read();

function keep() {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* it still rings while Aster is open */ }
  void invoke("assistant_alert", { at: list.length ? Math.min(...list.map((one) => one.at)) : null }).catch(() => {});
}

export const alerts = () => list;
export function addAlert(alert: Alert) { list = [...list, alert]; keep(); }
export function removeAlerts(gone: Alert[]) { list = list.filter((one) => !gone.includes(one)); keep(); }
/** Those whose time has come, no longer kept. */
export function dueAlerts() {
  const now = Date.now(), over = list.filter((one) => one.at <= now && one.at > now - LATE);
  list = list.filter((one) => one.at > now);
  keep();
  return over;
}
/** Aster has just opened. */
export function resumeAlerts() {
  if (!list.length) return;
  list = list.filter((one) => one.at > Date.now() - LATE);
  keep();
}
