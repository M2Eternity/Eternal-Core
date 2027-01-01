// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** The assistant in Aster's own window: its mascot is the top bar's logo that wakes up. Over anything else the notices'
 *  window draws it (NoticeOverlay.tsx). Which of the two is decided in one place, notice_overlay.rs. */
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { isTauri } from "../api";
import { invoke } from "../asterApi";
import { AssistantStage } from "../assistant/AssistantStage";
import { dismiss, greet, namesAhead, stageGone, start } from "../assistant/conductor";
import { assistantSettings, onSignal, packReady, useAssistant, useAssistantFiles } from "../assistant/session";
import { MARK, type Place, type Scene } from "../assistant/stage";
import { usePageHidden } from "../hooks";
import { idleFor, Layer, useInput } from "../input";
import { outOfSight, useStore } from "../store";
import { Glyph } from "./Glyph";

/** The top bar's logo, when nothing covers it. */
function logo() {
  const icon = document.querySelector<HTMLElement>(".aster-brand .aster-brand-icon"), rect = icon?.getBoundingClientRect();
  if (!icon || !rect?.width) return null;
  const top = document.elementsFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2).find((one) => !one.closest(".assistant-layer"));
  return top?.closest(".aster-brand") ? { icon, rect } : null;
}
function place(): Place {
  const own = logo();
  if (own) return { x: own.rect.x, y: own.rect.y, scale: own.rect.height / MARK.height, home: true, shade: false, width: innerWidth };
  const scale = Math.min(innerWidth / 1920, innerHeight / 1080);
  return { x: MARK.x * scale, y: MARK.y * scale, scale, home: false, shade: false, width: innerWidth };
}
/** Whether the page behind the logo is light: the letter has the logo's own colour. */
function onLight() {
  const icon = logo()?.icon, [r = 255, g = 255, b = 255] = icon ? getComputedStyle(icon).color.match(/[\d.]+/g)?.map(Number) ?? [] : [];
  return icon ? r * .3 + g * .59 + b * .11 < 128 : !!document.querySelector(".app.aster-light");
}

export const assistantLevels = (level: (who: "person" | "aster", value: number) => void) =>
  onSignal((signal) => { if (signal.event === "level") level(signal.who === "aster" ? "aster" : "person", Number(signal.level) || 0); });

/** The first time the graphics card draws the light it takes a quarter of a second, and the arrival stood still for it.
 *  It is drawn once before anybody calls, too faint to be seen. */
let rehearsed = false;
const REHEARSAL: Scene = { n: 1, act: "arrive" };
const offstage = (): Place => { const scale = Math.min(innerWidth / 1920, innerHeight / 1080); return { x: MARK.x * scale, y: MARK.y * scale, scale, home: false, shade: true, width: innerWidth }; };
const nothing = () => {}, silent = () => nothing;
function Rehearsal() {
  const layer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { layer.current?.showPopover?.(); }, []);
  return <div ref={layer} className="assistant-layer is-rehearsal" popover="manual" aria-hidden="true"><AssistantStage scene={REHEARSAL} place={offstage} listen={silent} gone={nothing} close={null} /></div>;
}

let greeted = false;
/** `ready`: the interface is there and nothing else is being shown. */
export function AssistantLayer({ ready }: { ready: boolean }) {
  const scene = useAssistant((state) => state.scene), talking = useAssistant((state) => state.talking), behind = useStore((state) => state.appInFront);
  const layer = useRef<HTMLDivElement>(null);
  const hidden = usePageHidden(), veiled = useStore((state) => state.gameVeil), seen = !hidden && !veiled;
  // Who draws it: this page, the notices' window over another program, or that window over one of Aster's own. Until it
  // has been said, as it looks from here. The greeting is only this page's.
  const [drawn, setDrawn] = useState<"page" | "over" | "own" | null>(null);
  const talks = !!scene && scene.act !== "hello";
  const shown = !!scene && (talks && drawn ? drawn === "page" : !behind && seen);
  const [light, setLight] = useState(false);
  useEffect(start, []);
  useEffect(() => {
    if (!isTauri) return;
    const event = listen<"page" | "over" | "own">("aster-assistant-place", ({ payload }) => setDrawn(payload), { target: "main" });
    return () => void event.then((off) => off(), () => {});
  }, []);
  useEffect(() => {
    if (!talks) return setDrawn(null);
    // The sheet over the scene can come and go in the middle of a sentence.
    if (isTauri) void invoke("notice_overlay_assistant", { state: { act: "sight", page: Math.floor(performance.timeOrigin), look: performance.now(), seen } }).catch(() => {});
  }, [talks, seen]);
  useEffect(() => {
    if (!ready || greeted) return;
    const timer = window.setTimeout(() => {
      greeted = true;
      const { enabled, hello, language } = assistantSettings();
      if (enabled && hello && packReady(language) && !outOfSight() && logo()) greet();
    }, 900);
    return () => window.clearTimeout(timer);
  }, [ready]);
  const [rehearsing, setRehearsing] = useState(false), able = useAssistantFiles((files) => packReady(assistantSettings().language, files));
  const enabled = useStore((state) => assistantSettings(state.settings?.aster?.assistant).enabled), idle = ready && seen && !behind && !scene && able && enabled;
  useEffect(() => {
    if (!idle || rehearsed) return;
    let timer = 0;
    // Never while somebody goes through the page: it would be felt there instead.
    const wait = () => { timer = window.setTimeout(() => {
      if (idleFor() < 2000) return wait();
      rehearsed = true;
      setRehearsing(true);
      namesAhead();
      timer = window.setTimeout(() => setRehearsing(false), 1200);
    }, 2000); };
    wait();
    return () => { window.clearTimeout(timer); setRehearsing(false); };
  }, [idle]);
  useLayoutEffect(() => {
    if (!shown) return;
    setLight(onLight());
    // Above the panels already open; one that opens later still comes above it.
    layer.current?.showPopover?.();
    document.documentElement.toggleAttribute("data-assistant", !!logo());
    return () => document.documentElement.removeAttribute("data-assistant");
  }, [shown]);
  // The circle beside the answer: it sends Aster away before it closes anything else, also with Aster's panel in front.
  useInput((action, repeat) => {
    if (action !== "b" || repeat) return false;
    dismiss();
    return "silent";
  }, Layer.update + 30, talking && (shown || drawn === "own"), undefined, undefined, true);
  const levels = useCallback(assistantLevels, []);
  if (!shown) return rehearsing ? <Rehearsal /> : null;
  return <div ref={layer} className="assistant-layer" popover="manual"><AssistantStage scene={scene} place={place} light={light} listen={levels} gone={stageGone} close={<Glyph b="b" size={0.82} />} /></div>;
}
