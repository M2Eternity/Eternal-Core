// Core's Activities panel (approved 19 Dec 2026): Aster's own panel, updated. It opens from the Core logo at
// the top left (and R3), not from a pill. One list, no headings: pending downloads (games, RomM, Stremio:
// everything Aster's activity transfers track) pinned at the top; below them game updates and notices mixed,
// newest first. Update rows show only the update icon; Y updates them all (in the footer hints).
// Aster's panel (components/Activities.tsx) comes back with Aster mode.
// 1.3.0 (Activities.dc.html): a panel down the left side, under the logo, from the top bar to the hints, so
// nothing hangs over the page. X clears the notice it's on; holding X clears every notice, with a crimson
// ring filling (hold.tsx). Downloads and updates stay: they leave by themselves.
// 1.4.0 (T13Activities, T13Hold): Activities drops down from the time and date on R3, as an extension of the
// clock, full height under the top bar: downloads pinned on top, then updates, then notices. The time turns
// crimson while there are unseen notices and slowly pulses for important ones (a failed install, a Core
// update); the logo no longer flares for them. A opens the game or app on any row; Y updates the update it's
// on, holding Y updates them all; X clears one, holding X clears all. The footer shows each button once: while
// one is held a ring fills round it in the footer and its words open out ("Hold to clear all", then "All
// cleared"). The logo still opens it too.
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { activityOriginVersion, subscribeActivityOrigins, takeActivityOrigin } from "../../activityFlights";
import { useActivityRows, type ActivityRow } from "../../activityRows";
import { openAsterUpdates } from "../../asterUpdate";
import { ActivityArt, ActivityTitle, FlyingActivity, LAUNCHER_HINT, type Flight } from "../../components/Activities";
import { ActionConfirmation } from "../../components/ActionConfirmation";
import { AsterIcon } from "../../components/AsterIcon";
import { AsterProgress } from "../../components/AsterProgress";
import { SourceIcon } from "../../components/Glyph";
import { useHints, type Hint } from "../../components/Hints";
import { Img } from "../../components/Img";
import { NoticeIcon } from "../../components/NotificationHistory";
import { SetupScroll } from "../../components/SetupScroll";
import { useScrollFocus } from "../../hooks";
import { errorText, language, t } from "../../i18n";
import { Layer, useInput } from "../../input";
import { clearNotificationHistory, noticeCategoryText, noticeText, removeNotification, useNotifications, type Notice } from "../../notifications";
import { sound } from "../../sound";
import { gameById, openGameDetails, startSteamUpdates, startStoreUpdate, toast, useStore } from "../../store";
import { useStoreUpdates, type StoreUpdate } from "../../storeUpdates";
import { SOURCE_NAME, speedText } from "../../util";
import { dateText, timeText } from "../../clock";
import { useCoreActivitiesToggle } from "./CoreBrand";
import { HoldRing, usePressHold, type HoldState } from "../hold";
import { agoText, collapseNotices, coreKeptNotice } from "./notices";
import { coreNoticeAction, runCoreNotice } from "../storefront/afterBuy";
import "./core-activities.css";

const priority = Layer.overlay + 2;
const ease = [0.2, 0.78, 0.26, 1] as const;
const NOTICE_LIMIT = 40;
/** Holding X this long clears every notice; holding Y as long updates everything. */
const CLEAR_ALL_MS = 1200;
/** How long the footer says what a hold did ("All cleared", "Updating all"). */
const DONE_WORDS_MS = 1400;
/** Notices that stand for an update (Core's own, the Steam client, the Radeon driver): holding X keeps them. */
const updateNotice = (notice: Notice) => notice.media?.open === "aster-update" || coreKeptNotice(notice);
const stateLabels = {
  queued: "Queued", running: "In progress", processing: "In progress", paused: "Paused", stopping: "Canceling…",
};

type Entry =
  | { kind: "activity"; id: string; row: ActivityRow }
  | { kind: "update"; id: string; game: StoreUpdate; at: number }
  | { kind: "notice"; id: string; notice: Notice; count: number; ids: string[]; at: number };
