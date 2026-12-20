// The picture-in-picture window's page (1.4.0, board T13Pip): the video in a small frame above the game.
// It takes no input (the window never takes the focus); Core's main window sends it commands and it reports
// where the video is every half second. A web video plays in a <video>; Streaming's film plays in its own mpv
// drawn under this transparent page, the way Core's main player is.
import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n";
import type { PipSource } from "./pipPlayer";
import "./media.css";

type Mpv = typeof import("tauri-plugin-libmpv-api");

export function PipWindow() {
  const [source, setSource] = useState<PipSource | null>(null);
  const [status, setStatus] = useState({ position: 0, duration: 0, playing: true });
  const video = useRef<HTMLVideoElement>(null);
  const mpv = useRef<Mpv | null>(null);
  const ended = useRef(false);

  // Ask Core for the video once listening.
  useEffect(() => {
    document.documentElement.classList.add("core-pip-window");
    let stop: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(async ({ listen, emitTo }) => {
      stop = await listen<PipSource>("core-pip-source", ({ payload }) => setSource((current) => current ?? payload));
      await emitTo("main", "core-pip-ready", null);
    });
    return () => stop?.();
  }, []);

  // mpv for Streaming's films.
  useEffect(() => {
    if (source?.kind !== "mpv") return;
    let alive = true;
    void (async () => {
      const api = await import("tauri-plugin-libmpv-api");
      if (!alive) return;
      await api.init({ initialOptions: { "keep-open": "yes", hwdec: "auto-safe", "force-window": "yes", osc: "no", "input-default-bindings": "no" }, observedProperties: [] });
      mpv.current = api;
      if (source.at > 0) await api.setProperty("start", String(Math.floor(source.at)));
      await api.command("loadfile", [source.url]);
    })().catch((error) => console.warn("[core] pip mpv", error));
    return () => { alive = false; const api = mpv.current; mpv.current = null; void api?.destroy().catch(() => {}); };
  }, [source]);

  const read = async (): Promise<{ position: number; duration: number; playing: boolean; ended: boolean }> => {
    const player = video.current;
    if (player) return { position: player.currentTime, duration: player.duration || 0, playing: !player.paused, ended: player.ended };
    const api = mpv.current;
    if (!api) return { ...status, ended: ended.current };
    const text = async (name: string) => { try { return await api.getProperty<string | null>(name, "string"); } catch { return null; } };
    const [position, duration, pause, eof] = await Promise.all([text("time-pos"), text("duration"), text("pause"), text("eof-reached")]);
    return { position: Number(position) || status.position, duration: Number(duration) || status.duration, playing: pause !== "yes", ended: eof === "yes" };
  };

  // Every half second, where it got to.
  useEffect(() => {
    if (!source) return;
    const timer = window.setInterval(() => void read().then(async (now) => {
      setStatus({ position: now.position, duration: now.duration, playing: now.playing });
      const { emitTo } = await import("@tauri-apps/api/event");
      await emitTo("main", "core-pip-report", now);
    }).catch(() => {}), 500);
    return () => window.clearInterval(timer);
  }, [source]); // eslint-disable-line react-hooks/exhaustive-deps

  // Commands from Core.
  useEffect(() => {
    let stop: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(async ({ listen, emitTo }) => {
      stop = await listen<{ cmd: string; by?: number }>("core-pip-command", async ({ payload }) => {
        const player = video.current;
        const api = mpv.current;
        if (payload.cmd === "play-pause") {
          if (player) { if (player.paused) void player.play().catch(() => {}); else player.pause(); }
          else if (api) await api.command("cycle", ["pause"]).catch(() => {});
        } else if (payload.cmd === "seek" && payload.by) {
          if (player) player.currentTime = Math.max(0, Math.min(player.duration || 0, player.currentTime + payload.by));
          else if (api) await api.command("seek", [payload.by, "relative"]).catch(() => {});
        } else if (payload.cmd === "stop") {
          const final = await read().catch(() => ({ ...status, ended: false }));
          if (player) player.pause();
          if (api) { mpv.current = null; await api.destroy().catch(() => {}); }
          await emitTo("main", "core-pip-final", final);
        }
      });
    });
    return () => stop?.();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!source) return <div className="core-pip" />;
  const progress = status.duration > 0 ? Math.min(100, status.position / status.duration * 100) : 0;
  return <div className={`core-pip${source.kind === "html" ? " is-html" : ""}${status.playing ? "" : " is-paused"}`} aria-label={t("Picture in picture")}>
    {source.kind === "html" && <video ref={video} src={source.url} autoPlay playsInline
      onLoadedMetadata={(event) => { if (source.at > 0) event.currentTarget.currentTime = source.at; }}
      onEnded={() => { ended.current = true; }} />}
    <span className="core-pip-chip">{source.title}</span>
    <span className="core-pip-bar" aria-hidden="true"><i style={{ width: `${progress}%` }} /></span>
  </div>;
}
