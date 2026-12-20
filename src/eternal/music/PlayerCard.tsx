// The player on Music › Home (Core 1.4.0, T14MusicPlayer): Aster's own player and controls, drawn as a deep
// charcoal smoked-glass card with a faint wash of the cover's colour and a crimson Play/Pause (core-music.css).
// It follows whichever is playing: YouTube Music or music on this PC.
import { useState } from "react";
import { useHints } from "../../components/Hints";
import { MusicPlayerSurface, type MusicPlayerFocusProps } from "../../components/MusicPlayerSurface";
import { MusicProviderPlayer } from "../../components/MusicProviderPlayer";
import { MusicQueueDialog } from "../../components/MusicQueueDialog";
import { t } from "../../i18n";
import { Layer, useInput } from "../../input";
import { openLocalMusicStage, openYouTubeMusicStage, selectQueuedTrack, setMusicVolume, skipTrack, toggleTrack, upcomingTrackIndices, useMusic } from "../../music";
import { nextMusicRepeat } from "../../musicPlayer";
import { useAlbumArtwork, usePlayback } from "../../nowPlaying";
import { sliderJump } from "../../rightStick";
import { sliderSound } from "../../sound";
import { useMusicFocus } from "./ui";

const PREFIX = "player:";

export function PlayerCard({ active }: { active: boolean }) {
  const { focused, focus } = useMusicFocus();
  const localTrack = useMusic((state) => state.queue[state.index]);
  const localPlaying = useMusic((state) => state.playing);
  const youtube = usePlayback("youtubeMusic", active);
  const youtubeFirst = !localTrack || (!!youtube.session?.title && (youtube.session.playing || !localPlaying));
  const sub = focused.startsWith(PREFIX) ? focused.slice(PREFIX.length) : "";
  const focusProps = (id: string): MusicPlayerFocusProps => ({ "data-cm": PREFIX + id, onFocus: () => focus(PREFIX + id) });
  return <div className="cm-player" data-source={youtubeFirst ? "youtubeMusic" : "local"}>
    {youtubeFirst
      ? <MusicProviderPlayer provider="youtubeMusic" session={youtube.session} focused={sub} active={active} focusProps={focusProps}
          onControl={youtube.control} onFullscreen={openYouTubeMusicStage} />
      : <LocalPlayer active={active} sub={sub} focusProps={focusProps} />}
  </div>;
}

function LocalPlayer({ active, sub, focusProps }: { active: boolean; sub: string; focusProps: (id: string) => MusicPlayerFocusProps }) {
  const track = useMusic((state) => state.queue[state.index]);
  const { playing, elapsed, duration, shuffle, repeat, volume, queue, index, error } = useMusic();
  const artwork = useAlbumArtwork(track, null, { tint: true });
  const [editingVolume, setEditingVolume] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const rounded = Math.round(volume);

  useInput((action) => {
    if (action === "a") return setEditingVolume((before) => !before);
    if (!editingVolume) return false;
    if (action === "b") return setEditingVolume(false);
    if (action === "left" || action === "right" || action === "lb" || action === "rb") {
      const next = sliderJump(action, rounded) ?? Math.min(100, Math.max(0, rounded + (action === "left" ? -1 : 1)));
      if (next !== rounded) { sliderSound(rounded, next); setMusicVolume(next); }
      return "silent";
    }
    if (action === "up" || action === "down") setEditingVolume(false);
    return false;
  }, Layer.view + 2, active && !queueOpen && sub === "volume");
  useHints(editingVolume ? [["dpad", "Volume", true], ["a", "Done"], ["b", "Done"]] : [["a", "Adjust"]], Layer.view + 2, active && !queueOpen && sub === "volume");

  const upcoming = upcomingTrackIndices(queue.length, index, shuffle).slice(0, 200);
  return <>
    <MusicPlayerSurface trackKey={track?.path} title={track?.title} artist={track?.artist} album={track?.album}
      error={error ? t("This file can't be played") : undefined}
      artwork={artwork} playing={playing} elapsed={elapsed} duration={duration} shuffle={shuffle} repeat={repeat} volume={rounded}
      selected={sub === "fullscreen" ? "stage" : sub} focusProps={(id) => focusProps(id === "stage" ? "fullscreen" : id)}
      actions={{
        previous: track ? () => skipTrack(-1) : undefined,
        play: track ? toggleTrack : undefined,
        next: track ? () => skipTrack(1) : undefined,
        shuffle: track ? () => useMusic.setState({ shuffle: !shuffle }) : undefined,
        repeat: track ? () => useMusic.setState({ repeat: nextMusicRepeat(repeat) }) : undefined,
        stage: track ? openLocalMusicStage : undefined,
        queue: track ? () => setQueueOpen(true) : undefined,
      }}
      onVolume={setMusicVolume} onVolumeBlur={() => setEditingVolume(false)} />
    {queueOpen && active && <MusicQueueDialog priority={Layer.modal + 1} source={t("On this PC")}
      items={upcoming.map((position) => ({ id: String(position), title: queue[position].title, subtitle: queue[position].artist, cover: queue[position].cover }))}
      select={(id) => selectQueuedTrack(Number(id))} close={() => setQueueOpen(false)} />}
  </>;
}
