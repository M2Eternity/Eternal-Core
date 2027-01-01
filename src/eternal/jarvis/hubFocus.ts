// Core 2.5.0: the Jarvis hub's focus (moved out of JarvisTab.tsx in 4.1.0 so Backlog, Play and Watch use the same one): the
// nearest item in the direction pressed, among a section's `[data-hub-item]`s. A presses the focused one.
import { useEffect, useState, type RefObject } from "react";
import { Layer, useInput, type Action } from "../../input";
import { nearestOf, type Dir } from "./hubNearest";

const DIRS = new Set<Action>(["up", "down", "left", "right"]);

/** The item to move to from `from` in `dir`, among a section's `[data-hub-item]`s: the nearest whose centre lies that way. */
export function nearest(box: HTMLElement | null, from: string | null, dir: Dir): string | null {
  if (!box) return null;
  const items = Array.from(box.querySelectorAll<HTMLElement>("[data-hub-item]")).filter((node) => node.getClientRects().length);
  return nearestOf(items.map((node) => { const { left, top, width, height } = node.getBoundingClientRect(); return { id: node.dataset.hubItem!, left, top, width, height }; }), from, dir);
}

/** A section's focus: the D-pad moves between its items, A presses the focused one. */
export function useHubFocus(box: RefObject<HTMLElement | null>, active: boolean, press: (id: string) => void, first?: string | null,
  priority: number = Layer.view + 1) {
  const [focused, setFocused] = useState<string | null>(first ?? null);
  useEffect(() => {
    if (!active) return;
    // The first item once the section has drawn, and again when the focused item is gone.
    const frame = requestAnimationFrame(() => {
      const items = Array.from(box.current?.querySelectorAll<HTMLElement>("[data-hub-item]") ?? []);
      if (!focused || !items.some((node) => node.dataset.hubItem === focused)) setFocused(items[0]?.dataset.hubItem ?? null);
    });
    return () => cancelAnimationFrame(frame);
  });
  useEffect(() => {
    if (!active || !focused) return;
    box.current?.querySelector<HTMLElement>(`[data-hub-item="${CSS.escape(focused)}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, focused]); // eslint-disable-line react-hooks/exhaustive-deps
  useInput((action) => {
    if (DIRS.has(action)) {
      const next = nearest(box.current, focused, action as Dir);
      if (!next) return "edge";
      setFocused(next);
      return;
    }
    if (action === "a" && focused) { press(focused); return; }
    return false;
  }, priority, active);
  return [focused, setFocused] as const;
}
