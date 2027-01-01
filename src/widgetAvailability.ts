// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { useDiscordSession } from "./discord";
import { useLosslessScaling } from "./losslessScaling";
import { useOpenSenseInstalled } from "./opensense";
import { useStore } from "./store";
import type { WidgetId } from "./types";
import { useCoreRetiredWidget } from "./eternal/controlCenter/retired"; // Core 2.1.0
import { useCoreFriendsWidget } from "./eternal/friends/open"; // Core 3.3.0
import { useCoreScreensWidget } from "./eternal/screens/ScreensWidget"; // Core 3.3.0 (R3)

// Only visibility depends on the current session and library. Keep the saved
// choices and layout intact across sign-out, removal and later reinstallation.
export function useWidgetAvailability() {
  const discord = useDiscordSession();
  const steam = useStore(s => !!s.accounts?.steam?.connected);
  const xbox = useStore(s => !!s.accounts?.xboxGamertag?.trim());
  const apps = useStore(s => s.games.some(game => game.kind === "app" && !game.hidden));
  const retired = useCoreRetiredWidget(); // Core 2.1.0: Performance lives in Now Playing
  const friends = useCoreFriendsWidget(); // Core 3.3.0: the Friends card shows for Steam or Xbox alone too
  const screens = useCoreScreensWidget(); // Core 3.3.0 (R3): Screens only with a TV set up or a second screen on
  const lossless = useLosslessScaling(true).installed; // Aster 1.3.0 (in Core, one Lossless Scaling tile: retired.ts)
  const opensense = useOpenSenseInstalled();
  return (id: WidgetId) => retired(id) ? false : id === "friends" ? discord || friends || steam || xbox : id === "apps" ? apps
    : id === "screens" ? screens : id === "lossless" ? lossless : id === "opensense" ? opensense : true;
}
