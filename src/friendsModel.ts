// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
// The services of the Friends widget, and what Xbox says of a friend in the shape Steam's have. Pure logic, so it runs in tests.
import type { FriendView, LibraryEntry, SteamFriend } from "./steamFriendsModel";

export type FriendService = "discord" | "steam" | "xbox";

/** The service before (-1) or after (1) the one shown, as far as the first and the last. */
export function nextService<T extends { id: FriendService }>(services: readonly T[], shown: FriendService, step: -1 | 1): T | undefined {
  const at = services.findIndex(({ id }) => id === shown);
  return at < 0 ? undefined : services[at + step];
}

/** A game's title as two services write it: the same game, whatever the marks and the spaces. */
export const gameKey = (name: string) => name.normalize("NFC").toLowerCase().replace(/[™®]/g, "").trim().replace(/\s+/g, " ");

/** Xbox gives a game only its name: it is found in the library by that, first among the Xbox games. */
export function xboxViews(friends: readonly SteamFriend[], games: readonly LibraryEntry[]): FriendView[] {
  const byName = new Map<string, LibraryEntry>();
  if (friends.some(friend => friend.game)) for (const game of games) {
    const key = gameKey(game.name), known = byName.get(key);
    if (!known || (known.source !== "xbox" && game.source === "xbox")) byName.set(key, game);
  }
  return friends.map(friend => {
    const playing = friend.status !== "offline" && !!friend.game;
    const game = playing ? byName.get(gameKey(friend.game!)) : undefined;
    return { ...friend, playing, libraryId: game && !game.hidden ? game.id : undefined, title: playing && !game?.hidden ? friend.game! : "" };
  });
}
