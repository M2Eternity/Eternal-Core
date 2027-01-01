// Core 2.3.0: which of Steam's own app types aren't something you play (kept in step with is_tool_type in
// src-tauri/src/eternal/steam_types.rs). Games, demos, betas (playtests) and mods stay games; an unknown type never
// makes a tool.
const NON_GAME = new Set(["tool", "application", "config", "music", "video", "media", "hardware", "plugin", "dlc",
  "series", "episode", "guide", "comic", "advertising"]);

/** Core 4.1.0 (tour item 29): the minutes played in all games. What Steam calls a tool or an application never counts. */
export function gameMinutes<T extends { playtimeMinutes: number }>(games: readonly T[], isTool: (game: T) => boolean): number {
  return games.reduce((all, game) => isTool(game) ? all : all + game.playtimeMinutes, 0);
}

export function isToolType(kind: string | null | undefined): boolean {
  return !!kind && NON_GAME.has(kind.trim().toLowerCase());
}
