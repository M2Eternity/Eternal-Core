# Core 4.1.0: Core Control (slice "control")

Boards M41Menu, M41Sees, M41New, M41Test, M41Copy, M41Motion. All of it is in `src/eternal/control/menu/` unless a path is given.

## Built
- **One menu** (`ControlMenu.tsx`, `menuRows.ts`): the controllers as cards, the focused one's rows under them. Settings, Controllers and
  a controller's button in the Control Center open it. The old sheet in `devices/controllers.tsx` is gone; `OLD_ROWS` lists each old row and
  where it is now, and `menuRows.test.mjs` checks every one. Core's menus' own map is now a row (`MenusPage.tsx`), with an off switch.
- **What the game sees** (`SeesPage.tsx`): from `control_shown_as`. Automatic and Xbox controller only. Also in the game's options,
  Game settings (Controller) and X on Core Control's page.
- **New controller** (`NewPad.tsx`, `watchKnown.ts`, `known.ts`): three steps, once per controller, never while a game runs, B skips.
  The first list is filled silently on the first start of 4.1.0 from what Core already knows and what is connected.
- **What emulators hear** (`HearPage.tsx`, `hearModel.ts`, `src-tauri/src/eternal/control/hears.rs`, `hears_read.rs`): one check per console.
- **Motion** (`MotionPage.tsx`, `motionNames.ts`): Casual, Standard, Expert, Your own. X opens the full settings.
- **Copy a layout** (`CopyPage.tsx`, `copyModel.ts`, `copyUndo.ts`): asks only about buttons with no twin. The first layout stays; Undo until 6 the next morning.
- **Live controller on the monitor** (`achievements/dockFeeder.ts`, `controllerMap.ts`, `screens/dock/pages/Controller.tsx`): at most 20 times a
  second and only when a button changed. Two switches: keep it still, and names off.
- Wii Remote held sideways (`devices/wiimoteGrip.ts`): the D-pad turns with it in Core's menus.
- The DualSense drawing's D-pad lit one arm for all four (`pads/outlines.ts`): each arm is now its own.

## Smaller than drawn
- The emulator check doesn't open an emulator with a test program: it checks the setup and says so. It reads the emulator's own file for
  PCSX2, DuckStation and Dolphin (GameCube). Elsewhere it shows the names Core writes or the stand-in's.
- Motion isn't tried at the end of the new controller steps: a short rumble instead.
- "Feel and light" is "Feel" on the Steam Controller: Core can't set its light.
- "Standard" motion is "On all the time" on a Pro 3, which can't feel a thumb.
- DualSense and Switch aren't offered as what a game sees: Core can only make an Xbox controller.
- Controllers are known by model: a second one of the same model doesn't ask.
- The rows for the whole PC (profiles in menus, pictures, show to every program, Steam, shortcuts) stay in Settings, Controllers.

## Only his PC can prove
- None of his controllers asks on the first start; a new one asks once, and not during a game.
- A and B on the Nintendo style pads in step 1.
- The emulator check against his real files, and what the stand-in sends in a real game.
- The sideways remote, the short rumble, his pictures on the new pages.
- The monitor's live page beside a running game (cost).

## Aster files touched
None.

## For Aster
Nothing new.
