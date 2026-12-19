// Orbit, Core's name for Aster's navigation menu (Vonn, 19 Dec 2026). Aster's menu stays exactly as it is;
// Core only renames it (brand.ts), lets it wrap round, gives the Jarvis tab (Aster's For you) Jarvis's mark
// in place of the clock, and lets the tab names be turned off (Settings › General › Show tab names).
import { BUILTIN_TABS } from "../../aster";
import { useStore } from "../../store";
import { eternalSettings } from "../settings";
import { JarvisCore } from "../jarvis/marks";
import { coreMarksOn } from "./marks";

/** Right past the last tab comes back to the first; Left from the first goes to the last. */
export function orbitStep(index: number, step: number, length: number): number {
  return length ? (index + step + length) % length : index + step;
}

/** The icon kind HomeMediaIcon draws as the Jarvis core. */
export const JARVIS_ICON = "jarvis";

/** The Jarvis tab's icon: Jarvis's Mark V ringless mark, alive (1.3.0; jarvis/marks.tsx). Its bezel and bars are
 *  paths, so Orbit can measure it. */
export function JarvisCoreIcon() {
  return <JarvisCore className="aster-icon core-jarvis-icon" />;
}

function applyOrbit() {
  // The tab's default icon: the Jarvis core with Core's marks, Aster's clock in Aster mode.
  const jarvis = BUILTIN_TABS.find((tab) => tab.id === "tonight");
  if (jarvis) jarvis.icon = coreMarksOn() ? JARVIS_ICON : "clock";
  document.documentElement.classList.toggle("core-tab-names-off", !eternalSettings().showTabNames);
}

export function watchOrbit() {
  applyOrbit();
  useStore.subscribe(applyOrbit);
}
