// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useState } from "react";
import { create } from "zustand";
import { activityProgress, downloadRate, trackActivityTransfer, type ActivityRow, type DownloadSample } from "./activityTransfers";
import { isTauri } from "./api";
import { errorText, t } from "./i18n";
import { gameById, toast, useStore } from "./store";
import { size, timeLeft } from "./util";

export type CompressionLevel = "light" | "balanced" | "strong";
/** What Windows is doing to a game's files (game_compression.rs). */
export type CompressionNews = {
  id: string; work: "pack" | "unpack"; state: "queued" | "running" | "paused" | "done" | "stopped" | "failed";
  done: number; total: number;
  /** Bytes the game no longer takes, up to now. */
  freed: number;
  /** After an update, by itself: its row is shown, its end isn't announced. */
  quiet: boolean;
  error?: string;
};
export type CompressionEstimate = { full: number; now: number; light: number; balanced: number; strong: number; directStorage: boolean };
export type CompressionStatus = {
  level: CompressionLevel | null; again: boolean; packed: boolean; partly: boolean;
  /** The work that was stopped halfway. */
  left: CompressionNews["work"] | null; before: number; after: number; job: CompressionNews | null;
};
export type CompressionJob = CompressionNews & { left?: number };

const EVENT = "aster:game-compression";
/** Bytes a second Windows gets through at each level, measured on an SSD: only for saying about how long it takes. */
const PACE: Record<CompressionLevel, number> = { light: 105e6, balanced: 100e6, strong: 54e6 };
export const compressionSeconds = (bytes: number, level: CompressionLevel) => bytes / PACE[level];
/** Under this share a game is said to be compressed already: what it would free isn't worth the work. */
export const worthCompressing = (estimate: CompressionEstimate) => estimate.full - estimate.strong >= estimate.full * .03;

export const workText = (news: CompressionNews) => t(news.work === "pack" ? "Compressing…" : "Restoring the files…");

const useJobs = create<{ jobs: Record<string, CompressionJob> }>(() => ({ jobs: {} }));
export const useCompressionJob = (id: string) => useJobs((state) => state.jobs[id]);

type Row = { transfer: ReturnType<typeof trackActivityTransfer>; started: number; sample?: DownloadSample; speed?: number };
const rows = new Map<string, Row>();

export const stopCompression = (id: string) => invoke<void>("game_compression_stop", { id })
  .catch((error) => toast(errorText(error), "warn", "system", id));

/** What a stop leaves, said before stopping. */
export const stopNote = (work: CompressionNews["work"]) => t(work === "pack"
  ? "The files already compressed stay compressed. You can pick up from here."
  : "The files already done stay as they are. You can pick up from here.");

function row(news: CompressionNews): Row {
  const known = rows.get(news.id);
  if (known) return known;
  const game = gameById(news.id);
  const job: ActivityRow = {
    id: `compress:${news.id}`, kind: "batch", state: "queued", title: game?.name ?? "", gameId: news.id, icon: "compress-game",
    open: () => useStore.setState({ detailsId: news.id, overlay: null }),
    action: { kind: "cancel", run: () => void stopCompression(news.id), confirmation: { title: t("Stop now?"), description: stopNote(news.work) } },
  };
  const made: Row = { transfer: trackActivityTransfer(job), started: performance.now() };
  rows.set(news.id, made);
  return made;
}

