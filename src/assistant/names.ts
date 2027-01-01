// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** The names of this PC: games, friends, music, audio outputs. The listener needs them to understand a sentence, and here
 *  they are found again from what was said. They never leave the PC. */
import { api } from "../api";
import { discordSnapshot } from "../discord";
import { musicFolders } from "../homeMedia";
import { steamFriendsFeed } from "../steamFriends";
import { gamesRunning, isGame, useStore } from "../store";
import type { Game } from "../types";
import { xboxFriendsFeed } from "../xboxFriends";
import type { AssistantLanguage } from "./session";
import { settingNames } from "./settings";

export const plain = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** How well a name answers to the words: 1 the same, 0 nothing in common. */
export function likeness(words: string, name: string) {
  const a = plain(words), b = plain(name);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const left = a.split(" "), right = b.split(" "), shared = left.filter((word) => right.includes(word)).length;
  const whole = shared / Math.max(left.length, right.length);
  return b.startsWith(`${a} `) || a.startsWith(`${b} `) ? Math.max(.75, whole) : whole;
}

/** The one that fits best, the first of the equal ones: lists come with the likeliest first. */
export function best<T>(words: string, rows: readonly T[], name: (row: T) => string, enough = .6): T | null {
  let found: T | null = null, top = enough;
  for (const row of rows) {
    const score = likeness(words, name(row));
    if (score > top || !found && score >= top) { found = row; top = score; }
  }
  return found;
}

export type Friend = { network: "discord" | "steam" | "xbox"; name: string; online: boolean; playing?: string; unread?: number;
  /** Discord: the person and the conversation. Steam: the key its commands take. */
  id: string; conversation?: string };

export function friends(): Friend[] {
  const discord = discordSnapshot(), conversations = new Map(Object.entries(discord?.dmOwners ?? {}).map(([conversation, person]) => [person, conversation]));
  const known = new Map((discord?.friends ?? []).map((friend) => [friend.recipientId ?? friend.id, friend]));
  const people = discord?.friendsAll?.length ? discord.friendsAll : discord?.people ?? [];
  const steam = (feed: typeof steamFriendsFeed, network: "steam" | "xbox") => (feed.get().friends ?? []).map((person): Friend => ({
    network, name: person.name, id: person.key, online: person.status !== "offline", playing: person.game ?? undefined }));
  return [
    ...people.map((person): Friend => ({ network: "discord", name: person.name, id: person.id, online: !!person.status && person.status !== "offline",
      playing: person.gameName ?? undefined, unread: known.get(person.id)?.unread ?? person.unread, conversation: person.dm ?? conversations.get(person.id) })),
    ...steam(steamFriendsFeed, "steam"), ...steam(xboxFriendsFeed, "xbox"),
  ];
}

/** Asked again when somebody starts talking about them; at most a few seconds. */
export async function readFriends() {
  const { accounts } = useStore.getState();
  const reads = [accounts?.steam?.connected && steamFriendsFeed.refresh(true), accounts?.xboxGamertag && xboxFriendsFeed.refresh(true)];
  await Promise.race([Promise.allSettled(reads), new Promise((done) => setTimeout(done, 4000))]);
}

const shown = (game: Game) => isGame(game) && !game.hidden;
/** Installed first, then the last played. */
const likeliest = (games: Game[]) => [...games].sort((a, b) => Number(b.installed) - Number(a.installed) || (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0));

const PLATFORMS: Record<string, string[]> = {
  ps1: ["psx", "ps1", "playstation"], xbox360: ["xbox360"], gamecube: ["gamecube", "gc", "ngc"], n64: ["n64", "nintendo64"], ds: ["ds", "nds"], "3ds": ["3ds", "n3ds"], vita: ["vita", "psvita"],
};
const onPlatform = (game: Game, platform: string) => platform === "pc" ? !game.emulationPlatform
  : !!game.emulationPlatform && (PLATFORMS[platform] ?? [platform]).includes(plain(game.emulationPlatform).replaceAll(" ", ""));

export function findGame(name: string, platform?: string): Game | null {
  const games = likeliest(useStore.getState().games.filter(shown));
  const asked = platform ? games.filter((game) => onPlatform(game, platform)) : games;
  return best(name, asked, (game) => game.name, .7) ?? (platform ? best(name, games, (game) => game.name, .7) : null);
}

export function openGame(): Game | null {
  const state = useStore.getState(), running = gamesRunning(state)[0];
  return running ? state.games.find((game) => game.id === running.id) ?? null : null;
}

export const allGames = () => likeliest(useStore.getState().games.filter(shown));
/** The programs and the sites of the library. */
export const allApps = () => useStore.getState().games.filter((one) => !isGame(one) && !one.hidden);

let music: string[] = [];
/** The person's own files are read once, the first time the assistant is used; the services' lists as they were last seen. */
async function readMusic() {
  const catalog = await import("../components/controlCenterMusicCatalog");
  const rows = [
    ...(["artists", "albums", "playlists", "tracks"] as const).flatMap((kind) => [
      ...catalog.rememberedSpotifyLibrary(kind)?.items ?? [], ...catalog.rememberedYouTubeLibrary(kind)?.items ?? []]),
  ].map((row) => [row.title, row.kind === "track" ? row.subtitle : null]);
  const paths = musicFolders(useStore.getState().settings?.aster).map((folder) => folder.path);
  const files = paths.length ? await catalog.loadMusicFolders(paths).then((library) => library.items, () => []) : [];
  const local = files.flatMap((row) => [[row.local?.artist, row.local?.album], [row.title, null]]);
  music = [...new Set([...rows, ...local].flat().filter((name): name is string => !!name && name.length < 80))].slice(0, 6000);
}

let musicRead: Promise<void> | null = null;
const sent = new Map<string, string>();
export const musicNames = () => musicRead ??= readMusic().catch(() => {});
/** What the listener is told, when something changed since the last time. */
export async function names(language: AssistantLanguage): Promise<Record<string, string[]> | null> {
  const outputs = await api.audioEndpoints().then((all) => all.outputs.map((output) => output.name), () => []);
  const all = { game: [...new Set(allGames().map((game) => game.name))], friend: [...new Set(friends().map((friend) => friend.name))], music, output: outputs,
    setting: await settingNames(language), app: [...new Set(allApps().map((app) => app.name))] };
  const news = Object.entries(all).filter(([slot, list]) => {
    const text = JSON.stringify(list), old = sent.get(slot) === text;
    sent.set(slot, text);
    return !old;
  });
  return news.length ? Object.fromEntries(news) : null;
}
/** The listener was closed or changed language: it is told everything again. */
export const forgetSent = () => sent.clear();
