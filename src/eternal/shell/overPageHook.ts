// Core 2.2.0: reads whether Forge or Core Control is open, for the game page and CoreViews (rules in overPage.ts).
import { useControlPage } from "../control/open";
import { useForgePage } from "../forge/api";
import { useForgeHub } from "../forge/hubOpen";

/** For the game page (Details.tsx): Forge or Core Control is open over it. */
export function useCoreOverPage() {
  const game = useForgePage((state) => !!state.game);
  const hub = useForgeHub((state) => state.open); // 4.1.0: Forge's own page
  const forge = game || hub;
  const control = useControlPage((state) => state.open);
  return { forge, control };
}