function hear(news: CompressionNews) {
  const over = news.state === "done" || news.state === "stopped" || news.state === "failed";
  if (over) {
    rows.get(news.id)?.transfer.finish();
    rows.delete(news.id);
    useJobs.setState(({ jobs }) => {
      const { [news.id]: _, ...others } = jobs;
      return { jobs: others };
    });
    const name = gameById(news.id)?.name ?? "";
    if (news.state === "failed") toast(t(news.work === "pack" ? "Couldn't compress {name}: {error}" : "Couldn't bring {name} back to full size: {error}",
      { name, error: errorText(news.error ?? "") }), "warn", "installs", news.id);
    else if (news.state === "done" && !news.quiet) toast(news.work === "pack"
      ? t("{name} compressed: {size} freed", { name, size: size(news.freed) }) : t("{name} is back to full size", { name }), "good", "installs", news.id);
    return;
  }
  const shown = row(news);
  const running = news.state === "running";
  // A pause says nothing of how fast the drive is.
  const sample = running ? { received: news.done, elapsedMs: performance.now() - shown.started } : undefined;
  const rate = sample && downloadRate(shown.sample, sample);
  if (rate) shown.speed = shown.speed ? shown.speed * .85 + rate * .15 : rate;
  shown.sample = sample;
  const left = running && shown.speed && news.done > 0 ? (news.total - news.done) / shown.speed : undefined;
  shown.transfer.update({
    state: news.state === "queued" || news.state === "paused" ? news.state : "running",
    progress: activityProgress(news.done, news.total, "bytes"), speed: running ? shown.speed : undefined,
    secondary: news.state === "queued" ? undefined : news.state === "paused" ? t("Paused while a game is running")
      : [workText(news), left !== undefined ? timeLeft(left) : ""].filter(Boolean).join(" · "),
  });
  useJobs.setState(({ jobs }) => ({ jobs: { ...jobs, [news.id]: { ...news, left } } }));
}

/** Follows the compressions under way for as long as Aster is open, whichever screen asked for them. */
export function followCompression(): () => void {
  if (!isTauri) {
    const listener = (event: Event) => hear((event as CustomEvent<CompressionNews>).detail);
    window.addEventListener(EVENT, listener);
    return () => window.removeEventListener(EVENT, listener);
  }
  const heard = new Set<string>();
  const event = listen<CompressionNews>(EVENT, ({ payload }) => { heard.add(payload.id); hear(payload); });
  // The page was loaded again meanwhile: what is under way is there already.
  void event.then(() => invoke<CompressionNews[]>("game_compression_jobs")).then((jobs) => {
    for (const job of jobs) if (!heard.has(job.id)) hear(job);
  }, () => {});
  return () => { void event.then((off) => off(), () => {}); };
}

// The last answers, so that opening Properties again shows them at once.
const statuses = new Map<string, CompressionStatus | null>();
const estimates = new Map<string, CompressionEstimate>();

/** A game's compression: undefined until it is known, null when it can't be compressed. */
export function useCompressionStatus(id: string, wanted: boolean) {
  const [answer, setAnswer] = useState<{ id: string; status: CompressionStatus | null } | undefined>();
  const working = !!useCompressionJob(id);
  const refresh = useCallback(async () => {
    const status = await invoke<CompressionStatus | null>("game_compression_status", { id }).catch(() => undefined);
    if (status === undefined) return;
    statuses.set(id, status);
    setAnswer({ id, status });
  }, [id]);
  useEffect(() => { if (wanted) void refresh(); }, [wanted, refresh, working]);
  return { status: answer?.id === id ? answer.status : statuses.get(id), refresh };
}

/** What the game takes and would take, read from pieces of its files; asked again when a work on it ends. */
export function useCompressionEstimate(id: string, wanted: boolean) {
  const [answer, setAnswer] = useState<{ id: string; estimate?: CompressionEstimate; error?: string }>();
  const working = !!useCompressionJob(id);
  useEffect(() => {
    if (!wanted || working) return;
    let active = true;
    void invoke<CompressionEstimate>("game_compression_estimate", { id }).then((estimate) => {
      estimates.set(id, estimate);
      if (active) setAnswer({ id, estimate });
    }, (error) => { if (active) setAnswer({ id, error: errorText(error) }); });
    return () => { active = false; };
  }, [id, wanted, working]);
  const now = answer?.id === id ? answer : undefined;
  return { estimate: now?.estimate ?? estimates.get(id), error: now?.error };
}

export const startCompression = (id: string, level: CompressionLevel, again: boolean) => invoke<void>("game_compression_start", { id, level, again });
export const undoCompression = (id: string) => invoke<void>("game_compression_undo", { id });
export const compressAgain = (id: string, on: boolean) => invoke<void>("game_compression_again", { id, on });
