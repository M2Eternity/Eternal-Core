// The two small hooks input.ts calls (Core 1.4.0). A leaf with no imports, so the input module (loaded first
// of all) never pulls the media code in: the media code registers its handlers here when it starts.
//
// - View + Menu together (touchpad + Options on a PlayStation pad; Ctrl + Shift + P on a keyboard): picture in picture.
// - The capture button of a pad read in the browser (SDL's pads are read in Rust, src-tauri/src/eternal/capture.rs).

let pip: (() => void) | null = null;
let capture: ((down: boolean) => void) | null = null;
let captureDown = false;

export function setPipChordHandler(handler: () => void) { pip = handler; }
export function setCaptureButtonHandler(handler: (down: boolean) => void) { capture = handler; }

/** View and Menu have just come down together. */
export function corePipChord() { pip?.(); }

/** The browser pads' capture button this frame (only a change is passed on). */
export function coreCaptureButton(down: boolean) {
  if (down === captureDown) return;
  captureDown = down;
  capture?.(down);
}
