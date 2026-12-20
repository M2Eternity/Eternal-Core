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

// ---- Orbit in three zones (1.4.0, signed-off board T14Orbit) -----------------------------------------------------

/** Orbit's zones, in order: thin hairlines split them; empty zones leave no hairline. */
export type OrbitZone = "gaming" | "media" | "system";
const MEDIA = new Set(["apps", "discord", "xboxstore", "gamepass", "steam", "music", "spotify", "youtubeMusic", "streaming", "news"]);

/** The zone a destination sits in: Settings is System, the apps, chat, stores, music and cinema are Media & Social,
 *  everything else (Home, Jarvis, Library, Emulation, the Club, your own collections) is Gaming. */
export function orbitZone(id: string): OrbitZone {
  if (id === "settings") return "system";
  return MEDIA.has(id) ? "media" : "gaming";
}
const ZONE_ORDER: Record<OrbitZone, number> = { gaming: 0, media: 1, system: 2 };

/** The shown tabs grouped by zone, keeping the order Settings gives them inside each zone. Aster mode keeps
 *  Aster's flat order. Hidden tabs are already left out, so they leave no gap. */
export function zoneTabs<T extends { id: string }>(tabs: T[], asterMode?: boolean): T[] {
  if (asterMode) return tabs;
  return tabs.map((tab, index) => ({ tab, index }))
    .sort((a, b) => ZONE_ORDER[orbitZone(a.tab.id)] - ZONE_ORDER[orbitZone(b.tab.id)] || a.index - b.index)
    .map(({ tab }) => tab);
}
