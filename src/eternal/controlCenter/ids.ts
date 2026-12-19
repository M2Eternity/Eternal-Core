// Core's own Control Center widgets ("Core", the Control Center's name in Core). No imports, so
// src/types.ts can add these ids to Aster's WidgetId. Off by default: Vonn places them with Aster's
// own widget settings, Reorder widgets and Widget pages (new ids join the end of the order, as Aster
// did when it added Discord), so his saved arrangement never moves.
export const CORE_WIDGETS = ["performance", "sound", "jarvis", "club", "achievements", "tools"] as const;
export type CoreWidgetId = typeof CORE_WIDGETS[number];

export const CORE_WIDGET_TITLES: Record<CoreWidgetId, string> = {
  performance: "Performance", sound: "Audio", jarvis: "Jarvis", club: "Club", achievements: "Achievements", tools: "Tools",
};

export const isCoreWidget = (id: string): id is CoreWidgetId => (CORE_WIDGETS as readonly string[]).includes(id);
