// Steam Controller and Steam's Desktop layout. No imports, so node's test runner loads it as it stands.
//
// Core 2.2.0 worked round a Steam Controller that Core couldn't read: outside a Steam game Steam's Desktop layout types keys
// and moves the mouse for it, so those keys counted as the controller. Core 2.4.0 reads the controller itself (SDL 3.4), so
// that workaround is gone wherever Core has the controller: the same press now arrives twice, once from Core's own reader
// and once as a key Steam types. Those keys are dropped (`dropFromSteamController`), and only those: a key counts as Steam's
// double only while Steam runs, Core's reader has a Steam Controller, the key is one Steam's layout sends, nobody is typing,
// a real keyboard hasn't been used lately, and the controller itself moved within the last moment. The 2.2.0 rule is kept
// only as the fallback for a Steam Controller Core's reader doesn't have (`keyFromSteamController`).

/** The keys Steam's Desktop layout sends from the controller's buttons, pads and sticks (Valve's default layout and
 *  the usual edits of it): navigation and editing keys, never letters or digits. */
export const STEAM_DESKTOP_KEYS: ReadonlySet<string> = new Set([
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Escape", " ", "Tab", "Backspace", "Delete",
  "PageUp", "PageDown", "Home", "End", "Shift", "Control", "Alt", "Meta", "ContextMenu",
  "AudioVolumeUp", "AudioVolumeDown", "AudioVolumeMute", "MediaPlayPause", "MediaTrackNext", "MediaTrackPrevious",
  "BrowserBack", "BrowserForward",
]);

/** How long one real keystroke keeps every key reading as the keyboard. */
export const REAL_KEYBOARD_MS = 90_000;
/** Core 2.4.0: how soon after the controller itself changed a key from Steam's layout counts as the same press. */
export const PAD_ECHO_MS = 160;

export type SteamKeysState = {
  /** A Steam Controller is connected (by Valve's ids). */
  controller: boolean;
  /** Steam runs, so its Desktop layout is what the controller sends. */
  steam: boolean;
  /** Core 2.4.0: Core's own reader (SDL) has the Steam Controller open. */
  sdl?: boolean;
  /** When a key only a keyboard sends was last pressed (performance.now()), or -Infinity. */
  realKeyboardAt: number;
  /** Core 2.4.0: when a pad Core reads last changed (a button or a stick), or -Infinity. */
  padAt?: number;
};

/** A key that a real keyboard, not Steam's layout, sent: one printable character other than a space. */
export function onlyKeyboardSends(key: string): boolean {
  return [...key].length === 1 && key !== " ";
}

/** Core 2.4.0: this key is Steam typing a press Core's own reader already took: drop it. */
export function dropFromSteamController(state: SteamKeysState, key: string, now: number, typing = false): boolean {
  if (!state.sdl || !state.steam || typing || !STEAM_DESKTOP_KEYS.has(key)) return false;
  if (now - state.realKeyboardAt < REAL_KEYBOARD_MS) return false;
  return now - (state.padAt ?? -Infinity) <= PAD_ECHO_MS;
}

/** The 2.2.0 fallback: with Core's reader lacking the controller, Steam's layout keys count as the controller. */
export function keyFromSteamController(state: SteamKeysState, key: string, now: number, typing = false): boolean {
  if (state.sdl || !state.controller || !state.steam || typing) return false;
  if (!STEAM_DESKTOP_KEYS.has(key)) return false;
  return now - state.realKeyboardAt >= REAL_KEYBOARD_MS;
}

/** The pointer moving now is the controller's trackpad, not a mouse (same rule: no real keyboard lately). */
export function pointerFromSteamController(state: SteamKeysState, now: number): boolean {
  return state.controller && state.steam && now - state.realKeyboardAt >= REAL_KEYBOARD_MS;
}
