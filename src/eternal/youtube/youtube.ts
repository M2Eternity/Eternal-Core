// Core 4.0.0 (drawing 43 M35YouTube): the lists of Core's own YouTube page and the ways to open a video.
//
// The lists come from YouTube's own signed-in pages in Core's own profile (src-tauri/src/eternal/youtube_lists.rs): Keep
// watching from his history, New from your subscriptions, Watch later. They live in memory for this run only (nothing is
// written down; YouTube allows 30 days at most) and are read again at most every five minutes, when the page or Home asks.
// Videos play in YouTube's own player (Core's YouTube page), so Premium and his history carry on as before.
import { isTauri } from "../../api";
import { create } from "zustand";
import { useStore } from "../../store";
import { core } from "../coreApi";
import { eternalSettings, setEternal } from "../settings";
import { afterVideo, freshHidden, leftAt, NO_MORE, type YtChannel, type YtLists, type YtMore, type YtPlaylist, type YtVideo } from "./rules";

type State = {
  lists: YtLists; signedIn: boolean | null; missing: string[]; loading: boolean; readAt: number; failed: boolean;
  /** 4.1.0 (M41Tube): the other rows, and the title "More like" goes by. */
  more: YtMore; likeOf: string | undefined;
};
const EMPTY: YtLists = { keep: [], subscriptions: [], later: [] };
export const useYouTube = create<State>(() => ({ lists: EMPTY, signedIn: null, missing: [], loading: false, readAt: 0, failed: false, more: NO_MORE, likeOf: undefined }));

const AGAIN_MS = 5 * 60_000;
let asking: Promise<void> | null = null;

/** Reads the lists (at most every five minutes unless `fresh`). Safe to call often. */
export function refreshYouTube(fresh = false): Promise<void> {
  if (!isTauri) return Promise.resolve();
  const { readAt } = useYouTube.getState();
  if (!fresh && Date.now() - readAt < AGAIN_MS) return Promise.resolve();
  if (asking) return asking;
  useYouTube.setState({ loading: true });
  asking = core<{ signedIn?: boolean; lists?: Partial<YtLists>; missing?: string[]; error?: string;
    channels?: YtChannel[]; live?: YtVideo[]; last?: { id: string; title: string } | null }>("youtube_lists", { fresh })
    .then((answer) => {
      if (answer.error) { useYouTube.setState({ loading: false, failed: true, readAt: Date.now() }); return; }
      const lists = { keep: answer.lists?.keep ?? [], subscriptions: answer.lists?.subscriptions ?? [], later: answer.lists?.later ?? [] };
      useYouTube.setState({ lists, signedIn: answer.signedIn ?? false, missing: answer.missing ?? [], loading: false, failed: false, readAt: Date.now() });
      // 4.1.0: the channels and who is live came with the same pages; the picks, playlists and "More like" take a moment more.
      useYouTube.setState(({ more }) => ({ more: { ...more, channels: answer.channels ?? null, live: answer.live ?? null } }));
      if (answer.signedIn) void readMore(answer.last ?? null);
    })
    .catch(() => useYouTube.setState({ loading: false, failed: true, readAt: Date.now() }))
    .finally(() => { asking = null; });
  return asking;
}

let reading: string | null = null;
async function readMore(last: { id: string; title: string } | null) {
  const key = last?.id ?? "";
  if (reading === key) return;
  reading = key;
  const answer = await core<{ forYou?: YtVideo[]; like?: YtVideo[]; playlists?: YtPlaylist[]; error?: string }>("youtube_more", { last: last?.id }).catch(() => null);
  reading = null;
  if (!answer || answer.error) return;
  useYouTube.setState(({ more }) => ({ likeOf: last?.title,
    more: { ...more, forYou: answer.forYou ?? null, like: answer.like ?? null, playlists: answer.playlists ?? null } }));
}

export type YtChannelPage = { channel: YtChannel; newest: YtVideo[]; popular: YtVideo[] };
/** A channel's page, and a playlist's videos (M41Tube). */
export const readChannel = (id: string) => core<YtChannelPage>("youtube_channel", { id });
export const readPlaylist = (id: string) => core<YtVideo[]>("youtube_playlist", { id });

/** 4.1.0 (review item 18): told before the page opens: on one video, so leaving it leaves the page, or as YouTube itself. */
export async function beforeYouTube(video: boolean) {
  await core("youtube_come_back", { on: video }).catch(() => undefined);
}

let again = 0;
/** 4.1.0 (review item 18): he left the video Core opened at `at` seconds: its card shows that at once; YouTube's own lists are
 *  read again a few seconds later, once YouTube has written it down. */
export function leftVideo(at: number, duration: number, first: boolean) {
  const id = useStore.getState().youtubeSiteVideo;
  if (id && first) useYouTube.setState((state) => afterVideo(state, id, at, duration));
  window.clearTimeout(again);
  again = window.setTimeout(() => void refreshYouTube(true), 6000);
}

/** Plays a video in Core's YouTube page (YouTube's own player). From Keep watching it starts where he left off. */
export function playYouTube(video: Pick<YtVideo, "id" | "seconds" | "progress">, resume = false) {
  const at = resume ? leftAt(video) : 0;
  if (isTauri && at >= 10) void core("youtube_resume_next", { id: video.id, at }).catch(() => undefined);
  useStore.setState({ youtubeSiteOpen: true, youtubeSiteBackground: false, youtubeSiteVideo: video.id, overlay: null, gameMenu: null });
}

/** All of YouTube: YouTube's own TV page, for everything else. */
export function openAllOfYouTube() {
  useStore.setState({ youtubeSiteOpen: true, youtubeSiteBackground: false, youtubeSiteVideo: undefined, overlay: null, gameMenu: null });
}

/** X › Save: to Watch later in his account, through YouTube's own page. */
export async function saveForLater(id: string): Promise<"saved" | "unconfirmed" | "failed"> {
  if (!isTauri) return "failed";
  const answer = await core<string>("youtube_list_act", { id, action: "later" }).catch(() => "failed");
  if (answer === "saved" || answer === "unconfirmed") void refreshYouTube(true);
  return answer === "saved" ? "saved" : answer === "unconfirmed" ? "unconfirmed" : "failed";
}

/** X › Not interested: gone from Core's page (for 30 days at most), and YouTube is told when its own menu offers it. */
export async function notInterested(id: string): Promise<void> {
  const hidden = { ...freshHidden(eternalSettings().youtubeHidden, Date.now()), [id]: Date.now() };
  await setEternal({ youtubeHidden: hidden });
  if (isTauri) void core<string>("youtube_list_act", { id, action: "notInterested" }).catch(() => undefined);
}

/** The skip choice changed: the open YouTube page follows at once. */
export function skipChanged() {
  const { youtubeSkip, youtubeAlsoSkip } = eternalSettings();
  if (isTauri) void core("youtube_skip_refresh", { on: youtubeSkip !== false || youtubeAlsoSkip === true }).catch(() => undefined);
}
