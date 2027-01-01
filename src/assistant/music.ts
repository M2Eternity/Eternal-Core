// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** The music the assistant can find and play: Spotify, YouTube Music and the person's own files, with the same players the
 *  Music tab uses. */
import { mediaSession } from "../asterApi";
import { musicFolders } from "../homeMedia";
import { setMusicVolume, skipTrack, stopTrack, toggleTrack, useMusic } from "../music";
import { useLastMusicSource } from "../musicLastSource";
import { useServiceLinks } from "../serviceLinks";
import { spotifyConnectPlayer, spotifyConnectStatus, spotifyProfileStatus, spotifyWebCatalog, spotifyWebStatus, type SpotifyCollection, type SpotifyRecentTrack } from "../spotifyConnect";
import { useStore } from "../store";
import { youtubeMusicPlayer, youtubeMusicStatus } from "../youtubeMusic";
import { loadYouTubePage } from "../youtubeMusicCatalog";
import {
  loadMusicFolders, musicCatalog, openMusicCollection, playMusicItem, playMusicTracks, rememberedSpotifyLibrary, rememberedYouTubeLibrary, spotifyLibrary, youtubeLibrary,
  type Kind, type MusicItem, type MusicSource,
} from "../components/controlCenterMusicCatalog";
import { best } from "./names";

export const SERVICE = { spotify: "Spotify", ytmusic: "YouTube Music" } as const;
const always = () => true;

/** Where music can come from on this PC, asked now: a page not opened yet has not looked. */
export async function sources() {
  const none = () => null, folders = musicFolders(useStore.getState().settings?.aster).map((folder) => folder.path);
  const [profile, connect, web, youtube] = await Promise.all([
    spotifyProfileStatus().catch(none), spotifyConnectStatus().catch(none), spotifyWebStatus().catch(none), youtubeMusicStatus().catch(none),
  ]);
  const links = useServiceLinks.getState(), account = !!profile?.linked || !!web || links.spotifyProfile;
  return {
    folders, local: folders.length > 0,
    spotify: account || !!connect?.saved || connect?.state === "connected" || links.spotifyConnect,
    // An old sign-in that Spotify refuses is still written down: it is not a service in use, and must not make Aster ask which one.
    spotifyRefused: !account && connect?.state === "error",
    ytmusic: youtube?.phase === "connected" || links.youtubeMusic,
  };
}

const track = (row: SpotifyRecentTrack): MusicItem => ({ id: row.uri, title: row.title, subtitle: row.artist, art: row.cover, kind: "track", spotify: row, youtube: true });
const collection = (row: SpotifyCollection): MusicItem => ({ id: `${row.kind}:${row.id}`, title: row.title, subtitle: row.artist, art: row.cover, kind: row.kind, collection: row, youtube: true });

async function search(source: MusicSource, words: string, folders: string[]): Promise<MusicItem[]> {
  if (source !== "youtubeMusic") return (await musicCatalog(source, "search", words, "tracks", undefined, () => loadMusicFolders(folders))).items;
  const { value } = await loadYouTubePage({ tab: "search", query: words, filter: "tracks", extraPage: 0, webCatalog: false, webLinked: false });
  return [...value.artists.map(collection), ...value.tracks.map(track), ...value.albums.map(collection), ...value.playlists.map(collection)];
}

async function playlists(source: MusicSource): Promise<MusicItem[]> {
  if (source === "local") return [];
  const page = source === "spotify" ? await spotifyLibrary("playlists", always) : await youtubeLibrary("playlists", always);
  return page.items;
}

const player = (service: string): MusicSource => service === "ytmusic" ? "youtubeMusic" : service === "spotify" ? "spotify" : "local";

async function start(source: MusicSource, item: MusicItem, all: MusicItem[], shuffle = false) {
  if (item.kind === "track") return playMusicItem(item, all);
  let rows = (await openMusicCollection(source, item)).items;
  // An artist's page may hold only albums: the first one plays.
  if (!rows.some((row) => row.kind === "track") && rows[0]) rows = (await openMusicCollection(source, rows[0])).items;
  await playMusicTracks(rows, shuffle);
}

