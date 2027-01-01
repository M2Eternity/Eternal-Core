# Core 4.1.0, slice "media"

## Built
- **Continue watching (item 22).** Strictly by last watched. Shows untouched for two weeks with something new have a row of their own, "New episodes"; the mark stays. `streams/episodesLeftRules.ts`, `showEpisodes.ts`.
- **Orbit marks (item 20).** YouTube and Discord sized by measured ink, so every mark weighs the same. `shell/orbit.css`.
- **YouTube (items 18, 19, M41Tube).** A video opened from Core's page closes back to its card with the card brought up to date. For you, Most watched, More like, Live, playlists, and a channel's page inside Core. Start: your rows, off and order. A row YouTube doesn't hand over is left out. `youtube/`, `youtube_more.rs`, `youtube_page.rs`.
- **Picture in picture (item 23, M41Pip).** The big picture shrinks into the corner over the game (`pip_stage.rs`: a live copy of Core's window); the small player is held ready a moment ahead and takes over (`media/pipHandover.ts`). In a game he hasn't moved it in, four low-resolution looks pick the quietest corner, once per run (`pip_corner.rs`, `capture.rs looks`), never with anti-cheat. YouTube's refusal is said in words with Open the page and Just listen; after the check the video shrinks again by itself, once. X: Place, Size, Show on, Which is louder.
- **Intros, recaps, credits (M35Skip's Stremio part).** The file's chapters first, TheIntroDB second (`streams/introRules.ts`, `IntroSkip.tsx`, `intro_parts.rs`). Settings, Stremio: Off, Ask, Auto; Ask at first. Next episode wins.
- **Nuvio (M41Nuvio, motion M41Motion3).** `nuvio/` and `nuvio.rs`, `nuvio_client.rs` (the calls), `nuvio_book.rs` (the copy on the PC and what waits to go up), `nuvio_fake.rs` (test server). Settings, Accounts: Nuvio, Your library lives with, profile, sign out. One line in Health while it's away.

## What Nuvio's page allows (nuvio.tv/docs/server-api, v1.3, read 1 Jan 2027)
- Yes: sign in, renew, sign out; profiles (read); library and places: read all, read what changed, add or change named ones, take out named ones.
- **Add-ons: read only for Core.** Its one way to write them replaces the whole list, so Core never calls it. Stremio's add-ons stay in Core's sealed copy on this PC, beside the ones Nuvio has; the handhelds keep their own.
- A profile with a PIN can't be opened from Core: the page lists no call to check one.
- `nuvio.test.mjs` fails if a call that replaces a list or wipes a profile is named anywhere in the code.

## TheIntroDB (theintrodb.org/docs and its API terms, same day)
- Free for an app on the person's own device, no account, 5,000 questions a day. Answers are kept in memory only. Named in the setting's line.
- Its answer doesn't say how long the copy was that the times were taken on. Core sends the file's length, drops a part that doesn't fit, and Auto skips its times only when the file is within a tenth (or two minutes) of the title's known length; otherwise it asks.

## Smaller than drawn
- Row switches on YouTube's rows sheet are On and Off in words. "Most watched" on a channel shows only when YouTube's page offers it.
- "Your sources stay the same" reads "Your sources stay, on this PC" (see add-ons above).
- Over a game the refusal shows its words; its two buttons come up in the big view (Home and Start) or in the Player's X, so the controller stays with the game.
- Which is louder in X steps film, both, game; the fine line is on the Player's page.
- Intros aren't skipped inside picture in picture, only in the full player.

## Needs his PC or his accounts
- Nuvio's real sign-in, profiles and the first bringing over (only the test server was tried). Nuvio's answer shapes come from its page alone.
- The shrink without a gap and the look at the corners (Windows capture, live copy), on his TV at 4K with HDR.
- YouTube's real refusal and its check; For you and playlists with his account; TheIntroDB's live answers (the shell here can't reach it).

## Aster's files touched
- `views/StreamingTab.tsx`: New episodes row; a watched episode's id and length for Nuvio; the title's length for intros.
- `views/CinemaPlayer.tsx`, `views/MpvPlayback.tsx`: one line each for the skip notice, and its length.
- `asterApi.ts`: hands library, places and add-ons to Nuvio when it's chosen. `components/StremioLink.tsx`: always Stremio's own.
- `components/SectionNavigation.tsx`: `data-kind` for the marks. `components/YouTubeSite.tsx`: where a video came from.
- `stremio_account.rs`: three functions opened to Core, one added (add-ons with their addresses, for the sealed copy).

## For Aster
- mpv's chapter list read in one call comes back empty with this plugin; `media/mpvRead.ts` reads it one value at a time.
