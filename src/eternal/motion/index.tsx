// Core 1.4.0 (motion slice): boot, sleep, the screensaver, Warp, the switcher's flick, Canon Events and the LG TV.
// One layer mounted from CoreViews, one watcher started from src/eternal/index.ts.
import { CanonHome, watchCanon } from "./canon";
import { watchLgtv } from "./lgtv";
import { CoreSaver } from "./saver";
import { CoreSleep } from "./sleep";
import { CoreWarpClose, watchWarp } from "./warp";

export function CoreMotionLayer({ active }: { active: boolean }) {
  return <>
    <CanonHome active={active} />
    <CoreSaver />
    <CoreWarpClose />
    <CoreSleep />
  </>;
}

export function watchMotion() {
  watchLgtv();
  watchWarp();
  watchCanon();
}
