// Press and hold, for a button that does one thing when tapped and another when held (Core 1.3.0): X in
// Activities (tap clears one notice, hold clears them all) and the Control Center's power button (tap
// sleeps, hold powers off). A crimson ring fills while the button is held; letting go after the tap window
// but before the ring is full does nothing.
//
// A pad's release reaches the screen that owns the press (input.ts, `padRepeat`), so the screen's useInput
// passes `holdRepeat` as its padRepeat. A keyboard key is followed by its keyup; a press with no release
// to wait for (a click on a footer hint) counts as a tap.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import "./hold.css";
import { onInputOwnerLost, type Action, type Handler, type Result } from "../input";

/** Released within this, it was a tap. */
export const TAP_MS = 280;

type Origin = Parameters<Handler>[3];
type Press = { started: number; key?: string; device: "pad" | "keys" | "pointer"; done: boolean; seen: number };
/** A held pad button repeats to its screen (input.ts: first after 340 ms, then every 95 ms). If the repeats
 *  stop, the release was missed (another screen took the pad): the hold ends with nothing done. */
const PAD_SILENCE_MS = 520;

export type HoldState = { holding: boolean; ms: number };

export function usePressHold({ action, ms, onTap, onDone }: { action: Action; ms: number; onTap: () => void; onDone: () => void }) {
  const press = useRef<Press | undefined>(undefined);
  const timers = useRef<number[]>([]);
  const [holding, setHolding] = useState(false);
  const [pressed, setPressed] = useState(false);
  const latest = useRef({ onTap, onDone });
  latest.current = { onTap, onDone };

  const clear = useCallback(() => {
    timers.current.forEach((timer) => { window.clearTimeout(timer); window.clearInterval(timer); });
    timers.current = [];
  }, []);
  const cancel = useCallback(() => {
    clear();
    press.current = undefined;
    setHolding(false);
    setPressed(false);
  }, [clear]);
  useEffect(() => cancel, [cancel]);

  const begin = (device: Press["device"], key?: string) => {
    if (press.current) return;
    const current: Press = { started: performance.now(), key, device, done: false, seen: performance.now() };
    press.current = current;
    setPressed(true);
    timers.current.push(window.setTimeout(() => { if (press.current === current) setHolding(true); }, TAP_MS));
    if (device === "pad") {
      const watch = window.setInterval(() => {
        if (press.current !== current) { window.clearInterval(watch); return; }
        if (!current.done && performance.now() - current.seen > PAD_SILENCE_MS) cancel();
      }, 60);
      timers.current.push(watch);
    }
    timers.current.push(window.setTimeout(() => {
      if (press.current !== current) return;
      if (current.device === "pad" && performance.now() - current.seen > PAD_SILENCE_MS) { cancel(); return; }
      current.done = true;
      cancel();
      latest.current.onDone();
    }, ms));
  };
  const release = (device: Press["device"]) => {
    const current = press.current;
    if (!current || current.device !== device) return;
    const tapped = !current.done && performance.now() - current.started < TAP_MS;
    cancel();
    if (tapped) latest.current.onTap();
  };

  // Keyboard: the key's own keyup ends the press. Losing the window or the screen ends it with nothing done.
  useEffect(() => {
    if (!pressed) return;
    const up = (event: KeyboardEvent) => {
      if (press.current?.device === "keys" && event.key === press.current.key) release("keys");
    };
    const stop = onInputOwnerLost(cancel);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", cancel);
    return () => {
      stop();
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", cancel);
    };
  }, [pressed]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Call from the screen's useInput for `action`. */
  const handle = (repeat: boolean, phase: "press" | "release" | undefined, origin: Origin, key?: string): Result => {
    if (phase === "release") { release("pad"); return "silent"; }
    if (repeat) { if (press.current?.device === "pad") press.current.seen = performance.now(); return "silent"; }
    if (origin === "browserPad" || origin === "nativePad") { begin("pad"); return "silent"; }
    if (key) { begin("keys", key); return "silent"; }
    latest.current.onTap();
    return "silent";
  };
  const lastPointer = useRef(0);
  /** Spread on the button so a mouse or touch can hold it too; its click then does nothing more. */
  const pointer = {
    onPointerDown: (event: ReactPointerEvent) => { if (event.button === 0) { lastPointer.current = Date.now(); begin("pointer"); } },
    onPointerUp: () => release("pointer"),
    onPointerLeave: () => { if (press.current?.device === "pointer") cancel(); },
    onPointerCancel: () => { if (press.current?.device === "pointer") cancel(); },
  };
  /** A click that no pointer press came before (assistive tools): a tap. */
  const click = () => { if (Date.now() - lastPointer.current > 1500) latest.current.onTap(); };
  const holdRepeat = (pressed: Action) => pressed === action;
  return { holding, ms, handle, pointer, click, holdRepeat, cancel };
}

/** The ring that fills while held (drawn from TAP_MS, when it shows, to the end). */
export function HoldRing({ state, className }: { state: HoldState; className?: string }) {
  if (!state.holding) return null;
  const from = Math.min(.9, TAP_MS / state.ms);
  return <svg className={`core-hold-ring${className ? " " + className : ""}`} viewBox="0 0 32 32" aria-hidden="true"
    style={{ "--core-hold-ms": `${state.ms - TAP_MS}ms`, "--core-hold-from": `${(1 - from) * 88}` } as CSSProperties}>
    <circle className="core-hold-track" cx="16" cy="16" r="14" />
    <circle className="core-hold-fill" cx="16" cy="16" r="14" />
  </svg>;
}
