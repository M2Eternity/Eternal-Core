// Picture in picture, as the Control Center's Music card sees it (1.4.0, T13Pip). The picture-in-picture
// window itself belongs to the Media work (build/1.4-media); the two talk through two window events, so
// neither imports the other:
//
//   "core:pip-state"   detail: PipState     sent by the PIP player whenever it changes (and when asked)
//   "core:pip-command" detail: { cmd }      sent by Core to the PIP player:
//        "report"      send "core:pip-state" now (the Music card asks when it mounts)
//        "play-pause"  A
//        "back-10"     d-pad left, 10 seconds back
//        "forward-10"  d-pad right, 10 seconds on
//        "corner"      X, the next of the four corners
//        "size"        Y, small → medium → large
//        "close"       hold B
import { useEffect, useState } from "react";

export type PipState = {
  active: boolean;
  title?: string;
  /** Seconds. */
  position?: number;
  duration?: number;
  playing?: boolean;
};
export type PipCommand = "report" | "play-pause" | "back-10" | "forward-10" | "corner" | "size" | "close";

export const PIP_STATE_EVENT = "core:pip-state";
export const PIP_COMMAND_EVENT = "core:pip-command";

export function sendPipCommand(cmd: PipCommand) {
  window.dispatchEvent(new CustomEvent(PIP_COMMAND_EVENT, { detail: { cmd } }));
}

let last: PipState = { active: false };
if (typeof window !== "undefined") {
  window.addEventListener(PIP_STATE_EVENT, (event) => {
    const detail = (event as CustomEvent<PipState>).detail;
    if (detail && typeof detail.active === "boolean") last = detail;
  });
}

export function usePipState(): PipState {
  const [state, setState] = useState<PipState>(last);
  useEffect(() => {
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<PipState>).detail;
      if (detail && typeof detail.active === "boolean") setState(detail);
    };
    window.addEventListener(PIP_STATE_EVENT, changed);
    sendPipCommand("report");
    return () => window.removeEventListener(PIP_STATE_EVENT, changed);
  }, []);
  return state;
}
