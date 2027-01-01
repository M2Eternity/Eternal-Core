// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** A page of Aster asked for by voice. Andrea, 30 Dec: from YouTube or from a game the library opened, but behind them. */
import { dismissNativeCurtain } from "../api";
import { invoke } from "../asterApi";
import { requestControlCenterWindowClose } from "../controlCenterWindow";
import { closeMusicStage } from "../music";
import { useStore } from "../store";

/** The window manager, open over Aster, makes room for the page (App). */
export const LEAVE_WINDOWS = "aster-leave-windows";

/** Does what was asked in Aster's own window and brings it in front, as the Control Center's Settings do. `youtube`: it is
 *  YouTube in Aster that was asked for, and it stays on the whole screen. `launch`: it starts a program, which must find
 *  Aster already in front, as when it is chosen there, and not lose the front to it. */
export function inFront(action: () => void, what: "page" | "youtube" | "launch" = "page") {
  const { launching } = useStore.getState();
  closeMusicStage();
  if (launching?.phase === "starting" && !launching.revealed) {
    useStore.setState({ launching: null });
    void dismissNativeCurtain(launching.id);
  }
  const come = () => invoke("guide_show_main").catch(() => {});
  let done = false;
  const once = () => { if (!done) { done = true; action(); } };
  const go = () => {
    if (what !== "youtube" && useStore.getState().youtubeSiteOpen && !useStore.getState().youtubeSiteBackground) useStore.setState({ youtubeSiteBackground: true });
    if (what === "launch") void come().then(once); else { once(); void come(); }
  };
  // The Control Center in its own window does it on its way out, and for a page brings Aster in front by itself.
  if (requestControlCenterWindowClose(false, what === "launch" ? go : once, what !== "launch")) {
    // It was already going away, for something else.
    window.setTimeout(() => { if (!done) go(); }, 900);
    return;
  }
  window.dispatchEvent(new Event(LEAVE_WINDOWS));
  // Inside Aster's own window it closes here: a program does not close it when it starts.
  if (useStore.getState().overlay === "menu") useStore.setState({ overlay: null });
  go();
}
