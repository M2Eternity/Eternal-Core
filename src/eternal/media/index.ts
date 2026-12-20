// Core 1.4.0, media: the capture button, the Media page and picture in picture. Started once from
// src/eternal/index.ts, in the main window only (the overlay windows load src/eternal too).
import { captureButtonFromPage, watchCapture } from "./capture";
import { setCaptureButtonHandler } from "./inputHooks";
import { watchMediaRoute } from "./open";
import { watchPip } from "./pipPlayer";

export function watchMedia() {
  if (new URLSearchParams(location.search).get("overlay")) return;
  setCaptureButtonHandler(captureButtonFromPage);
  watchCapture();
  watchPip();
  watchMediaRoute();
}
