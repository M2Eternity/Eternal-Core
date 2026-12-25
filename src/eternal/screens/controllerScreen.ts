// Core 3.3.0 (tour32/causes/F-screencontrols.md, board Tour32Second): Home twice moves the controller to the other screen
// while the monitor is on. Rust keeps which screen each controller is on (src-tauri/src/eternal/control/screens.rs) and
// rests the game's virtual pad for a controller on the monitor. The marker says where it landed: on the monitor through the
// dock, on the TV as a short notice.
import { isTauri } from "../../api";
import { t } from "../../i18n";
import { notify } from "../../notifications";
import { core } from "../coreApi";
import { coreLog } from "../downloads/log";

type Moved = { player: number; screen: "tv" | "monitor"; stays: boolean; all?: boolean };

/** Pure: the marker's words. */
export function markerText(moved: Pick<Moved, "player" | "screen" | "stays" | "all">): string {
  if (moved.all) return "Every controller is on the TV";
  if (moved.stays) return "This controller stays on the TV";
  return `Controller ${moved.player} is here`;
}

function mark(moved: Moved) {
  const text = t(markerText(moved));
  if (moved.screen === "monitor" && !moved.stays) {
    // The dock shows it with a glow along the top for 2 s (Dock.tsx); a dock that isn't up shows nothing, so say it on the TV too.
    void import("@tauri-apps/api/event").then(({ emitTo }) => emitTo("core-dock", "core-dock-marker", { text })).catch(() => {});
    notify(t("Controller {n} is on the monitor", { n: moved.player }), "info", "system", false, { duration: 2000, overGame: true });
    return;
  }
  notify(text, "info", "system", false, { duration: 2000, overGame: true });
}

/** Home twice, with the monitor on. */
export async function moveController() {
  if (!isTauri) return;
  const moved = await core<Moved | null>("core_controller_move").catch(() => null);
  if (!moved) return;
  coreLog("info", `[core:screens] P${moved.player} ${moved.stays ? "stays on the TV" : `moved to the ${moved.screen}`}`);
  mark(moved);
}

let watching = false;
/** The monitor went away: every controller is back on the TV (Rust says so once). */
export function watchControllerScreens() {
  if (!isTauri || watching) return;
  watching = true;
  void import("@tauri-apps/api/event").then(({ listen }) => listen<Moved>("core-controller-screen", ({ payload }) => {
    if (payload?.all) mark({ ...payload, screen: "tv", stays: false });
  })).catch(() => {});
}
