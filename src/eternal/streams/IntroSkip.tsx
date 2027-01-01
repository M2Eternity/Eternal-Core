// Core 4.1.0 (M35Skip): "Skip intro", over the Stremio player, in the look of YouTube's skip notice (yt_skip.js). Ask (the
// default): A skips, B leaves it; Auto: it has skipped, A goes back. The red line is the time left to answer. Both players
// draw it (MpvPlayback.tsx, CinemaPlayer.tsx, one line each). Rules: introRules.ts.
import { useEffect, useMemo, useRef, useState } from "react";
import { api, isTauri } from "../../api";
import { Glyph } from "../../components/Glyph";
import { useHints } from "../../components/Hints";
import { t } from "../../i18n";
import { Layer, useInput } from "../../input";
import { core } from "../coreApi";
import { sound } from "../../sound";
import { useEternal } from "../settings";
import { useReducedMotionSetting } from "../shell/marks";
import { mpvChapterList } from "../media/mpvRead";
import { nextUpPlan } from "./nextUpRules";
import type { UpNext } from "./NextEpisodeCard";
import { askFor, askTitle, doneTitle, landing, lengthWords, mergeParts, nextCardWins, NOTICE_S, partKey, partNow, partsFromChapters, partsFromDb, skipsAlone,
  type DbParts, type Part } from "./introRules";
import "./intro-skip.css";

const priority = Layer.page + 3; // above the player; the Next episode card never shows at the same time

/** The file's chapters one property at a time (mpv's plugin refuses the one-call read), and TheIntroDB for the rest. */
function useParts(id: string, duration: number, mpv: boolean, on: boolean): Part[] {
  const [own, setOwn] = useState<Part[] | null>(null);
  const [db, setDb] = useState<DbParts | null>(null);
  const known = duration > 300;
  useEffect(() => {
    setOwn(null);
    setDb(null);
    if (!on || !known) return;
    let alive = true;
    void (async () => {
      const chapters = mpv && isTauri ? await import("tauri-plugin-libmpv-api").then((plugin) => mpvChapterList((name, format) => plugin.getProperty<unknown>(name, format))).catch(() => []) : [];
      if (!alive) return;
      const marked = partsFromChapters(chapters, duration);
      setOwn(marked);
      const ask = askFor(id);
      // Nothing is asked when the file marks its own intro and credits.
      if (!ask || !isTauri || (marked.some((part) => part.kind === "intro") && marked.some((part) => part.kind === "credits"))) return;
      const answer = await core<DbParts | null>("intro_parts", { ...ask, durationMs: Math.round(duration * 1000) }).catch(() => null);
      if (alive && answer) setDb(answer);
    })();
    return () => { alive = false; };
  }, [id, known, mpv, on]); // eslint-disable-line react-hooks/exhaustive-deps -- the length settles once
  return useMemo(() => mergeParts(own ?? [], partsFromDb(db, duration)), [own, db, duration]);
}

export function IntroSkip({ id, elapsed, duration, ended, playing, blocked, mpv, runtime, upNext, credits, seek }: {
  id: string; elapsed: number; duration: number; ended: boolean; playing: boolean; blocked?: boolean; mpv?: boolean;
  /** The title's own length in seconds, where its page names one. */
  runtime?: number; upNext?: UpNext; credits?: number; seek: (time: number) => void;
}) {
  const mode = useEternal("introSkip");
  const reduced = useReducedMotionSetting();
  const parts = useParts(id, duration, !!mpv, mode !== "off");
  const answered = useRef(new Set<string>());
  const [notice, setNotice] = useState<{ part: Part; done: boolean; left: number } | null>(null);
  useEffect(() => { answered.current = new Set(); setNotice(null); }, [id]);

  const nextCard = nextCardWins(upNext, nextUpPlan({ elapsed, duration, ended, credits }).shown);
  const now = mode === "off" || nextCard || ended ? null : partNow(parts, elapsed, answered.current);
  const key = now && partKey(now);
  useEffect(() => {
    if (!now || blocked || !playing) return;
    answered.current.add(partKey(now));
    const alone = skipsAlone(mode, now, duration, runtime);
    void api.log("info", `[core:skip] ${now.kind} ${Math.round(now.start)} to ${Math.round(now.end)} s (${now.from === "chapters" ? "the file's chapters" : "TheIntroDB"}): ${alone ? "skipped" : "asked"}`);
    if (alone) seek(landing(now, duration));
    setNotice({ part: now, done: alone, left: NOTICE_S });
  }, [key, blocked, playing]); // eslint-disable-line react-hooks/exhaustive-deps

  // The time left, held by a pause; asked about a part that is over, it goes too.
  const shown = !!notice && !nextCard && !blocked;
  useEffect(() => {
    if (!notice || !playing || blocked) return;
    const timer = window.setInterval(() => setNotice((was) => was && (was.left <= 1 ? null : { ...was, left: was.left - 1 })), 1000);
    return () => window.clearInterval(timer);
  }, [notice?.part, notice?.done, playing, blocked]); // eslint-disable-line react-hooks/exhaustive-deps
  const over = !!notice && !notice.done && (elapsed >= notice.part.end - 1 || elapsed < notice.part.start - 1);
  useEffect(() => { if (over || nextCard) setNotice(null); }, [over, nextCard]);

  useInput((action, repeat) => {
    if (repeat || !notice) return "silent";
    if (action === "a") { seek(notice.done ? notice.part.start : landing(notice.part, duration)); sound.select(); setNotice(null); return; }
    if (action === "b") { setNotice(null); return; }
    return false;
  }, priority, shown);
  useHints(notice?.done ? [["a", "Go back"], ["b", "Close"]] : [["a", "Skip"], ["b", "Not now"]], priority, shown);

  if (!shown || !notice) return null;
  const length = lengthWords(notice.part.end - notice.part.start);
  return <aside className={`core-intro-skip${reduced ? " is-still" : ""}`} role="status" aria-live="polite">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4l10 8-10 8z" /><path d="M19 5v14" /></svg>
    <span className="core-intro-skip-words"><strong>{t(notice.done ? doneTitle(notice.part.kind) : askTitle(notice.part.kind))}</strong><small>{t(length.key, length.vars)}</small></span>
    <span className="core-intro-skip-keys"><span><Glyph b="a" />{t(notice.done ? "Go back" : "Skip")}</span>{!notice.done && <span className="is-quiet"><Glyph b="b" />{t("Not now")}</span>}</span>
    <i aria-hidden="true" style={{ transform: `scaleX(${Math.max(0, notice.left - 1) / NOTICE_S})` }} />
  </aside>;
}
