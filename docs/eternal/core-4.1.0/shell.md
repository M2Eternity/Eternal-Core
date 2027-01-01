# Core 4.1.0, slice "shell"

## Built
- Activities (A): `src/eternal/shell/CoreActivities.tsx`, `core-activities.css`, `src/eternal/activities/pressRules.ts`. Drawn outside the bar (portal into
  `.app`), 8 px under the clock at 720p, shadow down only, no dim, no plate, no copy of the clock. R3 and L3 act on the press
  (`controls/shellButtons.ts`). Two causes of the strip: the press cue moved the whole status group (a transform makes it the
  box its fixed children hang from), and the page dim started behind the clock. The menu "came back" because a close let go between tap
  (420 ms) and hold (600 ms) was thrown away. Log: `[core:activities] open (R3), menu at …; N px under the clock`.
- Other things hanging from the bar (notices, volume, mouse pill): their shadows fall down only.
- Bar letters (`shell/barTone*.ts`, `bar-tone.css`): white, near-black on a bright corner; never red, a red dot for unread.
- Words (`src/eternal/covers/`): nothing on a cover but the cover and the console strip; one line with the name and at most two facts.
- Sort (`src/eternal/sorting/`): the line, the L2/R2 jump and its rail, Sort and filter on Start, kept per page.
- Search: last five searches on every tab. Trailer: the name stands until the logo is there. Friends: initial on a color.
- Game settings (`src/eternal/game/gameSections.ts`, `gameSettings.tsx`, `game-settings.css`): seven sections in Aster's Properties page.
  54 rows before (Core 24, Aster 30), 39 settings after: 15 were on both pages and show once. `gameSections.test.mjs` counts them. Rows
  other slices add to `useGameSettingsRows` (GameSettingsPage.tsx) show by themselves, at the end of Play until gameSections.ts places them.
  Aster mode keeps both old pages.

## The Activities check
`npx vite build`, then `node scripts/eternal/activities_check.mjs --dist dist --out <folder>`. windows-latest, Node 22, no new package: it
finds Edge itself (or `--browser <exe>`, or CHROME_PATH). 46 to 54 s here; exit 1 and the bad frames in `--out` when it fails. On the code before this slice (9fbfcfd6) it fails.

## Aster's files touched
- `components/Cover.tsx`: Core draws only its thin download line on a cover.
- `views/Library.tsx`: the line, the sheet, the rail, Core's filters, Up to the line.
- `views/libraryView.ts`: one optional field for Core's filters.
- `views/Home.tsx`: the words under the big name.
- `components/GameQuickMenu.tsx`: sections, rows and title come from Core when Core is on.
- `components/GameChoiceField.tsx`: passes an optional second line to the dropdown it already uses.

## Smaller than drawn
- Game Pass has no leaving date in the data: "Leaving Game Pass soon", not "until Jan 31".
- Plays with a controller: only Steam answers, so other stores' games stay in.
- Time to beat fills as HowLongToBeat answers, 240 lookups a visit.
- Sound output per game, "Before it starts", the pad layout and what the game sees aren't rows here; they belong to other slices.
- Saves opens Core's Saves page; the two places and the count of older saves aren't on the row. A game with no backups says so.
- A section a game has no rows for is left out.
- Store covers keep their prices and Owned; Home's running and suspended line at a cover's foot stays.

## Needs his PC
- R3 and L3 on a real pad, and the bar's letters over a playing trailer (brightness can't be read from some videos: they stay white).
- Steam's controller answers (`eternal/vr.rs`, cache v3).

## For Aster
- `GameChoiceField` drops the `detail` line `PreferenceDropdown` can draw.
