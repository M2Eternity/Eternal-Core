// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { useIsPresent } from "motion/react";
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { compressAgain, compressionSeconds, startCompression, stopCompression, stopNote, undoCompression, useCompressionEstimate,
  useCompressionJob, useCompressionStatus, workText, worthCompressing, type CompressionLevel } from "../gameCompression";
import { useScrollFocus } from "../hooks";
import { errorText, locale, t } from "../i18n";
import { Layer, useInput } from "../input";
import { toast } from "../store";
import type { Game } from "../types";
import { playedTime, size } from "../util";
import { AsterProgress } from "./AsterProgress";
import { GameChoiceField } from "./GameChoiceField";
import { GameWorkspace } from "./GameWorkspace";
import { useHints } from "./Hints";
import { SetupScroll } from "./SetupScroll";
import "./game-compression.css";

// Tabler «arrows-minimize», «arrows-maximize», «gauge», «refresh», «circle-x» and «chevron-right».
const glyph = {
  compress: <path d="M5 9l4 0l0 -4M3 3l6 6M5 15l4 0l0 4M3 21l6 -6M19 9l-4 0l0 -4M15 9l6 -6M19 15l-4 0l0 4M15 15l6 6" />,
  restore: <path d="M16 4l4 0l0 4M14 10l6 -6M8 20l-4 0l0 -4M4 20l6 -6M16 20l4 0l0 -4M14 14l6 6M8 4l-4 0l0 4M4 4l6 6" />,
  level: <path d="M10 13a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M13.45 11.55l2.05 -2.05M6.4 20a9 9 0 1 1 11.2 0z" />,
  again: <path d="M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4" />,
  stop: <path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M10 10l4 4m0 -4l-4 4" />,
  go: <path d="M9 6l6 6l-6 6" />,
};
const Mark = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65"
  strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;

/** «51 GB»: a guess doesn't have decimals, but for a small game. */
export const roughly = (bytes: number) => bytes >= 10 * 1024 ** 3 ? t("{n} GB", { n: Math.round(bytes / 1024 ** 3).toLocaleString(locale()) }) : size(bytes);
const about = (bytes: number) => t("About {size}", { size: roughly(bytes) });
const LEVELS: { id: CompressionLevel; label: string }[] = [{ id: "light", label: "Lighter" }, { id: "balanced", label: "Recommended level" }, { id: "strong", label: "Strongest" }];

type Row = { id: string; label: string; icon: ReactNode; note?: string; checked?: boolean; run: () => void };

