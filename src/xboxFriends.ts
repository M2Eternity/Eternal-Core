// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import type { RefObject } from "react";
import { isTauri } from "./api";
import { xboxViews } from "./friendsModel";
import { useFriendsFeed, withFaces } from "./steamFriends";
import { createFriendsFeed, ownerMark, readSavedFriends, savedFriendsText, type SteamFriend } from "./steamFriendsModel";
import { useStore } from "./store";

async function xboxFriends(): Promise<SteamFriend[]> {
  if (!isTauri) return import.meta.env.DEV ? (await import("./mockFriends")).mockXboxFriends() : [];
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<SteamFriend[]>("xbox_friends");
}

type Accounts = ReturnType<typeof useStore.getState>["accounts"];
// As for Steam: `undefined` while the accounts are not known yet, `null` when nobody is signed in. The name is only marked.
const accountKey = (accounts: Accounts) => {
  if (!accounts) return undefined;
  const name = accounts.xboxGamertag?.trim();
  return name ? "xbox:" + ownerMark(name) : null;
};
const account = () => accountKey(useStore.getState().accounts);

const SAVED = "aster.xboxFriendsCache";
function restore(owner: unknown) {
  try { return withFaces(readSavedFriends(localStorage.getItem(SAVED), owner, { now: Date.now() })); } catch { return; }
}
function remember(owner: unknown, friends: SteamFriend[] | undefined) {
  try {
    if (friends && typeof owner === "string") localStorage.setItem(SAVED, savedFriendsText(owner, friends, { at: Date.now() }));
    else localStorage.removeItem(SAVED);
  } catch { /* full or unavailable: memory only */ }
}

export const xboxFriendsFeed = createFriendsFeed({
  read: xboxFriends, account, restore, remember, now: Date.now,
  connected: () => typeof account() === "string",
  keepAfter: error => !/expired|not signed in/i.test(String(error)), afterEnd: 15 * 60_000,
});

useStore.subscribe((next, previous) => {
  const key = accountKey(next.accounts);
  if (key === accountKey(previous.accounts)) {
    // The same account signed in again.
    if (next.accounts !== previous.accounts && xboxFriendsFeed.get().ended) void xboxFriendsFeed.refresh(true);
    return;
  }
  if (key !== undefined && !restore(key)) remember(null, undefined);
  xboxFriendsFeed.reset();
  void xboxFriendsFeed.refresh(true);
});

function retry() {
  void xboxFriendsFeed.refresh(true);
}

export function useXboxFriends(host: RefObject<HTMLElement | null>) {
  return useFriendsFeed(host, xboxFriendsFeed, useStore(s => accountKey(s.accounts)), xboxViews, retry);
}
