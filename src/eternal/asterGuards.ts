// Aster features Core keeps in the tree but switched off: one named switch each, with why (docs/eternal/UPSTREAM.md).

/** Aster 1.2 turns the Music widget's source (and its library's) with L2/R2. In Core those are the volume, on every
 *  Player card, so the sources change with their buttons only. */
export const WIDGET_SOURCE_BY_TRIGGERS: boolean = false;

/** What Aster 1.2 opens by itself after a start (App.tsx). In Core, Setup decides what is asked and when, so none of these
 *  comes up alone:
 *  - padShortcutsNote: Aster's own controller shortcuts. Core has its map and its list (Home + L3).
 *  - steamQrOffer: the QR sign-in of Aster's direct Steam downloads, which are off until he turns their switch on.
 *  - xboxSignInOffer: the new Xbox sign-in that lists every game bought. Core offers it as a quiet row
 *    in Settings › Accounts instead (accounts/xboxAgain.ts).
 *  - setupPadPermission: Windows' permission for the controller in administrator installers; it would come back every start.
 *  Not here: where the xemu saves are (XboxSavesNotice) and a save to choose (SaveConflictSheet) only answer what he did. */
export const ASTER_STARTUP: Readonly<Record<"padShortcutsNote" | "steamQrOffer" | "xboxSignInOffer" | "setupPadPermission", boolean>> = {
  padShortcutsNote: false, steamQrOffer: false, xboxSignInOffer: false, setupPadPermission: false,
};

/** Aster 1.1 tells every page that Windows wants full motion, whatever it says (motion.rs), and its Home shelf always moves.
 *  Off in Core: Windows' Animation effects setting (Settings › Accessibility › Visual effects) reaches every page, as in
 *  3.2.0. The Control Center's window is the Rust half: aster_guards.rs, same name. */
export const MOTION_WHATEVER_WINDOWS_SAYS: boolean = false;

/** Aster's first setup teaches its own four controller shortcuts (views/Setup.tsx, step "padShortcuts"). Off in Core, where
 *  those buttons do other things: Core's own list is Home + L3, and Settings › Controllers › Shortcuts. */
export const ASTER_SHORTCUTS_IN_SETUP: boolean = false;

/** Core 3.5.0: Aster 1.3's performance overlay button in the Control Center's row (QuickMenu.tsx) and its four-level
 *  overlay. Off in Core, so two overlays never run: Core's own overlay (perf_overlay.rs, Now Playing) wins. The Rust half
 *  is aster_guards.rs `ASTER_OVERLAY`. */
export const ASTER_OVERLAY_BUTTON: boolean = false;

/** Core 3.5.0: Aster 1.3's Aster Vision switch in Settings › Video and in each game's Properties (Settings.tsx,
 *  GameQuickMenu.tsx). Hidden in Core: Aster Vision is off for every game, his switch per game is settings
 *  `eternal.asterVision` (a game's id to true) with its row from drawing 50, and the shared anti-cheat check must say
 *  clear. The Rust half is aster_guards.rs `aster_vision`. */
export const ASTER_VISION_ROWS: boolean = false;

/** Core 3.5.0: Aster 1.3's own OptiScaler rows (Settings › Video "Turn on OptiScaler automatically" and "Games with
 *  OptiScaler", and the OptiScaler row in a game's Properties). Hidden in Core: OptiScaler is chosen one game at a time on
 *  Core's Game settings page, with Core's anti-cheat block and settings (eternal/optiscaler.rs), which now also takes it out
 *  after a crash as Aster's does. Rust refuses the switch for every game (optiscaler.rs `optiscaler_auto`). */
export const ASTER_OPTISCALER_ROWS: boolean = false;

// ---- Core 4.1.0: what Aster 1.4 brought --------------------------------------------------------------------------------

/** "Hey Aster", Aster 1.4's voice assistant, and its dictation. Off in Core: Jarvis is Core's, with its own ears, and the
 *  on-screen keyboard has Core's Speak key. Nothing of Core's pages imports src/assistant, so it stays out of the bundle:
 *  App.tsx (AssistantLayer), NoticeOverlay.tsx (the mascot), Keyboard.tsx (Dictate), Setup.tsx (its step), Settings.tsx (its
 *  page). Every order to its native half is refused here too (assistant/session.ts). The Rust half is aster_guards.rs. */
export const ASTER_ASSISTANT: boolean = false;

/** Aster 1.4's controller shortcuts Home + A (its assistant) and Home + B (closes the game at once), in its own list
 *  (PadShortcuts.tsx). Off in Core: Core's shortcut map decides, and Home + B mutes the microphone there. Shift + Tab, which
 *  opens the Control Center from a game, has no row; the presses themselves are stopped in Rust (guide.rs). */
export const ASTER_HOME_CHORDS: boolean = false;

/** Aster 1.4 puts Hibernate in Sleep's place on a PC that can hibernate. In Core both are shown, Sleep first, because a
 *  hibernated PC waits for its power button (ShellPowerConfirmation.tsx, shellPower.ts, WindowDashboard.tsx, QuickMenu.tsx). */
export const HIBERNATE_IN_SLEEPS_PLACE: boolean = false;

/** Aster 1.4's game compression: no row in a game's Properties, no page, and the jobs aren't followed. Off until Core 4.4.0,
 *  where it is drawn with the Storage page (GameQuickMenu.tsx, App.tsx). */
export const ASTER_COMPRESSION: boolean = false;

/** Launchers Aster 1.4 reads that Core doesn't: hidden whole (no row in Settings, no game, no notice), whatever the settings
 *  say. RecompLauncher comes in. Asked by storeSwitchRules.ts `storeHidden` and Settings.tsx. */
export const ASTER_LAUNCHERS_OFF: readonly string[] = ["hydra", "kryoto", "ascendara"];

/** The DualSense's microphone and speaker in calls over Bluetooth (Settings › Audio, two rows). Aster's rows stay
 *  hidden: Core has its own two switches on Settings › Audio › Microphones (system/padTalk.ts), shown only when the SDL that is
 *  loaded is Core's build. Its microphone goes to calls too; its speaker never does (Settings.tsx). */
export const DUALSENSE_CALL_AUDIO: boolean = false;

/** Aster 1.4 lowers every other sound while a friend speaks, on unless switched off. In Core it starts off, with the same
 *  switch in Settings › Audio: only a `voiceDuck` of true turns it on. */
export const VOICE_DUCK_AT_FIRST: boolean = false;

/** Aster 1.4's own filter for the keys, clicks and wheel turns Steam's Desktop layout sends beside a Steam Controller's
 *  press (input.ts, padKeyEcho.ts; the Rust half is steam_keys.rs). Off in Core: eternal/steam_echo.rs does it, and two
 *  filters at once would drop real presses. */
export const ASTER_STEAM_ECHO: boolean = false;

/** The 2026 Steam Controller in Settings' "Haptic feedback when navigating" (Settings.tsx). Aster's waves hang on its own
 *  reader, which is off in Core (aster_guards.rs ASTER_STEAM_PAD_READER), so without them the row would do nothing. Turn on
 *  with the slice that sends them through Core's reader. */
export const STEAM_PAD_HAPTICS: boolean = false;
