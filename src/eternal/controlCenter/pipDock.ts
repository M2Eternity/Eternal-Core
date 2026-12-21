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
