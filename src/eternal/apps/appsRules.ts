// Core 2.3.0 (2.2.0 tour, board T22Apps): the Apps page's sections and the small rules behind them. A leaf with no
// imports, so node's test runner reads it as it is (src/eternal/apps/appsRules.test.mjs).

export type AppSection = "recent" | "pinned" | "media" | "music" | "chat" | "browsers" | "tools" | "store";

/** The sections in the bar, in the board's order. */
export const APP_SECTIONS: readonly AppSection[] = ["recent", "pinned", "media", "music", "chat", "browsers", "tools", "store"];

/** What an app is known by: its name, the site it opens, its install folder. */
export type AppFacts = { name: string; site?: string | null; installDir?: string | null; tool?: boolean };

const MUSIC = /(spotify|youtube music|music\.youtube|apple music|itunes|tidal|deezer|amazon music|soundcloud|pandora|qobuz|foobar|winamp|musicbee|audacious|plexamp|last\.fm)/i;
const MEDIA = /(netflix|youtube|plex|disney|prime video|primevideo|crunchyroll|twitch|vlc|hulu|\bmax\b|hbo|paramount|peacock|apple tv|kodi|jellyfin|emby|stremio|mpc-hc|mpc-be|mpv|pluto|tubi|funimation|dazn|espn|sling|fubo|media player|movies|films)/i;
const CHAT = /\b(discord|signal|whatsapp|telegram|slack|teams|messenger|zoom|skype|element|guilded|mumble|teamspeak|wechat|line|viber)\b/i;
const BROWSER = /\b(chrome|edge|firefox|brave|opera|opera gx|vivaldi|arc|safari|tor browser|librewolf|waterfox|chromium|zen browser|floorp)\b/i;
const TOOLS = /(wallpaper engine|lossless scaling|steamvr|steam link|obs|afterburner|rivatuner|virtual desktop|soundpad|displayfusion|ds4windows|hidhide|playnite|launchbox|retroarch|blender|nvidia|geforce|amd software|radeon|armoury|icue|synapse|g hub|logitech|steelseries|ccleaner|7-zip|winrar|notepad|terminal|powertoys|task manager|control panel|settings|calculator)/i;

/** Which section an app belongs to besides Recent (and Pinned): the first that fits, Media's video sites after Music. */
export function sectionOf(app: AppFacts): AppSection | null {
  const text = `${app.name} ${app.site ?? ""}`;
  if (app.tool) return "tools";
  if (MUSIC.test(text)) return "music";
  if (CHAT.test(text)) return "chat";
  if (BROWSER.test(text) && !app.site) return "browsers";
  if (MEDIA.test(text)) return "media";
  if (TOOLS.test(text)) return "tools";
  if (isStoreApp(app)) return "store";
  return null;
}

/** A Microsoft Store app lives under Program Files\WindowsApps. */
export function isStoreApp(app: AppFacts): boolean {
  return !!app.installDir && /[\\/]windowsapps[\\/]/i.test(app.installDir);
}

/** The apps of one section, in its order: Recent by last used, Pinned in the order pinned, the rest by last used too. */
export function appsIn<T extends AppFacts & { id: string; lastPlayed?: number | null }>(section: AppSection, apps: readonly T[],
  pins: readonly string[]): T[] {
  const byUse = [...apps].sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0) || a.name.localeCompare(b.name));
  if (section === "recent") return byUse.filter((app) => !app.tool);
  if (section === "pinned") return pins.map((id) => apps.find((app) => app.id === id)).filter((app): app is T => !!app);
  return byUse.filter((app) => sectionOf(app) === section);
}

/** The sections worth showing: Recent always (it holds Add app), the others only with something in them. */
export function shownSections(counts: Partial<Record<AppSection, number>>): AppSection[] {
  return APP_SECTIONS.filter((section) => section === "recent" || (counts[section] ?? 0) > 0);
}

/** Pin or unpin: a new list, the newest pin last; never the same id twice. */
export function togglePin(pins: readonly string[], id: string): string[] {
  return pins.includes(id) ? pins.filter((entry) => entry !== id) : [...pins, id];
}

/** Core 2.5.0 (board T24Apps): the grid. Six across, two rows in view. */
export const GRID_COLS = 6;
export const GRID_ROWS = 2;

/** The next place in the grid, `cols` across, read left to right; left and right stop at a row's ends, Down from a row
 *  over a short last row lands on its last place. "edge" when there's nowhere to go that way. */
export function gridStep(at: number, count: number, cols: number, move: "up" | "down" | "left" | "right"): number | "edge" {
  if (count <= 0) return "edge";
  const row = Math.floor(at / cols);
  const lastRow = Math.floor((count - 1) / cols);
  if (move === "up") return row > 0 ? at - cols : "edge";
  if (move === "down") return row < lastRow ? Math.min(at + cols, count - 1) : "edge";
  const next = at + (move === "left" ? -1 : 1);
  return next < 0 || next >= count || Math.floor(next / cols) !== row ? "edge" : next;
}

/** The first row in view: the two rows hold the focused one (a long section slides a row at a time). */
export function firstRowShown(at: number, count: number, cols = GRID_COLS, rows = GRID_ROWS): number {
  const lastRow = Math.max(0, Math.floor((count - 1) / cols));
  const row = Math.floor(Math.max(0, at) / cols);
  return Math.max(0, Math.min(row - rows + 1 < 0 ? 0 : row - rows + 1, lastRow - rows + 1));
}
