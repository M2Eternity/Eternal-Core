// The Control Center's buttons in Core 2.0.0 (Vonn's scheme, 1.4.0 tour), used by small hooks in QuickMenu.tsx:
// - A opens the focused widget (enters its own buttons; a widget without buttons opens its page), B goes back;
// - hold A on a widget's card starts moving widgets: the stick moves it, A drops it, B puts it back;
// - Menu (Start) opens the widget's full page, L1/R1 turn the Control Center's pages, the left stick moves
//   between widgets and the right stick turns only the focused widget's own pages (pager.ts);
// - Y searches, as everywhere outside a game.
// Inside a widget after A, its own controls come first (the Performance widget keeps L1/R1 for the look).
import { useRef } from "react";
import { dispatch, type Action, type Handler, type Result } from "../../input";
import { useStore } from "../../store";
import { usePressHold } from "../hold";

/** Held this long on a card, A starts moving widgets. */
export const REORDER_HOLD_MS = 650;

type Origin = Parameters<Handler>[3];

/**
 * Hold A to reorder. `take` is called first for every A in the Control Center's handler: it returns a result
 * when the press belongs to the hold (a tap is then sent on as A once the button comes up), or undefined when
 * the press should be handled as usual.
 */
export function useWidgetReorderHold(start: () => void) {
  const owns = useRef(false);
  const passing = useRef(false);
  const hold = usePressHold({
    action: "a", ms: REORDER_HOLD_MS,
    onTap: () => {
      passing.current = true;
      try { dispatch("a", false, "interface"); } finally { passing.current = false; }
    },
    onDone: start,
  });
  const take = (armed: boolean, repeat: boolean, phase: "press" | "release" | undefined, origin: Origin, key?: string): Result | undefined => {
    if (passing.current) return undefined;
    if (repeat || phase === "release") {
      if (!owns.current) return "silent";
      if (phase === "release") owns.current = false;
      return hold.handle(repeat, phase, origin, key);
    }
    if (!armed || origin === "interface") return undefined;
    owns.current = true;
    return hold.handle(repeat, phase, origin, key);
  };
  return {
    holding: hold.holding,
    take,
    /** The Control Center's padRepeat: the held A comes back to it while the hold owns it. */
    holdRepeat: (action: Action) => action === "a" && owns.current,
  };
}

/** Y on the Control Center: leaves it for Core's search (hold Y there talks to Jarvis). */
export function searchFromCenter(leave: (action?: () => void, restore?: boolean, showMain?: boolean) => void) {
  leave(() => useStore.setState({ overlay: "search" }), false, true);
}
