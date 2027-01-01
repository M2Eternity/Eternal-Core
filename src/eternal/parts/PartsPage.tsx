// Core 4.1.0 (drawing 120, M41Parts; motion M41Motion4): Settings › System › Windows parts, and the question before a game that
// needs one. One row a part, in everyday words; the panel says who makes it, how big it is and which of his games asked. Nothing
// installs without A on Install and then Windows' own prompt. Install, Windows' prompt, the three ticks and what went wrong are
// one card, on the page and before a game alike.
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../../i18n";
import { Layer, useInput } from "../../input";
import { pagePopupHost } from "../../surface";
import { adultGames, coveredTitle, isCovered } from "../adult/adult";
import { meaningOf } from "../controls/map";
import { CURVE, fillStyle, SEC } from "../look/motion";
import { useReducedMotionSetting } from "../shell/marks";
import { Starfield } from "../Starfield";
import { closePartsPage, installParts, refreshParts, rememberAnyway, useParts, type Installed } from "./parts";
import { canInstall, coverNames, gamesLine, megabytes, STANDING, steps, trouble, wordsOf, type Part } from "./partsRules.ts";
import "./parts.css";

const ICON = {
  parts: <><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /><path d="M16.5 4v7M13 7.5h7M4 16.5h7" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />, get: <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />, back: <path d="M8 6L4 10l4 4M4 10h10a5.5 5.5 0 0 1 0 11h-3" />,
  person: <><circle cx="12" cy="8" r="4" /><path d="M5 20a7 7 0 0 1 14 0" /></>, warn: <><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17v.01" /></>,
};
const Icon = ({ of }: { of: keyof typeof ICON }) => <svg viewBox="0 0 24 24" aria-hidden="true">{ICON[of]}</svg>;

/** CoreViews mounts it once. */
export function PartsLayer() {
  const open = useParts((state) => state.open);
  const asked = useParts((state) => state.asked);
  return <>
    <AnimatePresence>{open && <PartsPage key="parts" />}</AnimatePresence>
    <AnimatePresence>{asked && <PartsCard key="ask" parts={asked.parts} game={asked.game} from={asked.from}
      onEnd={(how) => { if (how === "anyway") rememberAnyway(asked.id, asked.parts); asked.answer(how !== "no"); }} />}</AnimatePresence>
  </>;
}

