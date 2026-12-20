// Core 1.4.0: what happens around Core putting the PC to sleep (controlCenter/power.tsx's sleepPc): the sleep
// animation plays to black, then the LG TV turns off if it's showing Core; once Windows hands back (or sleep
// fails), the black lifts and the wake boot takes over.
import { endCoreSleep, playCoreSleep } from "./sleep";
import { lgtvOnSleep } from "./lgtv";

export async function coreBeforeSleep() {
  await playCoreSleep("sleep");
  await lgtvOnSleep();
}

export function coreAfterSleep() {
  window.setTimeout(endCoreSleep, 1500);
}

/** Before Core shuts the PC down: the animation when it's on for shutdown too, and the TV, by the same rule. */
export async function coreBeforeShutdown() {
  await playCoreSleep("shutdown");
  await lgtvOnSleep();
}
