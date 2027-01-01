# Core 4.1.0, slice "backlog": the backlog, the journal, the picks, asking on Play, PC versions

Drawings 115, 114, 116, 47, 108 and their motion (48, M41Motion2, M41Motion3). Logs: `[core:backlog]`, no titles or words of his in them.

## Built
- **One store.** `src/eternal/backlog/store.ts` and `eternal/backlog.rs`: `backlog/backlog.json` in Core's own folder, a `.before` copy beside it, never written over when it can't be read, inside Core's restore points. Rules are pure and tested: `rules.ts`, `journalRules.ts`, `picksRules.ts`, `askRules.ts`, `forge/hub/pcRules.ts`.
- **Backlog** (Jarvis): three games (modern, retro as the club's pick, online with no finish line), three shows, Up next, the year's goal (12, 18, 24, 30, none; games, seasons, films) with its pace line. X moves a title, also from a game's Options and a show's. Finishing asks for stars and one line.
- What Core knows by itself: a season or film is finished when it saw the end play. A game is only asked about, once, and the card says why. Mark as complete on a game's page and finished here are one thing.
- **Journal** (a game's Options): days and hours from the dated log, screenshots, the day's story achievements, one note a day. Asked once after a backlog game closes, never over a game, gone by itself. The last note greets under the title. Finishing shows it once from start to end. Jarvis isn't given the notes.
- **Picks** (Jarvis, Watch): two begun and one new, each with its reason; three new with one surprise when nothing is half done; only titles with a good source; short ones late at night. Not for me is remembered.
- **Asking on Play**: words to pills (kind, length, players, mood, never played, where). Voice or typing, no model, no network, nothing kept. When nothing fits, the pill that costs most is named and can be dropped.
- **PC versions** (Forge's own page: Control Center, search, "open Forge"): Yours, You could add, which file each needs and whether the library or RomM has it. Add it hands over to RecompLauncher; Core downloads no game file.
- Typed search forgiving typos was already there (`search/typoRules.ts`); nothing added.

## Aster's files touched
- `views/Details.tsx`: the last note under the title (import and one line).
- `views/StreamingTab.tsx`: a request to open a title can say play, or from the start.
- `src-tauri/src/library/recomp.rs`: `data_folder` can be read by `eternal/pc_versions.rs`.

## Smaller than drawn
- "Good with Rhea and Kai", "With Rhea and Kai on Thursday": Core doesn't know who plays what with him. It says "For two players".
- "Chapter 6 of 9": no game tells Core its chapter. Hours against the usual length, and story achievements, stand in.
- Names aren't printed on the covers in Ask (his later rule); the name is in the panel.
- No progress bar while a PC version is set up: RecompLauncher doesn't report it. The tile says "RecompLauncher has it" and moves up once the library sees it.
- A file's region is read from its name. When the name doesn't say, the card says so. Only the drawing's seven titles have a known region.
- Render96 and Perfect Dark show only if RecompLauncher's own list has them.
- The cards have no Close button (Core draws none); B closes.
- A finished film or season asks for its stars when he is next on Backlog, not over the credits.

## Only his PC can prove
- RecompLauncher's list, its links and its own question; a finished port joining the Library once, not twice.
- His add-ons' rows and whether "has a good source" agrees with what then plays.
- Notes and asks by voice; when the card after a game shows; the days against his real dated log.
- A restore point bringing the backlog back.
- Genres and players: they fill in as Core reads each game's page, so Ask gets better over the first days.

## For Aster
- Nothing found in Aster's own code. Seen in Core: the ring on Today's first pick is cut at its top left.