type Timed = Extract<Entry, { at: number }>;

// When each update was first seen: the list orders updates and notices by time, and Aster keeps none for updates.
const SEEN_KEY = "core.activityUpdatesSeen";
const SEEN_NOTICES_KEY = "core.activityNoticesSeen";
function readSeen(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}") ?? {}; } catch { return {}; }
}
let updatesSeen = readSeen();
function updateSeenAt(updates: StoreUpdate[]) {
  const now = Date.now();
  let changed = false;
  const next: Record<string, number> = {};
  for (const update of updates) {
    next[update.id] = updatesSeen[update.id] ?? now;
    if (!updatesSeen[update.id]) changed = true;
  }
  if (changed || Object.keys(updatesSeen).length !== updates.length) {
    updatesSeen = next;
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(next)); } catch { /* the session keeps them */ }
  }
  return updatesSeen;
}
/** Notices up to this time have been seen in the panel (the first time, everything already there counts). */
function noticesSeenUntil() {
  return Number(localStorage.getItem(SEEN_NOTICES_KEY)) || (useNotifications.getState().history[0]?.at ?? 0);
}

/** Important enough for the clock to pulse: a failed install or download, and Core's own update. */
const importantNotice = (notice: Notice) => notice.media?.open === "aster-update"
  || (notice.category === "installs" && notice.tone === "warn");

/** The time turns crimson for unseen notices and pulses for important ones (theme of the top bar's clock). */
function useClockState(state: "unseen" | "important" | null) {
  useEffect(() => {
    const root = document.documentElement;
    if (state) root.setAttribute("data-core-clock", state);
    else root.removeAttribute("data-core-clock");
  }, [state]);
  useEffect(() => () => document.documentElement.removeAttribute("data-core-clock"), []);
}

/** The panel's own clock, as the top bar shows it (Aster's clock settings), bigger. */
function PanelClock() {
  const [now, setNow] = useState(() => new Date());
  const timeFormat = useStore((s) => s.settings?.aster?.timeFormat);
  const dateFormat = useStore((s) => s.settings?.aster?.dateFormat);
  const locale = useStore((s) => s.settings?.language || undefined);
  useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), 5000); return () => window.clearInterval(timer); }, []);
  return <span className="core-activity-clock">
    <time className="core-activity-time" dateTime={now.toISOString()}>{timeText(now, timeFormat)}</time>
    <time className="core-activity-date" dateTime={dateText(now, "iso")}>{dateText(now, dateFormat, locale)}</time>
  </span>;
}

/** The ring that fills round a footer hint's button while it's held, drawn into the footer's own hint. */
function FooterHoldRing({ action, state }: { action: "x" | "y"; state: HoldState }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!state.holding) { setTarget(null); return; }
    const hint = [...document.querySelectorAll<HTMLElement>(`.hintbar .hint[data-hint-action="${action}"]`)].at(-1);
    const glyph = hint?.querySelector<HTMLElement>(".glyph") ?? hint?.firstElementChild as HTMLElement | null;
    if (!hint || !glyph) return;
    const host = document.createElement("span");
    host.className = "core-hint-hold";
    const place = () => {
      const a = hint.getBoundingClientRect(), b = glyph.getBoundingClientRect();
      const side = Math.max(b.width, b.height) * 1.5;
      host.style.left = `${b.left - a.left + b.width / 2 - side / 2}px`;
      host.style.top = `${b.top - a.top + b.height / 2 - side / 2}px`;
      host.style.width = host.style.height = `${side}px`;
    };
    place();
    hint.classList.add("core-hint-held");
    hint.append(host);
    setTarget(host);
    return () => { host.remove(); hint.classList.remove("core-hint-held"); };
  }, [action, state.holding]);
  return target ? createPortal(<HoldRing state={state} />, target) : null;
}

