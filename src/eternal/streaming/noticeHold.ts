// Core 1.4.0 stream mode: whether notices are held right now. Kept free of imports, because notifications.ts (also
// loaded by the notice window above games) asks it before every banner; streamMode.ts sets the rule.
let rule: (() => boolean) | undefined;
let held = 0;

/** streamMode.ts: hold while this says so (nothing held once it's cleared). */
export function setNoticeHold(next?: () => boolean) { rule = next; }

/** notifications.ts asks before showing a banner: held ones still go to Activities. */
export function coreHoldsNotice(): boolean {
  if (!rule?.()) return false;
  held += 1;
  return true;
}

/** How many waited, counted from the last time this was asked. */
export function takeHeldNotices(): number {
  const count = held;
  held = 0;
  return count;
}
