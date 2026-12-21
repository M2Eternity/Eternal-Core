// Core 2.1.0: where the picture-in-picture video sits while the Control Center is open. The Player card (and its
// extended view, which wins while it's open) registers its slot here, whichever window draws it: over a game the
// Control Center is a separate popup window, so a query of Core's own page never found the card's slot and the card
// showed an empty black box (his photo IMG_9425). pipPlayer.ts (build/2.1-media's) asks pipDockSlot() first and
// places the video by the slot's own window. The slot keeps the attribute data-core-pip-dock as before.
const slots: HTMLElement[] = [];

/** Registers a slot while it's mounted; the newest wins. Returns the release. */
export function registerPipDock(slot: HTMLElement): () => void {
  slots.push(slot);
  return () => { const at = slots.lastIndexOf(slot); if (at >= 0) slots.splice(at, 1); };
}

/** The slot the video should sit on now (newest first), or null. */
export function pipDockSlot(): HTMLElement | null {
  for (let at = slots.length - 1; at >= 0; at--) {
    const slot = slots[at];
    if (slot.isConnected && !slot.ownerDocument.hidden && slot.getClientRects().length) return slot;
  }
  return null;
// Core 2.1.0: which Player slot the picture-in-picture video docks onto while the Control Center is open. pipPlayer.ts
// (build/2.1-media's) takes the first element with data-core-pip-dock, in Core's page or the Control Center's own
// window over a game. The Player card and its extended view both have a slot; only the newest one mounted carries the
// attribute, so the video grows into the extended view while it's open and goes back to the card after.
import { useEffect, useId } from "react";
import { create } from "zustand";

const useSlots = create<{ order: string[] }>(() => ({ order: [] }));

/** True while this slot is the one the video should sit on. */
export function usePipDockSlot(on: boolean): boolean {
  const id = useId();
  useEffect(() => {
    if (!on) return;
    useSlots.setState((state) => ({ order: [...state.order.filter((entry) => entry !== id), id] }));
    return () => useSlots.setState((state) => ({ order: state.order.filter((entry) => entry !== id) }));
  }, [id, on]);
  return useSlots((state) => on && state.order[state.order.length - 1] === id);
}
