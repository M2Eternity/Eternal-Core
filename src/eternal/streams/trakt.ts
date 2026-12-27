// Core 3.4.0 (build notes, "Trakt", his yes 25 Dec 6:37 PM ET): Trakt bridges Core and Nuvio. Off until he connects it by a
// code on his phone (TraktSheet.tsx); then Core scrobbles start, pause and stop (Trakt counts 80% and up as watched) and
// reads his paused places into Continue watching, the newer of Trakt and Stremio winning (traktRules.ts). The sign-in lives
// in Windows' Credential Manager and never leaves Rust (src-tauri/src/eternal/trakt.rs). Core's own Trakt app keys come
// from the build (CORE_TRAKT_CLIENT_ID / CORE_TRAKT_CLIENT_SECRET) or from Settings › Stremio, also kept there.
import { create } from "zustand";
import { isTauri } from "../../api";
import { errorText } from "../../i18n";
import { core } from "../coreApi";
import { coreLog } from "../downloads/log";
import { percent, scrobbleAction, type TraktPaused } from "./traktRules";

export const TRAKT_FLOW = "core:stremio-trakt";

export type TraktStatus = { configured: boolean; connected: boolean };
export type TraktCode = { user_code: string; verification_url: string; expires_in: number; interval: number };

type State = TraktStatus & { paused: TraktPaused[]; readAt: number };
export const useTrakt = create<State>(() => ({ configured: false, connected: false, paused: [], readAt: 0 }));

const log = (line: string) => coreLog("info", `[core:trakt] ${line}`);

export async function refreshTrakt(): Promise<TraktStatus> {
  if (!isTauri) return useTrakt.getState();
  try {
    const status = await core<TraktStatus>("trakt_status");
    useTrakt.setState(status);
    if (!status.connected) useTrakt.setState({ paused: [] });
    return status;
  } catch { return useTrakt.getState(); }
}

/** His paused places, at most every five minutes (a Home visit asks; Trakt is never polled in the background). */
export async function readTraktPlaces(force = false) {
  const state = useTrakt.getState();
  if (!isTauri || !state.connected || (!force && Date.now() - state.readAt < 5 * 60_000)) return;
  useTrakt.setState({ readAt: Date.now() });
  try { useTrakt.setState({ paused: await core<TraktPaused[]>("trakt_playback") }); }
  catch (error) { log(`paused places couldn't be read: ${errorText(error)}`); }
}

export const traktStart = () => core<TraktCode>("trakt_connect_start");
export const traktPoll = () => core<"pending" | "slow" | "connected" | "expired" | "denied">("trakt_connect_poll");
export async function traktDisconnect() {
  await core("trakt_disconnect");
  useTrakt.setState({ connected: false, paused: [], readAt: 0 });
  log("disconnected by him");
}

/** One scrobbler per film or episode playing: the player tells it where it is and what changed. Quiet when Trakt isn't
 *  connected. `stop` sends the last place it heard (Trakt counts 80% and up as watched). */
export function traktScrobbler(id: string, kind: string) {
  let said: "start" | "pause" | null = null;
  let stopped = false;
  let place = { position: 0, duration: 0 };
  let waiting = false; // a start heard before the player knew its length waits for the first place, so a resume isn't sent as 0%
  const send = (action: "start" | "pause" | "stop") => {
    if (!isTauri || !useTrakt.getState().connected) return;
    void core("trakt_scrobble", { id, kind, action, progress: percent(place.position, place.duration) })
      .catch((error) => log(`scrobble ${action} didn't reach Trakt: ${errorText(error)}`));
  };
  return {
    id,
    at(position: number, duration: number) {
      if (!Number.isFinite(position) || !(duration > 0)) return;
      place = { position, duration };
      if (waiting && !stopped) { waiting = false; send("start"); }
    },
    playing(playing: boolean) {
      if (stopped) return;
      const action = scrobbleAction(said, playing);
      if (!action) return;
      said = action;
      if (action === "start" && !place.duration) { waiting = true; return; }
      waiting = false;
      send(action);
    },
    stop() {
      if (stopped || said === null) return;
      stopped = true;
      if (place.duration) send("stop");
    },
  };
}