/** «Compress the game», opened from its Properties. The work goes on without this page: its row is in the RS menu. */
export function GameCompression({ game, onClose }: { game: Game; onClose: () => void }) {
  const present = useIsPresent();
  const job = useCompressionJob(game.id);
  const { status, refresh } = useCompressionStatus(game.id, present);
  const { estimate, error } = useCompressionEstimate(game.id, present);
  const [chosen, setChosen] = useState<CompressionLevel>();
  const [wanted, setWanted] = useState<boolean>();
  const [choosing, setChoosing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [focus, setFocus] = useState("");
  const [hovered, setHovered] = useState<string>();
  const list = useRef<HTMLDivElement>(null);
  const noteId = useId();
  const level = chosen ?? status?.level ?? "balanced";
  const again = wanted ?? status?.again ?? true;
  const started = !!status && (status.packed || status.partly);
  const useless = !!estimate && !started && !worthCompressing(estimate);
  const ask = async (act: () => Promise<void>) => {
    if (asking) return;
    setAsking(true);
    try {
      await act();
      await refresh();
    } catch (error) {
      toast(errorText(error), "warn", "system", game.id);
    } finally { setAsking(false); }
  };

  const compress: Row = { id: "compress", label: t(status?.left === "pack" && status.level === level ? "Continue" : "Compress"), icon: glyph.compress,
    run: () => void ask(() => startCompression(game.id, level, again)) };
  const restore: Row = { id: "restore", label: t("Bring back to full size"), icon: glyph.restore, run: () => void ask(() => undoCompression(game.id).then(() => setWanted(undefined))) };
  // What was stopped halfway is the first thing to take up again.
  const restoring = status?.left === "unpack";
  const rows: Row[] = job ? [{ id: "stop", label: t("Stop compressing"), icon: glyph.stop, note: stopNote(job.work), run: () => void ask(() => stopCompression(game.id)) }]
    : useless || !status ? []
    : [
      ...(restoring ? [restore] : []),
      ...(!status.packed || status.level !== level ? [compress] : []),
      { id: "level", label: t("Compression"), icon: glyph.level, note: t("The strongest frees more space, but takes longer and can make the game load more slowly."),
        run: () => setChoosing(true) },
      { id: "again", label: t("Compress again after updates"), icon: glyph.again, checked: again,
        note: t("Updates bring the files they change back to full size."),
        run: () => started ? void ask(() => compressAgain(game.id, !again).then(() => setWanted(!again))) : setWanted(!again) },
      ...(started && !restoring ? [restore] : []),
    ];
  if (job?.work === "unpack") rows[0].label = t("Stop");
  const index = Math.max(0, rows.findIndex((row) => row.id === focus));
  const current = rows[index]?.id;
  // The list belongs to a row that a work just started, or an answer just come, takes away.
  const listOpen = choosing && rows.some((row) => row.id === "level");
  useEffect(() => { if (choosing && !listOpen) setChoosing(false); }, [choosing, listOpen]);
  useScrollFocus(list, `compression:${current}`);
  const priority = Layer.modal - 1;
  useInput((action) => {
    if (action === "b" || action === "menu") return onClose();
    if (action === "a") return rows[index]?.run();
    if (action === "up" || action === "down") {
      const next = rows[index + (action === "up" ? -1 : 1)];
      return next ? setFocus(next.id) : "edge";
    }
    return ["left", "right"].includes(action) ? "edge" : "silent";
  }, priority, present && !listOpen);
  useHints(rows.length ? [["a", "Select"], ["b", "Back"]] : [["b", "Back"]], priority, present && !listOpen);

  const now = estimate?.now ?? game.sizeBytes ?? 0;
  const then = estimate?.[level];
  const facts: [string, string][] = job ? [
    ...(job.work === "pack" && job.total > 0 ? [[t("Space used before"), size(job.total)], [t("Freed so far"), size(job.freed)]] as [string, string][] : []),
    ...(job.left !== undefined ? [[t("Time remaining"), t("About {size}", { size: playedTime(Math.max(1, Math.round(job.left / 60))) })] as [string, string]] : []),
  ] : status?.packed ? [
    [t("Space used before"), size(status.before)], [t("Space used now"), size(status.after)],
  ] : [
    [t("Space used now"), size(now)],
    ...(then !== undefined && !useless ? [[t("After compression"), about(then)],
      [t("Duration"), t("About {size}", { size: playedTime(Math.max(1, Math.round(compressionSeconds(estimate!.full, level) / 60))) })]] as [string, string][] : []),
  ];
  const intro = job ? t("You can keep using Aster and even play: the compression pauses while a game is running and goes on by itself when you finish.")
    : useless ? t("This game's files are already compressed, so Windows wouldn't free any real space.")
    : status?.packed ? t("Windows keeps the game compressed and decompresses its files by itself while you play.")
    : t("Windows will shrink the game's files and decompress them by itself while you play. The game doesn't change, and you can go back whenever you like.");
  const share = job && job.total > 0 ? job.done / job.total : 0;
  const bar = job ? { value: job.total > 0 ? job.done : undefined, total: job.total,
      left: job.state === "queued" ? t("Queued") : job.state === "paused" ? t("Paused while a game is running") : !job.total ? workText(job) : new Intl.NumberFormat(locale(), { style: "percent" }).format(Math.floor(share * 100) / 100),
      right: job.total > 0 ? t("{done} of {total}", { done: size(job.done), total: size(job.total) }) : "" }
    : status?.packed ? { value: status.after, total: status.before, left: size(status.after), right: t("{size} freed", { size: size(status.before - status.after) }) }
    : useless || error ? undefined
    : estimate && then !== undefined ? { value: then, total: estimate.full, left: about(then), right: t("{size} more free", { size: roughly(estimate.full - then) }) }
    : { value: undefined, total: undefined, left: t("Calculating the space…"), right: "" };

  const shownNote = rows.find((row) => row.id === hovered)?.id ?? current;
  return <GameWorkspace game={game} title={t("Compress the game")} hero className="game-workspace-quick game-menu">
    <div className="game-properties">
      <div className="game-properties-side"><dl className="game-menu-facts">
        {facts.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
      </dl></div>
      <SetupScroll label={t("Compress the game")} className="game-menu-content" frameClassName="is-panel-list game-menu-scroll" viewportRef={list}>
        <div className="game-menu-layout is-properties">
          <div className="game-compression-intro">
            <p>{error && !job ? error : intro}</p>
            {estimate?.directStorage && !started && !job && !useless &&
              <p>{t("This game uses DirectStorage, which may load compressed files more slowly. Compressing it isn't recommended.")}</p>}
            {bar && <div>
              <AsterProgress label={t("Compress the game")} value={bar.value} total={bar.total} />
              <div className="game-compression-figures"><span>{bar.left}</span><span>{bar.right}</span></div>
            </div>}
          </div>
          <div className="game-menu-items">
            {rows.map((row) => {
              const note = row.note && <div className={`game-property-note${shownNote === row.id ? " is-shown" : ""}`}>
                <p id={`${noteId}-${row.id}`} role="note" className="setting-sub">{row.note}</p>
              </div>;
              if (row.id === "level") return <Fragment key={row.id}><GameChoiceField id={row.id} label={row.label} icon={<Mark>{row.icon}</Mark>}
                value={level} options={LEVELS.map(({ id, label }) => ({ id, label: t(label) }))} selected={current === row.id} open={listOpen && present}
                onOpen={() => setChoosing(true)} onClose={() => setChoosing(false)} onSelect={() => setFocus(row.id)}
                onChoose={(next) => setChosen(next as CompressionLevel)} />{note}</Fragment>;
              const toggle = row.checked !== undefined;
              return <Fragment key={row.id}><button type="button" data-game-menu-action={row.id} disabled={asking}
                role={toggle ? "switch" : undefined} aria-checked={row.checked} aria-describedby={row.note ? `${noteId}-${row.id}` : undefined}
                onMouseEnter={() => setHovered(row.id)} onMouseLeave={() => setHovered((id) => id === row.id ? undefined : id)}
                className={`setting${toggle ? " game-property-toggle" : ""}${current === row.id ? " is-focused" : ""}`} onFocus={() => setFocus(row.id)}
                onClick={() => { setFocus(row.id); row.run(); }}>
                <span className="game-menu-mark"><Mark>{row.icon}</Mark></span>
                <span className="setting-label">{row.label}</span>
                {toggle ? <span aria-hidden="true" className={`switch${row.checked ? " on" : ""}`}><span /></span>
                  : <span className="game-property-end"><Mark>{glyph.go}</Mark></span>}
              </button>{note}</Fragment>;
            })}
          </div>
        </div>
      </SetupScroll>
    </div>
  </GameWorkspace>;
}
