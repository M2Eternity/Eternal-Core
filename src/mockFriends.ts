// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
// Sample Steam and Xbox friends for the browser, as mockDiscord.ts for Discord. Never part of a build.
import type { SteamFriend } from "./steamFriendsModel";

const face = (seed: string, hue: number) => "data:image/svg+xml," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="hsl(${hue} 45% 42%)"/><circle cx="32" cy="25" r="11" fill="hsl(${hue} 60% 82%)"/><path d="M10 64a22 22 0 0 1 44 0z" fill="hsl(${hue} 60% 82%)"/><title>${seed}</title></svg>`);
const on = () => localStorage.getItem("aster.mockFriends") !== "0";
const one = (key: string, name: string, hue: number | null, status: SteamFriend["status"], game?: string, appid?: number): SteamFriend =>
  ({ key, name, avatar: hue === null ? null : face(name, hue), status, game: game ?? null, appid: appid ?? null });

export const mockSteamFriends = () => !on() ? [] : [
  one("s1", "Nicolò Ferraris", 210, "online", "Hades II", 1145350), one("s2", "kestrel_92", 24, "online", "Deep Rock Galactic", 548430),
  one("s3", "Marta", 330, "online"), one("s4", "Un nome davvero molto lungo per una scheda", null, "idle"), one("s5", "Tommaso", 120, "dnd"),
  one("s6", "Irene V.", 280, "offline"), one("s7", "Boris", 60, "offline"),
];
export const mockXboxFriends = () => !on() ? [] : [
  one("x1", "Halcyon Drift", 150, "online", "Forza Horizon 5"), one("x2", "Greta M", 5, "online"), one("x3", "OldPal77", null, "offline"),
];