function PartsPage() {
  const parts = useParts((state) => state.parts);
  const reduced = useReducedMotionSetting();
  const [focus, setFocus] = useState(0);
  const [panel, setPanel] = useState<null | 0 | 1>(null);
  const [card, setCard] = useState<Part | null>(null);
  const rows = parts ?? [];
  const at = Math.min(focus, Math.max(0, rows.length - 1));
  const part = rows[at];
  const may = !!part && canInstall(part);
  useEffect(() => { void refreshParts(); }, []);

  useInput((action) => {
    const meaning = meaningOf(action, "tap", "item");
    if (panel !== null) {
      if (meaning === "back" || meaning === "select" && panel === 1) { setPanel(null); return; }
      if (action === "left" || action === "right") { const next = action === "right" ? 1 : 0; if (next === panel) { if (action === "left") { setPanel(null); return; } return "edge"; } setPanel(next); return; }
      if (meaning === "select") { setPanel(null); setCard(part); return; }
      return "silent";
    }
    if (action === "up" || action === "down") { const next = at + (action === "up" ? -1 : 1); if (next < 0 || next >= rows.length) return "edge"; setFocus(next); return; }
    if (meaning === "back") { closePartsPage(); return; }
    if (meaning === "select" || action === "right") { if (!may) return action === "right" ? "edge" : "silent"; setPanel(0); return; }
    return "silent";
  }, Layer.modal + 1, !card);

  const words = part && wordsOf(part.id);
  const coveredNames = new Set(adultGames().map(({ game }) => game).filter(isCovered).map((game) => game.name));
  return createPortal(<motion.div className={`core-parts${reduced ? " is-still" : ""}`} role="dialog" aria-label={t("Windows parts")}
    initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: SEC.base, ease: CURVE.out }}>
    <Starfield density="sparse" backdrop="#000000" className="core-parts-sky" paused={reduced} />
    <header className="core-parts-head">
      <span>{t("Settings")} › {t("System")}</span><h1>{t("Windows parts")}</h1>
      <p>{t("Small pieces from Microsoft and others that games expect to find. Core checks, and you decide.")}</p>
    </header>
    <div className="core-parts-list" role="list">
      {!parts && <p className="core-parts-wait">{t("Looking at what your games ask for…")}</p>}
      {rows.map((row, index) => <div key={row.id} role="listitem" className={`core-parts-row${index === at ? panel === null ? " is-focused" : " is-open" : ""}`}>
        <Icon of={row.standing === "inPlace" ? "check" : "parts"} />
        <span className="core-parts-text"><b>{t(wordsOf(row.id).name)}</b><small>{t(wordsOf(row.id).about)}</small></span>
        <span className={`core-parts-state is-${row.standing}`}>{t(STANDING[row.standing])}</span>
        {canInstall(row) ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg> : <i />}
      </div>)}
    </div>
    {part && words && <motion.aside key={part.id} className="core-parts-panel" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: SEC.fast }}>
      <h2>{t(words.name)}</h2>
      <dl>
        <dt>{t("From")}</dt><dd>{t(words.from)}</dd>
        {part.packages.length > 0 && <><dt>{t("Size")}</dt><dd>{megabytes(part.bytes) || t("Already in Windows, switched off")}</dd></>}
        <dt>{t("Needed by")}</dt><dd>{gamesLine(coverNames(part.games, coveredNames, coveredTitle()), t)}</dd>
        <dt>{t("Checked")}</dt><dd className={part.standing === "inPlace" ? "is-good" : ""}>{part.standing === "inPlace" ? t("In place") : part.standing === "restart" ? t("Ready after a restart") : part.bytes ? t("Against the maker's own file, before it runs") : t("By Windows itself")}</dd>
      </dl>
      {may && <div className="core-parts-buttons">
        <button type="button" tabIndex={-1} className={`is-first${panel === 0 ? " is-focused" : ""}`} onClick={() => setCard(part)}><Icon of="get" />{part.standing === "update" ? t("Update") : t("Install")}</button>
        <button type="button" tabIndex={-1} className={panel === 1 ? "is-focused" : ""} onClick={() => setPanel(null)}>{t("Not now")}</button>
      </div>}
    </motion.aside>}
    <AnimatePresence>{card && <PartsCard key="card" parts={[card]} from={null} onEnd={() => setCard(null)} />}</AnimatePresence>
  </motion.div>, pagePopupHost());
}

