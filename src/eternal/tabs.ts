// Core's own tabs in Orbit (Aster's top menu). Aster declares its tabs in src/aster.ts (BUILTIN_TABS) and
// shows them in src/App.tsx; Core adds its own through one hook in each (marked `Core:`), listed under
// hotspots in docs/eternal/UPSTREAM.md. This file is a leaf (no imports) so aster.ts can read it early.

/** The ids of Core's own tabs. They join Aster's BuiltinTab type (src/types.ts), so hiding, reordering and
 *  icons in Settings work for them like for Aster's own. */
export type EternalTab = "club";

/** Each Core tab and the Aster tab it follows in the default order. */
export const ETERNAL_TABS: { id: EternalTab; label: string; icon: string; after: string }[] = [
  // The Retro Games Club, right after Emulation (Vonn, 19 Dec). Icon: Aster's trophy cup.
  { id: "club", label: "Club", icon: "trophy", after: "emulation" },
];

/** Adds Core's tabs to Aster's list of built-in tabs (in place), each after the tab it follows. */
export function addEternalTabs(tabs: { id: string; label: string; icon: string }[]) {
  for (const tab of ETERNAL_TABS) {
    if (tabs.some((entry) => entry.id === tab.id)) continue;
    const at = tabs.findIndex((entry) => entry.id === tab.after);
    tabs.splice(at < 0 ? tabs.length : at + 1, 0, { id: tab.id, label: tab.label, icon: tab.icon });
  }
}

/** A saved tab order from before a Core tab existed: the new tab goes right after the one it follows. */
export function placeNewEternalTabs<T extends { id: string }>(tabs: T[], order: Map<string, number>) {
  for (const tab of ETERNAL_TABS) {
    if (!order.size || order.has(tab.id)) continue;
    const from = tabs.findIndex((entry) => entry.id === tab.id);
    if (from < 0) continue;
    const [moved] = tabs.splice(from, 1);
    const after = tabs.findIndex((entry) => entry.id === tab.after);
    tabs.splice(after < 0 ? tabs.length : after + 1, 0, moved);
  }
  return tabs;
}
