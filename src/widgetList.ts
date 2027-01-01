// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
// Which Control Center widgets there are, which are on and in what order. Pure logic, so it runs in tests.
import type { WidgetId } from "./types";
import { CORE_WIDGETS, CORE_WIDGETS_1_4, CORE_WIDGETS_2_0, CORE_WIDGETS_3_3 } from "./eternal/controlCenter/ids.ts"; // Core: Core's widgets

export const DEFAULT_WIDGETS: WidgetId[] = ["activity", "weather", "news", "music", "audio", "apps", "notifications", "friends", "lossless", "opensense"];
/** Where each one is until the player moves it. */
export const DEFAULT_WIDGET_ORDER: WidgetId[] = ["weather", "news", "activity", "music", "apps", "audio", "notifications", "friends", "lossless", "opensense",
  ...CORE_WIDGETS]; // Core: new widgets join the end of the order

// Up to version 5 Discord and Steam had a widget each: they are one, Friends.
type Saved = WidgetId | "discord" | "steamFriends";
const FIRST: Saved[] = ["activity", "weather", "news", "music", "audio", "apps"];
const EARLIER: Saved[] = [...FIRST, "notifications", "discord", "steamFriends"];
const now = (id: Saved): WidgetId => id === "discord" || id === "steamFriends" ? "friends" : id;

/** Core's own count: 3 (1.2.0), 4 (1.4.0, Media), 5 (2.0.0, Core Control), 6 (3.3.0, Steam Friends and Screens),
 *  7 (4.1.0, Aster 1.4's one Friends widget, which is Aster's version 6). */
export const widgetSettingsVersion = 7;
export function visibleWidgets(widgets?: readonly Saved[], version?: number): WidgetId[] {
  if (!widgets) return [...DEFAULT_WIDGETS, ...CORE_WIDGETS]; // Core
  const at = version ?? 0;
  // A restored backup can bring the two old names back.
  if (at >= widgetSettingsVersion) return widgets.some(id => id !== now(id)) ? [...new Set(widgets.map(now))] : widgets as WidgetId[];
  const updated = new Set(widgets);
  if (at < 2) {
    if (widgets.includes("activity")) updated.add("notifications");
    if (FIRST.every(id => widgets.includes(id))) updated.add("discord");
  }
  // Core: version 3 to 5 lists get each later widget once; an older one only as the complete previous default, so a
  // custom layout stays as it was chosen.
  const whole = at < 3 && EARLIER.every(id => id === "steamFriends" || updated.has(id));
  if (whole) CORE_WIDGETS.forEach(id => updated.add(id));
  if (at === 3) CORE_WIDGETS_1_4.forEach(id => updated.add(id));
  if (at === 3 || at === 4) CORE_WIDGETS_2_0.forEach(id => updated.add(id));
  if (at >= 3 && at <= 5) CORE_WIDGETS_3_3.forEach(id => updated.add(id));
  return [...new Set([...updated].map(now))];
}

/** Of the two widgets Friends replaces, only Steam's was on. */
export function onlySteamFriends(widgets?: readonly Saved[]) {
  return !!widgets?.includes("steamFriends") && !widgets.includes("discord");
}

/** The saved order, with Friends where the first of the two it replaces was (of those that were on), then the widgets
 *  the player never moved. */
export function widgetOrderOf(saved?: readonly Saved[] | null, widgets?: readonly Saved[]): WidgetId[] {
  const kept = (Array.isArray(saved) ? saved as Saved[] : []).filter(id => id !== "discord" || !onlySteamFriends(widgets));
  return [...new Set([...kept.map(now), ...DEFAULT_WIDGET_ORDER])]
    .filter(id => DEFAULT_WIDGET_ORDER.includes(id));
}