/** Finds what was asked and plays it. Null: there is nothing by that name. */
export async function play(service: string, words: string, kind: Kind | null, folders: string[]) {
  const source = player(service);
  const found = [...kind === "playlist" ? await playlists(source).catch(() => []) : [], ...await search(source, words, folders)];
  const of = (wanted: Kind) => found.filter((row) => row.kind === wanted);
  const named = (rows: MusicItem[]) => best(words, rows, (row) => row.title);
  // «Metti Nevermind dei Nirvana»: title and artist together.
  const signed = (rows: MusicItem[]) => best(words, rows, (row) => `${row.title} ${row.subtitle ?? ""}`);
  const item = kind ? named(of(kind)) ?? signed(of(kind)) ?? (kind === "artist" ? null : signed(of("track")))
    : named(of("artist")) ?? named(of("track")) ?? named(of("album")) ?? signed(of("track")) ?? signed(of("album")) ?? named(of("playlist"));
  if (!item) return null;
  await start(source, item, item.kind === "track" ? of("track") : found);
  return item;
}

const MOODS: Record<string, string> = { calm: "chill relax", happy: "happy hits", energy: "workout motivation", sad: "sad songs", focus: "focus instrumental", party: "party hits" };

export async function mood(service: string, name: string, folders: string[]) {
  const source = player(service), words = MOODS[name] ?? name;
  let found: MusicItem[] = [];
  if (source === "spotify") {
    const lists = await spotifyWebCatalog("search", words).then((catalog) => catalog.playlists, () => []);
    found = lists.map((row) => ({ ...collection(row), youtube: undefined }));
  }
  if (!found.length) found = await search(source, words, folders);
  const item = found.find((row) => row.kind === "playlist") ?? found.find((row) => row.kind === "track") ?? found[0];
  if (!item) return false;
  await start(source, item, found.filter((row) => row.kind === "track"), item.kind === "playlist");
  return true;
}

/** Something the person likes, in any order. */
export async function anything(service: string, folders: string[]) {
  const source = player(service);
  const rows = source === "local" ? (await loadMusicFolders(folders)).items
    : source === "spotify" ? (rememberedSpotifyLibrary("tracks") ?? await spotifyLibrary("tracks", always)).items
      : (rememberedYouTubeLibrary("tracks") ?? await youtubeLibrary("tracks", always)).items;
  const tracks = rows.filter((row) => row.kind === "track");
  if (!tracks.length) return false;
  await playMusicTracks(tracks, true);
  return true;
}

/** Who has the music now: Aster's own player, one of its services, or another program. */
const own = () => useMusic.getState().playing || useLastMusicSource.getState().source === "local" && useMusic.getState().engaged;
const provider = () => useLastMusicSource.getState().source === "youtubeMusic" ? "youtubeMusic" as const : undefined;

export async function now() {
  const { queue, index, playing } = useMusic.getState();
  if (playing && queue[index]) return { title: queue[index].title, artist: queue[index].artist, playing: true };
  const session = await mediaSession().catch(() => null);
  return session?.title ? session : null;
}

/** False: nothing answers. */
export async function control(action: "pause" | "play" | "next" | "previous") {
  if (own()) {
    if (action === "pause") stopTrack();
    else if (action === "play") { if (!useMusic.getState().playing) toggleTrack(); } else skipTrack(action === "next" ? 1 : -1);
    return true;
  }
  const session = await mediaSession().catch(() => null);
  if (!session && !provider()) return false;
  const scope = session?.app === "YouTube Music" ? "youtubeMusic" : session?.app === "Spotify Connect" ? "spotifyConnect" : session ? undefined : provider();
  return !!await mediaSession(action, false, scope);
}

/** How loud the music alone is, from 0 to 100, and how to change it. Null: nothing to turn up or down. "whole": it comes from
 *  another program, whose own volume Aster does not have. */
export async function loudness(): Promise<{ level: number; set: (level: number) => unknown } | "whole" | null> {
  if (own()) return { level: useMusic.getState().volume, set: setMusicVolume };
  const session = await mediaSession().catch(() => null);
  if (!session) return null;
  const remote = session.app === "YouTube Music" ? youtubeMusicPlayer : session.app === "Spotify Connect" ? spotifyConnectPlayer : null;
  const now = await remote?.().catch(() => null);
  return remote && now?.volume != null ? { level: now.volume * 100, set: (level) => remote({ volume: level / 100 }) } : "whole";
}

/** False: this player can't. */
export async function order(change: { shuffle: true } | { repeat: "one" }) {
  if (own()) { useMusic.setState(change); return true; }
  const session = await mediaSession().catch(() => null);
  if (session?.app === "YouTube Music") return !!await youtubeMusicPlayer(change);
  return session?.app === "Spotify Connect" && !!await spotifyConnectPlayer(change);
}
