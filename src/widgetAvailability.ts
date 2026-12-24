import { useDiscordSession } from "./discord";
import { useStore } from "./store";
import type { WidgetId } from "./types";
import { useCoreRetiredWidget } from "./eternal/controlCenter/retired"; // Core 2.1.0
import { useCoreFriendsWidget } from "./eternal/friends/open"; // Core 3.3.0

// Only visibility depends on the current session and library. Keep the saved
// choices and layout intact across sign-out, removal and later reinstallation.
export function useWidgetAvailability() {
  const discord = useDiscordSession();
  const steam = useStore(s => !!s.accounts?.steam?.connected);
  const apps = useStore(s => s.games.some(game => game.kind === "app" && !game.hidden));
  const retired = useCoreRetiredWidget(); // Core 2.1.0: Performance lives in Now Playing
  const friends = useCoreFriendsWidget(); // Core 3.3.0: the Friends card shows for Steam or Xbox alone too
  return (id: WidgetId) => retired(id) ? false : id === "discord" ? discord || friends : id === "steamFriends" ? steam : id === "apps" ? apps : true;
}
