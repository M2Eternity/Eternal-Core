// Full-screen now playing (Core 1.4.0, T14MusicAmbient): a small waveform under the title that moves with the
// music and doubles as the progress bar (the bright part is how far in you are). One hook in NowPlayingStage.tsx
// puts it in the track card; stage.css turns the card into dark smoked glass and quiets the clock. Aster mode
// leaves the stage as Aster has it.
import { useMemo } from "react";
import { useMusic } from "../../music";
import { musicTimeLabel } from "../../musicPlayer";
import { usePlayback } from "../../nowPlaying";
import { useCoreMarks } from "../shell/marks";
import "./stage.css";

const BARS = 50;

function heights(seed: string) {
  let state = 2166136261;
  for (const ch of seed) state = Math.imul(state ^ ch.charCodeAt(0), 16777619) >>> 0;
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2 ** 32; };
  return Array.from({ length: BARS }, (_, index) => {
    const x = index / (BARS - 1);
    const envelope = .35 + .65 * Math.abs(Math.sin(x * Math.PI * 2.3 + .6)) * (1 - .35 * Math.abs(x - .5));
    return { height: Math.max(.12, envelope * (.45 + random() * .55)), delay: random() * 1.4 };
  });
}

export function StageWave({ title }: { title?: string }) {
  const core = useCoreMarks();
  if (!core) return null;
  return <Wave title={title ?? ""} />;
}

function Wave({ title }: { title: string }) {
  const provider = useMusic((state) => state.stageProvider);
  const { elapsed, duration, playing } = usePlayback(provider);
  const bars = useMemo(() => heights(title), [title]);
  const played = duration > 0 ? Math.round(Math.min(1, elapsed / duration) * BARS) : 0;
  return <div className="core-np-wave" data-playing={playing || undefined} role="progressbar" aria-valuemin={0} aria-valuemax={Math.round(duration)}
    aria-valuenow={Math.round(elapsed)} aria-valuetext={`${musicTimeLabel(elapsed)} / ${musicTimeLabel(duration)}`}>
    <span className="core-np-time">{musicTimeLabel(elapsed)}</span>
    <span className="core-np-bars" aria-hidden="true">
      {bars.map((bar, index) => <i key={index} className={index < played ? "is-played" : undefined}
        style={{ height: `${Math.round(bar.height * 100)}%`, animationDelay: `-${bar.delay.toFixed(2)}s` }} />)}
    </span>
    <span className="core-np-time is-end">{duration ? musicTimeLabel(duration) : ""}</span>
  </div>;
}
