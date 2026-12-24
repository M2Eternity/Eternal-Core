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
