# Slice "devices": the remote, the DualSense without a cable, AMD's driver, Windows parts

## Built
- **113, the remote.** `eternal/remote.rs`: a listener on port 41610 of this PC's home network address, only once he pairs. GET only, 2 KB, 25 presses a second, four connections; a 128-bit part in the path, kept in Credential Manager (`remote-path`), never logged; a fixed list of 24 button names (7 with a long press of their own). The first OK gives the hub's address and only that one is heard after; the phone that opened the list can't pair itself. `Runs` makes a press, repeats and an end out of about four arrivals a second. Page: `src/eternal/remote/` (Core Control, X; Settings › Controllers). What a button does is his choice there. Over a game: volume, what's playing, the small button. Home twice moves it to the monitor's pages (`core-dock-pad`). OK and Back on screen while it's in hand.
- **The small button.** Once: his "movie" scene if he has one, else his first scene, else play and pause. Twice: suspend the game, then TV off; a game that can't be suspended keeps the TV on. Only `scene.*` and `light.*` he labelled for Core can be chosen; `home_assistant.rs` refuses the rest again.
- **118, the DualSense.** `resources/SDL3-core.patch` (Aster's change moved to 3.4.16, and a word in SDL_GetRevision). `scripts/eternal/build_sdl.py` takes libsdl-org's source release (pinned size and SHA-256), patches it, builds it with MSBuild the way libsdl-org builds its own x64 DLL, and checks exports, version and the word by loading it. Once in build-check.yml, which release.yml calls; kept by patch, script and pins. `SDL3.sha256` beside the DLL is what setup_pad.rs compares with. `eternal/pad_talk.rs`: guide.rs hands it SDL's own revision; without the word nothing of it shows.
  The microphone is a candidate in mic_order.rs (Windows has no such device), opened by Jarvis, the page's level and party chat; Core's mute empties its sound. The speaker takes Jarvis's answers and the notices' sounds in place of the TV. Two switches, both off, and Try both.
- **110, AMD's driver, the smaller form.** The row says "26.12.2 is ready. You have 26.11.1, from November" and Update opens AMD's app, which Core follows as before.
- **120, Windows parts.** `eternal/win_parts.rs` reads the import tables of his games' programs (only files, at most 40 a game) and says which of Aster's packages each needs; a library in the game's folder or in Windows isn't missing. `src/eternal/parts/`: the page, the question before a game, Windows' prompt announced, three real ticks. One press installs one row. Play anyway is kept for each part and game. A file that isn't the pinned one is never written to disk.
- **Repaired:** the Microphones page had its pill off the edge and its words in the middle (a CSS rule won over each part's own place). Its row of button hints is gone.

## AMD: what was read, 1 Jan 2027
- amd.com/en/legal/eula/amd-software-eula.html: the licence is given to "You" to install; distributing, sublicensing or passing the software on is barred; installing it is accepting it, and the added terms on collected data. It says nothing that lets another program fetch and install it for him.
- amd.com RS-INSTALL page: the licence is shown at the start and he picks "Accept and Express Install"; for unattended installs it points to a PDF (that copy is closed to automatic readers, so it wasn't opened).
- drivers.amd.com/relnotes/command-line-installation.pdf: `-INSTALL`, no output, no questions. Its only date is 2019; it lists Windows 7, 10 and Server, not 11, and doesn't say how the licence is accepted then.
- So: a silent install exists on paper, but not for his Windows, and nothing clearly allows Core to do it. Nothing was downloaded or accepted.

## Smaller than drawn
- 110: no steps, no going back, no "What's new" list: AMD's page gives Core a version number, not the release notes.
- 120: "Signed by" reads "Against the maker's own file, before it runs": the check is Aster's pinned SHA-256, and OpenAL's zip isn't signed. .NET has no "Update ready" (Aster's list only asks whether a version is there). What a game loads by itself while running can't be seen.
- 113: "It works on" is under X and in a line at the foot, not a row of its own. Back and the small button are in the list too.
- 118: with Windows' own speech service (Core's ears not downloaded) Jarvis can't use the DualSense; the next mic listens. While a game or Steam has the pad the speaker rests too.

## Only his PC can prove
- **SDL:** that windows-latest builds it. If not, the step warns, the stock DLL ships and the rows stay hidden. In the log: `[core:pad-talk] SDL is Core's build`.
- **DualSense:** lag and dropouts with the TV and a second controller on, battery with the mic open, whether its buttons stay quiet while he talks, how it sounds.
- **Remote:** everything on the real hub: delay, the gap between repeats (340 and 450 ms are from others' notes), long presses, whether it sends GET with no body, Windows' firewall question.
- **Parts:** the controller on Windows' own prompt; how long the first look at a big library takes.

## Aster files touched
guide.rs (SDL's revision) · setup_pad.rs (the DLL's hash from a file) · pad_audio.rs (who may use the mic; the mute) · discord_pad.rs (calls never touch the speaker) · game_tools.rs (one part at a time, the list, a refused file) · input.ts (told of controller presses) · Glyph.tsx (OK and Back) · notifications.ts (a notice's sound may go to the pad) · store.ts (the question before a game) · SDL3-LICENSE.txt (says the build is altered).

## For Aster
- `Sign::DirectX` wants every library of the June 2010 package in both folders, so a PC where one is gone is told it lacks DirectX though its games find theirs.
- SDL 3.4.16 still reads the microphone's reports as input; the patch for it is SDL3-core.patch.