type End = "yes" | "anyway" | "no";
/** `game`: asked before it starts; without one the card goes straight to installing (he pressed Install on the page). */
function PartsCard({ parts, game, from, onEnd }: { parts: Part[]; game?: string; from: { x: number; y: number } | null; onEnd: (how: End) => void }) {
  const reduced = useReducedMotionSetting();
  const progress = useParts((state) => state.installing?.progress ?? null);
  const [stage, setStage] = useState<"ask" | "work" | "done" | "trouble">(game ? "ask" : "work");
  const [result, setResult] = useState<Installed | null>(null);
  const [focus, setFocus] = useState(0);
  const one = parts.length === 1;
  const names = parts.map((part) => t(wordsOf(part.id).name)).join(", ");
  const makers = [...new Set(parts.map((part) => t(wordsOf(part.id).from)))].join(", ");
  const size = megabytes(parts.reduce((sum, part) => sum + part.bytes, 0));

  // B while it works: he isn't held here (an installer can take minutes). It goes on by itself, and the game doesn't start.
  const left = useRef(false);
  useEffect(() => { left.current = false; return () => { left.current = true; }; }, []);
  const install = () => {
    setStage("work"); setFocus(0);
    void installParts(parts).then((answer) => {
      if (left.current) return;
      setResult(answer);
      if (answer.canceled) { onEnd("no"); return; }
      if (!answer.ok) { setStage("trouble"); return; }
      setStage("done");
      // The last tick is seen before the game starts; a part that waits for a restart asks first.
      if (!(answer.restart && game)) window.setTimeout(() => { if (!left.current) onEnd("yes"); }, answer.restart ? 3500 : 900);
    });
  };
  useEffect(() => { if (!game) install(); }, []);

  const wrong = stage === "trouble" ? trouble(result?.why ?? null, makers, t) : null;
  const choices: { label: string; icon?: keyof typeof ICON; run: () => void }[] =
    stage === "ask" ? [{ label: t("Install and play"), icon: "get", run: install }, { label: t("Play anyway"), run: () => onEnd("anyway") }]
    : stage === "trouble" ? [{ label: t("Try again"), icon: "back", run: install }, { label: game ? t("Play anyway") : t("Leave it"), run: () => onEnd(game ? "yes" : "no") }]
    : stage === "done" && result?.restart && game ? [{ label: t("Play anyway"), run: () => onEnd("yes") }, { label: t("Not now"), run: () => onEnd("no") }] : [];

  useInput((action, repeat) => {
    if (action === "left" || action === "right") { const next = Math.max(0, Math.min(choices.length - 1, focus + (action === "right" ? 1 : -1))); if (next === focus || !choices.length) return "edge"; setFocus(next); return; }
    if (action === "a") { if (repeat) return "silent"; choices[focus]?.run(); return choices.length ? undefined : "silent"; }
    if (action === "b") { left.current = true; onEnd("no"); return; }
    return "silent";
  }, Layer.modal + 8);

  const consent = stage === "work" && (!progress || progress.phase === "consent");
  // It grows out of the button he pressed.
  const start = reduced || !from ? { opacity: 0, x: 0, y: reduced ? 0 : 16, scale: 1 } : { opacity: 0, x: from.x - window.innerWidth / 2, y: from.y - window.innerHeight / 2, scale: 0.3 };
  return createPortal(<motion.div className="core-parts-scrim" role="dialog" aria-modal="true" aria-label={game ? t("{game} needs one more part", { game }) : names}
    initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: SEC.base }}>
    <motion.section className="core-parts-card" initial={start} animate={{ opacity: 1, x: 0, y: 0, scale: 1 }} transition={{ duration: SEC.move, ease: CURVE.out }}>
      {stage === "ask" && <><h2><Icon of="parts" />{one ? t("{game} needs one more part", { game: game! }) : t("{game} needs {n} more parts", { game: game!, n: parts.length })}</h2>
        <p>{size ? t("{part}. {size}, from {maker}.", { part: names, size, maker: makers }) : t("{part}, from {maker}.", { part: names, maker: makers })}</p></>}
      {consent && <><h2><Icon of="person" />{t("Windows asks you too")}</h2><p>{t("Its own prompt comes up next. Press Yes there. If the controller can't reach it, a mouse or your phone's keyboard can.")}</p></>}
      {(stage === "done" || stage === "work" && !consent) && <><h2><Icon of={stage === "done" ? "check" : "parts"} />{names}</h2>
        <p>{stage === "done" && result?.restart ? t("It's in, and works after the next restart of the PC.") : t("From {maker}", { maker: makers })}</p>
        <ol className="core-parts-steps">{steps(progress, stage === "done").map((step) => <li key={step.id} className={`is-${step.state}`}><span><Icon of="check" /></span>{t(step.label)}</li>)}</ol>
        <span className="core-parts-bar"><i style={fillStyle(stage === "done" ? 1 : progress?.phase === "download" && progress.size ? 0.7 * progress.received / progress.size : progress?.phase === "install" ? 0.7 + 0.25 * Math.max(0, progress.index - 0.5) / Math.max(1, progress.count) : 0)} /></span></>}
      {wrong && <><h2><Icon of="warn" />{wrong.title}</h2><p>{wrong.body}</p></>}
      {choices.length > 0 && <div className="core-parts-buttons">{choices.map((choice, index) => <button key={choice.label} type="button" tabIndex={-1} className={`${index === 0 ? "is-first" : ""}${index === focus ? " is-focused" : ""}`}
        onMouseEnter={() => setFocus(index)} onClick={choice.run}>{choice.icon && <Icon of={choice.icon} />}{choice.label}</button>)}</div>}
    </motion.section>
  </motion.div>, pagePopupHost());
}
