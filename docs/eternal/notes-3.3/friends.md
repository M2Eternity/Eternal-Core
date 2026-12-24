# 3.3.0 Friends (boards T25Friends, T25FriendsChat, T25FriendsServices)

## For UPSTREAM.md: Core's lines in Aster's files
- `src/App.tsx`: the `DiscordTab` lazy import loads `eternal/friends/FriendsTab`, which gets `selected` as well as `active`.
- `src/aster.ts`: `discord:` in the tab availability also asks `coreFriendsTab` (Steam or Xbox signed in).
- `src/widgetAvailability.ts`: the `discord` card also shows for Steam or Xbox (`useCoreFriendsWidget`).
- `src/components/ControlCenterWidgets.tsx`: both `case "discord"` are wrapped (`FriendsPreview`, `FriendsExtended`); both
  `case "steamFriends"` stay for Aster mode.
- `src/components/SteamFriendsWidget.tsx`: `History`, `useCall`, `changeCall`, `FriendScene`, `useChat` are exported, `steamCall()` added.
  If Aster changes the chat's commands or these signatures, `eternal/friends/SteamPane.tsx` and `parts.tsx` follow.
- `src/steamFriendNotices.ts`: settings read through `coreSteamNotify` ("comes online" starts off in Core), and the read goes
  through `readSteamEvents` (Steam takes one question at a time; the page shares the answer).
- `src/components/NotificationSettings.tsx`: the same default. `src/components/HomeMediaIcon.tsx`: the icon `core-friends`.
- `src/views/DiscordTab.tsx`: the tab "Direct messages" reads "Messages" in Core. FriendsTab also relies on its
  `main[data-section]`, `[data-dc-modal]`, `.dc-picture-viewer`, `.dc-author-overlay`, and on SectionRibbon's nearest provider.
- `src-tauri/src/accounts.rs`: `xbox_live_auth` (the Xbox Live header and the account's id) for `eternal/xbox_friends.rs`.

## For LAYOUT.md
- `src/eternal/friends/`: the one Friends page (view id `discord`, unchanged) and widget (id `discord`, unchanged).
  `friendsRules.ts` rules and tests; `tabRule.ts` when the tab shows; `open.ts` which service, and `openFriends()`;
  `FriendsTab.tsx` + `FriendsHead.tsx` L2/R2, Discord's own tab kept inside; `SteamPane.tsx`, `XboxPane.tsx` the two pages (also
  drawn in the Control Center's larger view); `FriendsCard.tsx` the widget; `parts.tsx` faces, rows, the call bar;
  `columns.ts` the focus; `steamEvents.ts`, `xbox.ts` the reads; `noticeOpen.ts` a notice's mark and what A opens;
  `index.ts` the tab's name and "A friend starts a game" (setting `steamFriendStarts`).
- `src-tauri/src/eternal/xbox_friends.rs`: `xbox_friends_read` (people hub, then Microsoft's documented services; read only,
  45 s kept, rests when Xbox Live says so) and `xbox_game_bar_open`. The log gets counts and states, never a name, id or token.
- Kept on this PC in localStorage: `core.friends.last`, `core.friends.card`, `core.friends.steamSeen`, `core.friends.steamRecent`
  (opaque per-account keys and times, never a name or a word).
- `steamFriends` is in `RETIRED_CORE_WIDGETS`: hidden in Core's look, its id stays in saved lists.
- There is no way to write on Xbox anywhere; a test keeps it so until the owner says yes.
