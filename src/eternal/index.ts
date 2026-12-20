// Eternal's frontend layer, loaded once by a single import in src/main.tsx.
// Everything Eternal adds to the UI lives under src/eternal so upstream merges stay clean.
// See docs/eternal/LAYOUT.md for where new features go.
import "./theme.css";
import "./ui/glass.css";
import { useStore } from "../store";
import { ETERNAL_DEFAULTS } from "./settings";
import { watchSteamController } from "./steamController";
import { watchPadPreferences } from "./devices/preferences";
import { watchRemap } from "./devices/remap";
import { watchWiimote } from "./devices/wiimote";
import { watchSteamTools } from "./devices/steam";
import { mountDevicesOverlay } from "./devices/Overlay";
import { watchLossless } from "./lossless/lossless";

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

// Core 1.2.0, devices: controller preferences, the Wii Remote, Steam's switches, Lossless Scaling.
watchPadPreferences();
watchRemap(); // 1.3.0: button remapping for moving around Core
watchWiimote();
watchSteamTools();
watchLossless();
mountDevicesOverlay();

// Core 1.4.0, system: Health, the expanded Backup (with update night and the rollback guard's "started"), and the
// Home Assistant bridge. Each runs only as far as it's set up. See src/eternal/system/.
import { watchHealth } from "./system/health";
import { watchBackups } from "./system/backup";
import { watchHomeAssistant } from "./system/homeAssistant";
watchBackups();
watchHealth();
watchHomeAssistant();
