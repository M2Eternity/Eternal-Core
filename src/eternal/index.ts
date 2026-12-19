// Eternal's frontend layer, loaded once by a single import in src/main.tsx.
// Everything Eternal adds to the UI lives under src/eternal so upstream merges stay clean.
// See docs/eternal/LAYOUT.md for where new features go.
import "./theme.css";
import { useStore } from "../store";
import { ETERNAL_DEFAULTS } from "./settings";

// OLED black: a class on <html>, kept in step with Settings › Appearance › OLED black.
function applyOled() {
  const oled = useStore.getState().settings?.aster?.eternal?.oled ?? ETERNAL_DEFAULTS.oled;
  document.documentElement.classList.toggle("core-oled", oled);
}
applyOled();
useStore.subscribe(applyOled);
