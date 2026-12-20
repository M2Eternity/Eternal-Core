// Core's Activities panel (approved 19 Dec 2026): Aster's own panel, updated. It opens from the Core logo at
// the top left (and R3), not from a pill. One list, no headings: pending downloads (games, RomM, Stremio:
// everything Aster's activity transfers track) pinned at the top; below them game updates and notices mixed,
// newest first. Update rows show only the update icon; Y updates them all (in the footer hints).
// Aster's panel (components/Activities.tsx) comes back with Aster mode.
// 1.3.0 (Activities.dc.html): a panel down the left side, under the logo, from the top bar to the hints, so
// nothing hangs over the page. X clears the notice it's on; holding X clears every notice, with a crimson
// ring filling (hold.tsx). Downloads and updates stay: they leave by themselves.
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { activityOriginVersion, subscribeActivityOrigins, takeActivityOrigin } from "../../activityFlights";
import { useActivityRows, type ActivityRow } from "../../activityRows";
import { openAsterUpdates } from "../../asterUpdate";
import { ActivityArt, ActivityTitle, FlyingActivity, LAUNCHER_HINT, type Flight } from "../../components/Activities";
import { ActionConfirmation } from "../../components/ActionConfirmation";
import { AsterIcon } from "../../components/AsterIcon";
import { AsterProgress } from "../../components/AsterProgress";
import { Glyph, SourceIcon } from "../../components/Glyph";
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
import { useCoreActivitiesToggle } from "./CoreBrand";
import { HoldRing, usePressHold } from "../hold";
import { agoText, collapseNotices, coreKeptNotice } from "./notices";
import { coreNoticeAction, runCoreNotice } from "../storefront/afterBuy";
import "./core-activities.css";

const priority = Layer.overlay + 2;
const ease = [0.2, 0.78, 0.26, 1] as const;
const NOTICE_LIMIT = 40;
/** Holding X this long clears every notice. */
const CLEAR_ALL_MS = 1200;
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
  const mixed: Timed[] = [
    ...waiting.map((game): Timed => ({ kind: "update", id: `update:${game.id}`, game, at: seen[game.id] ?? Date.now() })),
    ...collapseNotices(history.slice(0, NOTICE_LIMIT * 2)).slice(0, NOTICE_LIMIT)
      .map(({ notice, count, ids }): Timed => ({ kind: "notice", id: `notice:${notice.id}`, notice, count, ids, at: notice.at })),
  ].sort((a, b) => b.at - a.at);
  const pinned: Entry[] = rows.map((row) => ({ kind: "activity", id: row.id, row }));
  const entries = [...pinned, ...mixed];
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

  // The panel runs down the left side: from under the top bar (and its logo) to just above the hints.
  // Measured, so a bigger logo or top bar moves it with them.
  useLayoutEffect(() => {
    if (!opened) return;
    const place = () => {
      const box = panel.current;
      if (!box) return;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const logo = document.querySelector<HTMLElement>(".topbar .core-brand")?.getBoundingClientRect();
      const bar = document.querySelector<HTMLElement>(".topbar")?.getBoundingClientRect();
      const hints = [...document.querySelectorAll<HTMLElement>(".hintbar")].map((line) => line.getBoundingClientRect())
        .filter((rect) => rect.height > 0 && rect.top > window.innerHeight / 2).sort((a, b) => a.top - b.top)[0];
      const top = Math.max(bar?.bottom ?? 0, logo?.bottom ?? 0) || 7 * rem;
      const bottom = hints ? window.innerHeight - hints.top + 1.375 * rem : 6.875 * rem;
      box.style.setProperty("--core-activity-left", `${Math.max(8, (logo?.left ?? 6.5 * rem) - 2 * rem)}px`);
      box.style.setProperty("--core-activity-top", `${top}px`);
      box.style.setProperty("--core-activity-bottom", `${Math.max(8, bottom)}px`);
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
      if (event.target instanceof Element && event.target.closest(".hintbar [data-hint-action], .topbar .core-brand")) return;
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
    if (!actionable.length) return "edge" as const;
    void startSteamUpdates(actionable.filter((game) => game.source === "steam"));
    actionable.filter((game) => game.source !== "steam").forEach(startStoreUpdate);
    return "silent" as const;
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
  };
  const hold = usePressHold({ action: "x", ms: CLEAR_ALL_MS, onTap: clearSelected, onDone: clearAll });
  useEffect(() => { if (!opened || !active || confirmation) hold.cancel(); }, [opened, active, confirmation]); // eslint-disable-line react-hooks/exhaustive-deps
  const opensNotice = (notice: Notice) => notice.media?.open === "aster-update" || !!(notice.media?.gameId && gameById(notice.media.gameId));
  const activate = (entry: Entry) => {
    if (entry.kind === "update") {
      if (!entry.game.actionable) return "edge" as const;
      startStoreUpdate(entry.game);
      return "silent" as const;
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
    if (!repeat && (action === "r3" || action === "b" || action === "view")) { close(); return "silent"; }
    if (action === "up" || action === "down") {
      const next = entries[selectedIndex + (action === "up" ? -1 : 1)];
      if (!next) return "edge";
      setFocused(next.id);
      return;
    }
    if (action === "a" && !repeat && selected) return activate(selected);
    if (action === "y" && !repeat) return updateAll();
    return "silent";
  }, priority, opened && active, hold.holdRepeat);
  const hints: Hint[] = [];
  if (selectedActivity?.resume) hints.push(["a", "Resume"]);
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
      initial={{ opacity: 0, x: reduced ? 0 : -18 }} animate={{ opacity: 1, x: 0, transition: { duration: .22, ease } }}
      exit={{ opacity: 0, x: reduced ? 0 : -12, transition: { duration: .16, ease: "easeIn" } }}>
      <span className="activity-panel-surface" aria-hidden="true" />
      <header className="core-activity-head"><h2>{label}</h2>
        <span className="core-activity-count">{entries.length === 1 ? t("1 item") : t("{n} items", { n: entries.length })}</span>
        {hold.holding && <span className="core-activity-holding" role="status">
          <span className="core-activity-hold-glyph" aria-hidden="true"><HoldRing state={hold} /><Glyph b="x" size={.8} /></span>{t("Keep holding to clear all")}</span>}
      </header>
      <SetupScroll viewportRef={list} label={label} className="activity-list" frameClassName="is-panel-list">
        {entries.map((entry, index) => <div key={entry.id} className={`activity-row-frame${index === pinned.length - 1 && mixed.length ? " core-activity-last-pinned" : ""}`}>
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
    {host && flights.length > 0 && createPortal(flights.map((flight) => <FlyingActivity key={flight.key} flight={flight}
      onLand={() => setFlights((current) => current.filter((item) => item.key !== flight.key))} />), host)}
    <AnimatePresence>{opened && pending?.action?.kind === "cancel" && <ActionConfirmation key={pending.id} showCancel cancelLabel={t("No")}
      title={pending.action.confirmation?.title ?? t("Cancel this activity?")}
      description={pending.action.confirmation?.description ?? pending.title} confirmLabel={t("Yes")} priority={Layer.modal + 1}
      close={() => setConfirmation(undefined)} confirm={() => { setConfirmation(undefined); run(pending.action!.run); }} />}</AnimatePresence>
  </>;
}
