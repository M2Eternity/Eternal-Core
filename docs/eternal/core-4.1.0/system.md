# Slice "system": speed, music, club, shops, credits

## Built
- **27, Core stops answering.** The cause, from the code: the monitor asks for the Steam friends every 30 s, the list is good for 60 s, so every 90 s `steam_account_web.rs` made two hidden Steam pages and destroyed each. Now `eternal/steam_reader.rs` keeps one page (blank between reads, closed 5 minutes after the last, at sign-out and with Core). `eternal/hidden_view.rs` makes a hidden page one at a time, and only once he has let go for 1.2 s. `steam_web_read.rs` keeps its page 5 minutes (90 s before).
- **27, by name.** `hang_watch.rs` sends its own beat five times a second: a hold of 250 ms or more leaves one line with what was being done and the page being made, at most one in 5 s.
- **28, the monitor.** `screens/dock/feedParts.ts`: each piece of the feed is made again only when what it reads changed, and only changed parts travel. The cost was `eternalSettings()` copying every setting for each game, several times a second's look, and a date line written for every game ever played. Measured in node with 2,400 games: about 145 ms before, 0.05 ms now; 16,689 letters in 30 s before, 1,419 now. The 10 s resend is gone. While he moves, the monitor waits, 3 s at most.
- **31, AMD.** The looking stops 30 s after AMD Software's window closes, or after ten minutes; "Restart to finish" stays on the row.
- **32, your own files. REPRODUCED** in the built app: in the chunk, the library hands its link over first, then the player's own lines set it back to empty (`()=>void 0`, `async()=>[]`); read back in a browser after start, the link was empty. So every file and every album said there was nothing to play. The link lives in `music/libraryLink.ts`, which imports nothing, and is asked for at the press. The test bundles the real modules in both orders; it fails on 4.0.1's code.
- **33, games on TV.** "On now" from the start (looked at every half minute), and the notice leaves when the score service says final, or 15 minutes past the guide's end.
- **17, the club.** `club/clubTime.ts`: the month a pick says it's for, else its start on the club's calendar. Tested in four time zones, each month's first and last hour, New Year.
- **21, shops.** Both price services at once; up to six official shops even without a price; a failed check says so with Try again and is asked again a minute later; one log line per check.
- **39, two songs ready.** The backup player downloads the next two. YouTube Music's own player is asked through its own preload for the next two.
- **40, Stremio's trailer.** After one failure the picture stays until he leaves Stremio.
- **Aster's license.** Credits page, Core's logo and name in Aster mode, README, a round Core mark in the in-game icon. Hibernate has a snowflake (Sleep's moon beside the power button read as Sleep).

## Only his PC can prove
- That the holds are gone: look for `[core:watch] main thread held` and `Steam's hidden page took`. The first page after a start still takes what it takes, in a still moment.
- Whether YouTube Music's player has `preloadVideoByPlayerVars` (the log says "ready ahead", or that it makes only its own next song ready), and whether it shortens a skip.
- AMD Software's window being seen as closed (RadeonSoftware.exe). If not, the ten minutes end it.
- The shop list against live prices.

## Smaller than asked
- Making a page can't leave the main thread (Windows makes it there), so it's rare and in a still moment instead. After 60 s without one it's made anyway.
- "A build fails if anything holds Core over a quarter of a second": a source test guards hidden pages (`hiddenPages41.test.mjs`); nothing measures it in the Windows run.
- Aster's «a» is still drawn in the emulation setup's pictures (EmulationIntroArt). `docs/readme` and `docs/screens` (pictures that present Aster, all rights reserved) are still in the repository, unused: removing them is the lead's call.

## Aster files touched
steam_account_web.rs (hidden reads use the kept page) · steam_chat_web.rs, youtube_proof.rs, store_web_catalog.rs (page named) · guide.rs (pad seen) · lib.rs (kept pages close with Core) · crash_watch.rs (one function shared) · notifications.ts (a kept notice's line can change) · CinemaExtras.tsx, StreamingTab.tsx (trailer failure) · AsterCredits.tsx, AsterEye, AsterLoader, AsterIntro, AsterListening, AsterSearching, LettersScene, AsterVisionIcon, TopBar (Core's logo) · QuickMenu.tsx, SettingsShortcutIcon.tsx (Hibernate's icon) · README.md.

## For Aster
- `steam_account_web.rs` makes and destroys a WebView2 window for every Steam read; a friends list makes two in a row. Keeping one hidden window and navigating it avoids seconds of a blocked main thread.

## Aster's page pictures
`docs/readme` and `docs/screens` held the pictures that present Aster on its own GitHub page. Aster's terms keep them for Aster,
and nothing in Core uses them, so they're out of the repo. A later merge that changes them stops there: keep them deleted.