function PinnedRow({ row }: { row: ActivityRow }) {
  return <>
    <ActivityArt item={row} />
    <span className="activity-row-information">
      <span className="activity-row-heading"><ActivityTitle title={row.title} />
        <span className="activity-speed core-activity-pinned">
          <svg viewBox="0 0 24 24" role="img" aria-label={t("Pinned")}><path d="M12 17v5M9 3h6l-1 6 4 4H6l4-4z" /></svg>
          {row.speed ? speedText(row.speed) : row.state === "queued" ? t("Next") : null}
        </span>
      </span>
      {row.download ? <span className="activity-row-heading activity-row-detail">
        <ActivityTitle title={row.download.title} />
        {!!row.download.speed && <span className="activity-speed">{speedText(row.download.speed)}</span>}
      </span> : <span className="activity-row-detail">{row.secondary ?? t(stateLabels[row.state])}</span>}
      {row.state === "queued" && !row.progress
        ? <span className="activity-no-progress" aria-hidden="true" />
        : <AsterProgress label={row.title} value={row.progress?.done} total={row.progress?.total} />}
    </span>
  </>;
}

function UpdateRow({ game }: { game: StoreUpdate }) {
  const storeIcon = <SourceIcon source={game.source} />;
  const when = game.scheduledAt ? ` · ${t("Steam scheduled it for {date}", { date: new Intl.DateTimeFormat(language(),
    { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(game.scheduledAt * 1000) })}` : "";
  const hint = !game.actionable && LAUNCHER_HINT[game.source] ? ` · ${t(LAUNCHER_HINT[game.source]!)}` : "";
  return <>
    <span className="activity-art" aria-hidden="true">{game.coverUrl
      ? <Img className="activity-art-image" srcs={[game.coverUrl]} fallback={storeIcon} edge={160} cacheLocalCover decodeBeforeReveal /> : storeIcon}
    </span>
    <span className="activity-row-information">
      <ActivityTitle title={game.title} />
      <span className="activity-row-detail">{SOURCE_NAME[game.source]}{when}{hint}</span>
    </span>
    {game.actionable && <span className="core-activity-update" role="img" aria-label={t("Update")}><AsterIcon name="libraryRefresh" /></span>}
  </>;
}

