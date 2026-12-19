// Core's own Control Center widgets ("Core", the Control Center's name in Core). No imports, so
// src/types.ts and src/aster.ts can use them. They join the end of the widget order the way Aster
// added Discord (src/aster.ts visibleWidgets): shown only to a player who still has every earlier
// widget, otherwise off until switched on in Settings. Nothing already placed moves; Vonn arranges
// them with Aster's own Reorder widgets and Widget pages.
export const CORE_WIDGETS = ["performance", "sound", "jarvis", "club", "achievements", "tools"] as const;
export type CoreWidgetId = typeof CORE_WIDGETS[number];

export const CORE_WIDGET_TITLES: Record<CoreWidgetId, string> = {
  performance: "Performance", sound: "Audio", jarvis: "Jarvis", club: "Club", achievements: "Achievements", tools: "Tools",
};

export const isCoreWidget = (id: string): id is CoreWidgetId => (CORE_WIDGETS as readonly string[]).includes(id);
