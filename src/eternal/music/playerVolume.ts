// Core (1.4.0, Vonn's 1.3.0 tour): Core plays its music itself (files on this PC and YouTube Music inside
// Core), so in Windows' mixer it hides in the Core row. This is the player's own volume, for the Music row
// at the top of the Sound mixer and for L2/R2 on the Music card. It follows the source the Music card shows
// (Aster's ControlCenterMusic keeps it under the same storage key).
import { useEffect, useRef, useState } from "react";
import { isTauri } from "../../api";
import { setMusicVolume, useMusic } from "../../music";
import { observeRemoteVolume } from "../../musicPlayer";
import { youtubeMusicPlayer } from "../../youtubeMusic";

const SOURCE_KEY = "aster.controlCenter.musicSource";
export type MusicVolumeSource = "local" | "youtubeMusic";

export function musicCardSource(): MusicVolumeSource {
  try { return localStorage.getItem(SOURCE_KEY) === "youtubeMusic" ? "youtubeMusic" : "local"; }
  catch { return "local"; }
}

/** The player's volume (0–100) and a setter; null while YouTube Music hasn't answered or isn't open. */
export function useMusicPlayerVolume(on: boolean) {
  const [source, setSource] = useState<MusicVolumeSource>(musicCardSource);
  const local = useMusic((state) => state.volume);
  const [remote, setRemote] = useState<number | null>(null);
  const pending = useRef<{ timer: number; value: number } | undefined>(undefined);
  useEffect(() => {
    if (!on) return;
    const read = () => {
      const next = musicCardSource();
      setSource(next);
      if (next !== "youtubeMusic" || !isTauri || document.hidden || pending.current) return;
      void youtubeMusicPlayer().then((player) => {
        if (!pending.current) setRemote(player && Number.isFinite(player.volume) ? Math.round(player.volume * 100) : null);
      }, () => setRemote(null));
    };
    read();
    const timer = window.setInterval(read, 2000);
    const stop = observeRemoteVolume((provider, volume) => {
      if (provider === "youtubeMusic" && !pending.current) setRemote(Math.round(volume * 100));
    });
    return () => { window.clearInterval(timer); stop(); };
  }, [on]);
  useEffect(() => () => { if (pending.current) window.clearTimeout(pending.current.timer); }, []);
  const level = source === "local" ? Math.round(local) : remote;
  const set = (value: number) => {
    const next = Math.max(0, Math.min(100, Math.round(value)));
    if (source === "local") { setMusicVolume(next); return; }
    setRemote(next);
    if (pending.current) window.clearTimeout(pending.current.timer);
    // YouTube Music hears one change per pause, not one per step.
    pending.current = { value: next, timer: window.setTimeout(() => {
      const value = pending.current?.value ?? next;
      void youtubeMusicPlayer({ volume: value / 100 }).catch(() => {}).finally(() => { pending.current = undefined; });
    }, 120) };
  };
  return { source, level, set };
}