/** A section's small heading (Downloads, Updates, Notices); not a stop for the D-pad. */
function Section({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return <div className="core-activity-section" role="presentation"><span>{children}</span>{aside && <span className="core-activity-section-aside">{aside}</span>}</div>;
}

function NoticeRow({ notice, count, fresh }: { notice: Notice; count: number; fresh: boolean }) {
  const detail = notice.media?.detail && notice.media.detail !== noticeText(notice) ? notice.media.detail : noticeCategoryText(notice);
  return <>
    <span className="activity-art core-activity-notice-art" aria-hidden="true"><NoticeIcon notice={notice} /></span>
    <span className="activity-row-information">
      <ActivityTitle title={noticeText(notice)} />
      <span className="activity-row-detail">{detail} · {agoText(notice.at)}{count > 1 ? ` · ${t("{n} times", { n: count })}` : ""}</span>
    </span>
    {fresh && <span className="core-activity-new" role="img" aria-label={t("New")} />}
  </>;
}

export function CoreActivities({ active }: { active: boolean }) {
  const rows = useActivityRows();
  const updates = useStoreUpdates(active);
  const installs = useStore((state) => state.installs);
  const history = useNotifications((state) => state.history);
  const presses = useCoreActivitiesToggle((state) => state.presses);
  const version = useSyncExternalStore(subscribeActivityOrigins, activityOriginVersion);
  const reduced = useReducedMotion();
  const [opened, setOpened] = useState(false);
  const [focused, setFocused] = useState<string>();
  const [confirmation, setConfirmation] = useState<string>();
  const [flights, setFlights] = useState<Flight[]>([]);
  const [seenUntil, setSeenUntil] = useState(noticesSeenUntil);
  const panel = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const previousIndex = useRef(0);
  const sequence = useRef(0);
  const lastPresses = useRef(presses);
  const id = useId();

  // Updates already running show as pinned transfers, not as updates waiting.
  const updating = new Set(rows.filter((row) => {
    if (row.kind !== "install" || !row.gameId) return false;
    const game = gameById(row.gameId);
    return !!installs[row.gameId]?.update || !!game?.installed && (game.source === "steam" || game.source === "xbox");
  }).map((row) => row.gameId));
  const waiting = updates.filter((game) => !updating.has(game.id));
  const actionable = waiting.filter((game) => game.actionable);
  const seen = updateSeenAt(updates);
  // 1.4.0: downloads pinned on top, then updates, then notices, each newest first.
  const updateEntries: Timed[] = waiting.map((game): Timed => ({ kind: "update", id: `update:${game.id}`, game, at: seen[game.id] ?? Date.now() }))
    .sort((a, b) => b.at - a.at);
  const noticeEntries: Timed[] = collapseNotices(history.slice(0, NOTICE_LIMIT * 2)).slice(0, NOTICE_LIMIT)
    .map(({ notice, count, ids }): Timed => ({ kind: "notice", id: `notice:${notice.id}`, notice, count, ids, at: notice.at }));
  const mixed: Timed[] = [...updateEntries, ...noticeEntries];
  const pinned: Entry[] = rows.map((row) => ({ kind: "activity", id: row.id, row }));
  const entries = [...pinned, ...mixed];
  const unseen = history.filter((notice) => notice.at > seenUntil);
  useClockState(unseen.some(importantNotice) ? "important" : unseen.length ? "unseen" : null);
  const currentIndex = entries.findIndex((entry) => entry.id === focused);
  const selectedIndex = currentIndex < 0 ? Math.min(previousIndex.current, entries.length - 1) : currentIndex;
  const selected = entries[selectedIndex];
  const selectedActivity = selected?.kind === "activity" ? selected.row : undefined;
  const pending = rows.find((row) => row.id === confirmation);
  const canCancel = selectedActivity?.action?.kind === "cancel";
  const label = t("Activities");
  const hasItems = entries.length > 0;

  const close = () => {
    if (opened) sound.activitiesClose();
    setOpened(false);
    setConfirmation(undefined);
  };
  const toggle = () => {
    if (opened) close();
    else if (active && hasItems) { sound.activitiesOpen(); setFocused(undefined); previousIndex.current = 0; setOpened(true); }
  };
  // The logo was pressed.
  useEffect(() => {
    if (presses === lastPresses.current) return;
    lastPresses.current = presses;
    toggle();
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // Opening marks every notice as seen once the panel closes again (the dot shows while it's open).
  useEffect(() => {
    if (opened) return;
    const latest = history[0]?.at ?? 0;
    if (latest > seenUntil) {
      setSeenUntil(latest);
      try { localStorage.setItem(SEEN_NOTICES_KEY, String(latest)); } catch { /* the session keeps it */ }
    }
  }, [opened]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!active && opened) { setOpened(false); setConfirmation(undefined); }
  }, [active, opened]);
  useEffect(() => {
    if (opened && !hasItems) close();
  }, [opened, hasItems]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (confirmation && !pending) setConfirmation(undefined);
  }, [confirmation, pending]);

  // 1.4.0: the panel drops down from the clock at the top right, full height under the top bar to just above the
  // hints, its own clock where the top bar's is. Measured, so a bigger clock or top bar moves it with them.
  useLayoutEffect(() => {
    if (!opened) return;
    const place = () => {
      const box = panel.current;
      if (!box) return;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const clock = document.querySelector<HTMLElement>(".topbar .topbar-clock")?.getBoundingClientRect();
      const hints = [...document.querySelectorAll<HTMLElement>(".hintbar")].map((line) => line.getBoundingClientRect())
        .filter((rect) => rect.height > 0 && rect.top > window.innerHeight / 2).sort((a, b) => a.top - b.top)[0];
      const right = clock?.width ? Math.max(8, window.innerWidth - clock.right - 1.5 * rem) : 3 * rem;
      const top = clock?.height ? Math.max(8, clock.top - 1.25 * rem) : .5 * rem;
      const bottom = hints ? window.innerHeight - hints.top + 1.375 * rem : 6.25 * rem;
      box.style.setProperty("--core-activity-right", `${right}px`);
      box.style.setProperty("--core-activity-top", `${top}px`);
      box.style.setProperty("--core-activity-bottom", `${Math.max(8, bottom)}px`);
      box.style.setProperty("--core-activity-clock-height", `${clock?.height ? clock.height + 2.5 * rem : 6 * rem}px`);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [opened]);

  // Something that starts elsewhere flies into the logo, as it flew into Aster's pill.
  useLayoutEffect(() => {
    const end = document.querySelector(".topbar .core-brand")?.getBoundingClientRect();
    const incoming = rows.flatMap((item) => {
      const from = takeActivityOrigin(item.id);
      if (!from || reduced || !end?.width) return [];
      return [{ key: ++sequence.current, item, from, to: { x: end.left + end.width / 2, y: end.top + end.height / 2 } }];
    });
    if (incoming.length) setFlights((current) => [...current, ...incoming]);
  }, [rows, reduced, version]);

  // A click outside closes it.
  useEffect(() => {
    if (!active || !opened || confirmation) return;
    const dismiss = (event: MouseEvent) => {
      if (!event.detail || !(event.target instanceof Node)) return;
      if (panel.current?.contains(event.target)) return;
      if (event.target instanceof Element && event.target.closest(".hintbar [data-hint-action], .topbar .core-brand, .topbar .topbar-clock")) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    document.addEventListener("click", dismiss, true);
    return () => document.removeEventListener("click", dismiss, true);
  }, [active, confirmation, opened]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (!opened || !selected || confirmation) return;
    previousIndex.current = selectedIndex;
    panel.current?.querySelector<HTMLButtonElement>(`.activity-row[data-id="${CSS.escape(selected.id)}"]`)?.focus({ preventScroll: true });
  }, [opened, selected?.id, selectedIndex, confirmation]); // eslint-disable-line react-hooks/exhaustive-deps
  useScrollFocus(list, selected?.id, { enabled: opened });

  const run = (action: NonNullable<ActivityRow["action"]>["run"]) => {
    void Promise.resolve().then(action).catch((error) => toast(errorText(error), "warn"));
  };
  const updateAll = () => {
    if (!actionable.length) { sound.edge(); return; }
    sound.success();
    void startSteamUpdates(actionable.filter((game) => game.source === "steam"));
    actionable.filter((game) => game.source !== "steam").forEach(startStoreUpdate);
    showDone("y");
  };
  const updateSelected = () => {
    if (selected?.kind !== "update" || !selected.game.actionable) { sound.edge(); return; }
    startStoreUpdate(selected.game);
  };
  const notices = mixed.filter((entry): entry is Extract<Timed, { kind: "notice" }> => entry.kind === "notice");
  const clearable = notices.filter((entry) => !updateNotice(entry.notice));
  const clearSelected = () => {
    if (selected?.kind === "activity" && canCancel) { setConfirmation(selected.id); return; }
    if (selected?.kind !== "notice") { sound.edge(); return; }
    sound.erase();
    selected.ids.forEach(removeNotification);
  };
  const clearAll = () => {
    if (!clearable.length) { sound.edge(); return; }
    sound.success();
    if (clearable.length === notices.length && history.every((notice) => !updateNotice(notice))) clearNotificationHistory();
    else history.filter((notice) => !updateNotice(notice)).forEach((notice) => removeNotification(notice.id));
    showDone("x");
  };
  // What a finished hold did stays in the footer for a moment.
  const [done, setDone] = useState<"x" | "y" | null>(null);
  const doneTimer = useRef(0);
  const showDone = (button: "x" | "y") => {
    window.clearTimeout(doneTimer.current);
    setDone(button);
    doneTimer.current = window.setTimeout(() => setDone(null), DONE_WORDS_MS);
  };
  useEffect(() => () => window.clearTimeout(doneTimer.current), []);
  const hold = usePressHold({ action: "x", ms: CLEAR_ALL_MS, onTap: clearSelected, onDone: clearAll });
  const holdY = usePressHold({ action: "y", ms: CLEAR_ALL_MS, onTap: updateSelected, onDone: updateAll });
  useEffect(() => { if (!opened || !active || confirmation) { hold.cancel(); holdY.cancel(); } }, [opened, active, confirmation]); // eslint-disable-line react-hooks/exhaustive-deps
  const opensNotice = (notice: Notice) => notice.media?.open === "aster-update" || !!(notice.media?.gameId && gameById(notice.media.gameId));
  const activate = (entry: Entry) => {
    if (entry.kind === "update") {
      // 1.4.0: A opens the game on any row; Y updates.
      const game = gameById(entry.game.id);
      if (!game) return "edge" as const;
      close();
      openGameDetails(game);
      return;
    }
    if (entry.kind === "notice") {
      if (runCoreNotice(entry.notice)) return "silent" as const; // 1.4.0: "New in your library", A installs it
      if (entry.notice.media?.open === "aster-update") { close(); openAsterUpdates(); return; }
      const game = entry.notice.media?.gameId ? gameById(entry.notice.media.gameId) : undefined;
      if (!game) return "edge" as const;
      close();
      openGameDetails(game);
      return;
    }
    if (entry.row.kind === "install" && entry.row.state === "queued" && entry.id.startsWith("install:") && updating.has(entry.row.gameId)) return "silent" as const;
    if (entry.row.resume) { entry.row.resume(); return "silent" as const; }
    close();
    entry.row.open();
  };

  // R3 over every screen, letting every other press through (as Aster's).
  useInput((action, repeat) => {
    if (action !== "r3") return false;
    if (!repeat) toggle();
    return "silent";
  }, Layer.overlay - 1, active && hasItems && !opened, undefined, undefined, true);
  useInput((action, repeat, phase, origin, key) => {
    if (confirmation) return false;
    if (action === "x") return hold.handle(repeat, phase, origin, key);
    if (action === "y") return actionable.length || selected?.kind === "update" ? holdY.handle(repeat, phase, origin, key) : "silent";
    if (!repeat && (action === "r3" || action === "b" || action === "view")) { close(); return "silent"; }
    if (action === "up" || action === "down") {
      const next = entries[selectedIndex + (action === "up" ? -1 : 1)];
      if (!next) return "edge";
      setFocused(next.id);
      return;
    }
    if (action === "a" && !repeat && selected) return activate(selected);
    return "silent";
  }, priority, opened && active, (pressed) => hold.holdRepeat(pressed) || holdY.holdRepeat(pressed));
  // One hint per button (T13Hold): a held button's words open out into what the hold does.
  const hints: Hint[] = [];
  if (selectedActivity?.resume) hints.push(["a", "Resume"]);
  else if (selectedActivity || (selected?.kind === "update" && gameById(selected.game.id))
    || (selected?.kind === "notice" && opensNotice(selected.notice))) hints.push(["a", "Open"]);
  if (actionable.length || done === "y") {
    hints.push(["y", done === "y" ? "Updating all" : holdY.holding ? "Hold to update all" : "Update"]);
  }
  if (canCancel && !hold.holding && done !== "x") hints.push(["x", "Cancel activity"]);
  else if (selected?.kind === "notice" || clearable.length || done === "x") {
    hints.push(["x", done === "x" ? "All cleared" : hold.holding ? "Hold to clear all" : "Clear"]);
  }
  else if (selectedActivity) hints.push(["a", "Open"]);
  else if (selected?.kind === "update" && selected.game.actionable) hints.push(["a", "Update"]);
  else if (selected?.kind === "notice" && coreNoticeAction(selected.notice)) hints.push(["a", coreNoticeAction(selected.notice)!]);
  else if (selected?.kind === "notice" && opensNotice(selected.notice)) hints.push(["a", "Open"]);
  if (canCancel) hints.push(["x", "Cancel activity"]);
  else if (selected?.kind === "notice") hints.push(["x", "Clear"]);
  if (clearable.length) hints.push(["x", "Hold to clear all"]);
  if (actionable.length) hints.push(["y", "Update all"]);
  hints.push(["b", "Close"]);
  useHints(hints, priority, opened && active && !confirmation);

  const host = document.querySelector(".app");
  return <>
    <AnimatePresence>{opened && active && <motion.div className="section-navigation-scrim activity-scrim" aria-hidden="true"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduced ? .16 : .23, ease }} />}</AnimatePresence>
    <AnimatePresence>{opened && active && <motion.section id={id} ref={panel} className="activity-panel core-activity-panel" role="dialog" aria-label={label}
      initial={reduced ? { opacity: 0 } : { opacity: 1, clipPath: "inset(0 0 100% 0 round 1.375rem)" }}
      animate={reduced ? { opacity: 1, transition: { duration: .16 } } : { opacity: 1, clipPath: "inset(0 0 0% 0 round 1.375rem)", transition: { duration: .32, ease } }}
      exit={reduced ? { opacity: 0, transition: { duration: .12 } } : { clipPath: "inset(0 0 100% 0 round 1.375rem)", transition: { duration: .2, ease: "easeIn" } }}>
      <span className="activity-panel-surface" aria-hidden="true" />
      <header className="core-activity-head"><h2 className="core-activity-title">{label}</h2><PanelClock /></header>
      <SetupScroll viewportRef={list} label={label} className="activity-list" frameClassName="is-panel-list">
        {entries.map((entry, index) => <div key={entry.id} className="activity-row-frame">
          {index === 0 && entry.kind === "activity" && <Section aside={t("Pinned")}>{t("Downloads")}</Section>}
          {entry.kind === "update" && index === pinned.length && <Section>{t("Updates")}</Section>}
          {entry.kind === "notice" && index === pinned.length + updateEntries.length && <Section>{t("Notices")}</Section>}
          <button type="button" data-id={entry.id}
            className={`activity-row aster-row${selected?.id === entry.id ? " is-focused" : ""}${hold.holding && entry.kind === "notice" && !updateNotice(entry.notice) ? " is-clearing" : ""}`}
            aria-label={entry.kind === "activity" ? entry.row.title : entry.kind === "update"
              ? entry.game.actionable ? t("Update {name}", { name: entry.game.title }) : entry.game.title : noticeText(entry.notice)}
            aria-disabled={entry.kind === "update" && !entry.game.actionable || undefined}
            onFocus={() => setFocused(entry.id)} onClick={() => activate(entry)}>
            {entry.kind === "activity" ? <PinnedRow row={entry.row} /> : entry.kind === "update" ? <UpdateRow game={entry.game} />
              : <NoticeRow notice={entry.notice} count={entry.count} fresh={entry.notice.at > seenUntil} />}
          </button>
        </div>)}
      </SetupScroll>
    </motion.section>}</AnimatePresence>
    {opened && active && <FooterHoldRing action="x" state={hold} />}
    {opened && active && <FooterHoldRing action="y" state={holdY} />}
    {host && flights.length > 0 && createPortal(flights.map((flight) => <FlyingActivity key={flight.key} flight={flight}
      onLand={() => setFlights((current) => current.filter((item) => item.key !== flight.key))} />), host)}
    <AnimatePresence>{opened && pending?.action?.kind === "cancel" && <ActionConfirmation key={pending.id} showCancel cancelLabel={t("No")}
      title={pending.action.confirmation?.title ?? t("Cancel this activity?")}
      description={pending.action.confirmation?.description ?? pending.title} confirmLabel={t("Yes")} priority={Layer.modal + 1}
      close={() => setConfirmation(undefined)} confirm={() => { setConfirmation(undefined); run(pending.action!.run); }} />}</AnimatePresence>
  </>;
}
