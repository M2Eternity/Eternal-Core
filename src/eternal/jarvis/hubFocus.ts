// Core 2.5.0: the Jarvis hub's focus (moved out of JarvisTab.tsx in 4.1.0 so Backlog, Play and Watch use the same one): the
// nearest item in the direction pressed, among a section's `[data-hub-item]`s. A presses the focused one.
import { useEffect, useState, type RefObject } from "react";
import { Layer, useInput, type Action } from "../../input";

type Dir = "up" | "down" | "left" | "right";
const DIRS = new Set<Action>(["up", "down", "left", "right"]);

/** The item to move to from `from` in `dir`, among a section's `[data-hub-item]`s: the nearest whose centre lies that way. */
export function nearest(box: HTMLElement | null, from: string | null, dir: Dir): string | null {
  if (!box) return null;
  const items = Array.from(box.querySelectorAll<HTMLElement>("[data-hub-item]")).filter((node) => node.getClientRects().length);
  const here = items.find((node) => node.dataset.hubItem === from)?.getBoundingClientRect();
  if (!here) return items[0]?.dataset.hubItem ?? null;
  const cx = here.left + here.width / 2, cy = here.top + here.height / 2;
  let best: { id: string; score: number } | null = null;
  for (const node of items) {
    if (node.dataset.hubItem === from) continue;
    const r = node.getBoundingClientRect();
    const x = r.left + r.width / 2 - cx, y = r.top + r.height / 2 - cy;
    const along = dir === "left" ? -x : dir === "right" ? x : dir === "up" ? -y : y;
    const across = dir === "left" || dir === "right" ? Math.abs(y) : Math.abs(x);
    if (along <= 4) continue;
    // Rows first: something in the same row or column wins over something nearer on the slant.
    const score = along + across * 2.5;
    if (!best || score < best.score) best = { id: node.dataset.hubItem!, score };
  }
  return best?.id ?? null;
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
