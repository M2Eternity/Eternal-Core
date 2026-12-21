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
}
