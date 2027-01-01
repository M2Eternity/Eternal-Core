// Core's icon at run time: Aster recolours its «a» to the accent and sets it as the window's and taskbar's
// icon (src/runtimeIcon.ts). Core shows its own app icon (the orb, as in core.ico), in Aster mode too since 4.1.0.
import coreIcon from "../brand/core-orb-hero-256.png";
import { useStore } from "../../store";
import { updateRuntimeIcon } from "../../runtimeIcon";
import { coreLogoOn, coreMarksOn } from "./marks";

/** The icon's address while Core's marks are on; undefined hands back to Aster's own. */
export function coreRuntimeIcon(): Promise<string> | undefined {
  return coreLogoOn() ? Promise.resolve(coreIcon) : undefined;
}

/** Switching Aster mode swaps the icon at once (Aster only refreshes it when the accent changes). */
export function watchRuntimeIcon() {
  let last = coreMarksOn();
  useStore.subscribe(() => {
    const now = coreMarksOn();
    if (now === last) return;
    last = now;
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
    if (accent) updateRuntimeIcon(accent);
  });
}
