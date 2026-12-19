// Which source the Music tab shows (Core 1.3.0): music on this PC or YouTube Music. YouTube Music is always a
// source, signed in or not (signed out, it shows a sign-in prompt); Spotify stays hidden (SPOTIFY_HIDDEN).
import { create } from "zustand";
import { useStore } from "../../store";

export type CoreMusicSource = "local" | "youtubeMusic";
const KEY = "core.musicSource";

function stored(): CoreMusicSource {
  try { return localStorage.getItem(KEY) === "youtubeMusic" ? "youtubeMusic" : "local"; } catch { return "local"; }
}

/** `signIn`: bumped to ask the Music tab to open YouTube Music's sign-in at once (from the Music widget). */
export const useCoreMusic = create<{ source: CoreMusicSource; signIn: number }>(() => ({ source: stored(), signIn: 0 }));

export function chooseMusicSource(source: CoreMusicSource) {
  useCoreMusic.setState({ source });
  try { localStorage.setItem(KEY, source); } catch { /* the session keeps it */ }
}

/** Opens the Music tab on YouTube Music, optionally straight into its sign-in. */
export function openYouTubeMusicSource(signIn = false) {
  chooseMusicSource("youtubeMusic");
  if (signIn) useCoreMusic.setState((state) => ({ signIn: state.signIn + 1 }));
  useStore.setState({ view: "music", detailsId: null });
}
