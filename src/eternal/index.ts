// Eternal's frontend layer, loaded once by a single import in src/main.tsx.
// Everything Eternal adds to the UI lives under src/eternal so upstream merges stay clean.
// See docs/eternal/LAYOUT.md for where new features go.
import "./theme.css";
import { useStore } from "../store";
import { ETERNAL_DEFAULTS } from "./settings";
import { watchSteamController } from "./steamController";

// OLED black and the starfield: classes on <html>, kept in step with Settings › Appearance.
function applyOled() {
  const prefs = useStore.getState().settings?.aster?.eternal;
  document.documentElement.classList.toggle("core-oled", prefs?.oled ?? ETERNAL_DEFAULTS.oled);
  document.documentElement.classList.toggle("core-stars", prefs?.starfield ?? ETERNAL_DEFAULTS.starfield);
}
applyOled();
useStore.subscribe(applyOled);

watchSteamController();

// Shell: Core marks (or Aster's, in Aster mode), Orbit, the window icon. See src/eternal/shell/.
import "./shell/shell.css";
import { watchShell } from "./shell";
watchShell();
