// Core Control in the main window (2.0.0): the route "control" opens its page, and "Show my controllers to every
// program" reaches Rust as soon as Core's settings have loaded and whenever it changes. 2.1.0: your profiles move you
// around Core's menus too, in every window (uiRemap.ts).
import { isTauri } from "../../api";
import { useStore } from "../../store";
import { controlShowAll } from "./api";
import { watchControlRoute } from "./open";
import { watchMenuProfiles } from "./uiRemap";
import { watchJarvisOverGame } from "./gyro/jarvisHud"; // Core 3.0.0: Jarvis over a game (board M3Jarvis)

export function watchCoreControl() {
  watchControlRoute();
  if (!isTauri) return;
  watchMenuProfiles();
  watchJarvisOverGame();
  let sent: boolean | null = null;
  const sync = () => {
    const settings = useStore.getState().settings;
    if (!settings) return; // never before settings load
    const on = settings.aster?.eternal?.controlShowAll ?? false;
    if (on === sent) return;
    sent = on;
    void controlShowAll(on).catch(() => { sent = null; });
  };
  sync();
  useStore.subscribe(sync);
}
