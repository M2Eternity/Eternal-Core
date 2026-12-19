// The Club tab: Vonn's retro game club (playretrogamesclub.com) in Orbit, right after Emulation.
// Six text tabs switched with LB/RB like Aster's News page (Playing now, Leaderboard, Hall of Fame, Past picks,
// Vote, Reviews) and a pick's own page (A on a pick). Drawn from the approved boards of 19 Dec 2026 in Aster's
// styles. Core reads the club and never posts: logging a completion and voting open the club's Discord or forum.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useHints, type Hint } from "../../components/Hints";
import { SectionRibbon } from "../../components/SectionRibbon";
import { useScrollFocus } from "../../hooks";
import { t } from "../../i18n";
import { Layer, useInput, type Action } from "../../input";
import { useEternal } from "../settings";
import {
  beatenBy, clubTotals, currentPicks, endsText, EVENT_COLOR, eventName, eventShort, EVENTS, formatDay, formatMoment, formatRange, formatSoon,
  hoursText, initials, latestRun, libraryGame, libraryLabel, logCompletion, memberPage, nextWeekReveal, numberText, openLink, pastPick,
  playPick, ratingText, refreshClub, sameGame, seasonState, showInLibrary, useClub, useLibraryGames, voteInDiscord, when, CLUB_SITE,
  type Board, type ClubEvent, type ClubPick, type Feed, type LeaderRow, type LibraryMatch, type Site,
} from "./data";
import { useClubRequest } from "./open";
import { CLUB_TABS, type ClubTabId } from "./tabs";
import "./club.css";

/** Above Aster's shortcut layer (whose Y opens the search) while the tab is in front; nothing else is then. */
const LAYER = Layer.shortcuts + 1;
const PANEL = LAYER + 1;
const PAGE = LAYER + 2;
const moves = new Set<Action>(["up", "down", "left", "right"]);

// ---- Small parts -----------------------------------------------------------------------------

function Art({ src, title, inLibrary, className = "" }: { src?: string | null; title: string; inLibrary?: boolean; className?: string }) {
  const [failed, setFailed] = useState(false);
  return <span className={`core-club-art ${inLibrary ? "is-owned" : ""} ${className}`}>
    {src && !failed ? <img src={src} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)} />
      : <span className="core-club-art-initials" aria-hidden="true">{initials(title)}</span>}
  </span>;
}

function Kicker({ event, children }: { event: ClubEvent; children: ReactNode }) {
  return <span className="core-club-kicker" style={{ "--event": EVENT_COLOR[event] } as CSSProperties}><span className="core-club-dot" />{children}</span>;
}

function Chip({ children, tone }: { children: ReactNode; tone?: "good" | "quiet" | "outline" }) {
  return <span className={`core-club-chip${tone ? ` is-${tone}` : ""}`}>{children}</span>;
}

function FocusLine() {
  return <span className="core-club-line" aria-hidden="true" />;
}

function Calm({ children }: { children: ReactNode }) {
  return <p className="core-club-calm" role="status">{children}</p>;
}

function unreadNote(site: Site | null, section: string) {
  if (!site?.unread.includes(section)) return null;
  return <Calm>{t("Couldn't read the club's site just now. This is what Core saw last.")}</Calm>;
}

function pickFacts(pick: ClubPick) {
  return [pick.console, hoursText(pick.hours)].filter(Boolean).join(" · ");
}

function pickCounts(pick: ClubPick) {
  return [pick.beaten != null && t("{n} beaten", { n: numberText(pick.beaten) }), pick.hundred && t("{n} at 100%", { n: numberText(pick.hundred) }),
    pick.rating != null && t("rated {n}", { n: ratingText(pick.rating) })].filter(Boolean).join(" · ");
}

function pickWhen(pick: ClubPick) {
  const range = formatRange(pick.starts, pick.ends, pick.event === "season" || pick.event === "month" || pick.event === "romhack");
  return pick.event === "week" && range ? `${eventName(pick)} · ${range}` : eventName(pick);
}

// ---- The tab ----------------------------------------------------------------------------------

export function ClubTab({ active }: { active: boolean }) {
  const [tab, setTab] = useState<ClubTabId>("now");
  const [pick, setPick] = useState<ClubPick | null>(null);
  const feed = useClub((s) => s.feed);
  const site = useClub((s) => s.site);
  const clubName = useEternal("clubName");
  const request = useClubRequest();
  const picks = useMemo(() => currentPicks(feed, site), [feed, site]);

  useEffect(() => {
    if (!active) return;
    void refreshClub();
    const timer = window.setInterval(() => void refreshClub(), 5 * 60_000);
    return () => window.clearInterval(timer);
  }, [active, clubName]);

  // The widget (or anything else) asked for a tab or a pick.
  useEffect(() => {
    if (!request.serial) return;
    if (request.tab) { setTab(request.tab); setPick(null); }
    if (request.pickTitle) {
      const found = picks.find((entry) => entry.title === request.pickTitle);
      if (found) { setTab("now"); setPick(found); }
    }
    useClubRequest.setState({ tab: null, pickTitle: null });
  }, [request.serial]); // eslint-disable-line react-hooks/exhaustive-deps

  const panelActive = active && !pick;
  useInput((action) => {
    if (action !== "lb" && action !== "rb") return false;
    const at = CLUB_TABS.findIndex((entry) => entry.id === tab);
    setTab(CLUB_TABS[(at + (action === "lb" ? -1 : 1) + CLUB_TABS.length) % CLUB_TABS.length].id);
  }, LAYER, panelActive);

  const props = { active: panelActive, feed, site, picks, open: setPick };
  return <main className="core-club" aria-label={t("Club")}>
    <SectionRibbon active={panelActive} preserveSpace={false} items={CLUB_TABS.map((entry) => ({ id: entry.id, label: t(entry.label) }))}
      value={tab} label={t("Club")} onSelect={setTab} showAll />
    <div className="core-club-body" hidden={!!pick}>
      {tab === "now" && <PlayingNow {...props} />}
      {tab === "leaderboard" && <Leaderboard {...props} />}
      {tab === "hall" && <HallOfFame {...props} />}
      {tab === "past" && <PastPicks {...props} />}
      {tab === "vote" && <Vote {...props} />}
      {tab === "reviews" && <Reviews {...props} />}
    </div>
    {pick && <PickPage pick={pick} active={active} site={site} onBack={() => setPick(null)} />}
  </main>;
}

type PanelProps = { active: boolean; feed: Feed | null; site: Site | null; picks: ClubPick[]; open: (pick: ClubPick) => void };

function NoClub({ feed, site }: { feed: Feed | null; site: Site | null }) {
  const loading = useClub((s) => s.loading);
  if (loading && !feed && !site) return <Calm>{t("Reading the club…")}</Calm>;
  return <Calm>{t("Couldn't reach the club just now. Core will try again in a few minutes.")}</Calm>;
}

// ---- Playing now ------------------------------------------------------------------------------

/** Card slots: the first pick big on the left, four in a two-by-two grid beside it. */
const NOW_MOVES: Record<number, Partial<Record<Action, number>>> = {
  0: { right: 1 },
  1: { left: 0, right: 2, down: 3 },
  2: { left: 1, down: 4 },
  3: { left: 0, up: 1, right: 4 },
  4: { left: 3, up: 2 },
};

function PlayingNow({ active, feed, site, picks, open }: PanelProps) {
  const games = useLibraryGames();
  const cards = picks.slice(0, 5);
  const [focus, setFocus] = useState(0);
  const at = Math.min(focus, Math.max(0, cards.length - 1));
  const member = site?.member ?? null;
  const season = useMemo(() => seasonState(feed, site), [feed, site]);
  const reveal = useMemo(() => nextWeekReveal(feed, site), [feed, site]);
  const totals = clubTotals(feed, site);
  const clubName = useEternal("clubName");

  useInput((action) => {
    if (!cards.length) return false;
    if (moves.has(action)) {
      const next = NOW_MOVES[at]?.[action];
      return next !== undefined && next < cards.length ? setFocus(next) : "edge";
    }
    if (action === "a") return open(cards[at]);
    if (action === "x") return logCompletion(cards[at]);
    return false;
  }, PANEL, active);
  useHints(cards.length ? [[["lb", "rb"], "Tabs"], ["a", "Open"], ["x", "Log completion"]] : [[["lb", "rb"], "Tabs"]], PANEL, active);

  if (!cards.length) return <NoClub feed={feed} site={site} />;
  const seasonLine = !clubName.trim() ? t("Add your club name in Settings › Accounts")
    : !member ? t("Your name isn't on the club's leaderboard yet")
      : season ? (season.tripleCrown >= 3 ? t("Triple Crown won") : t("Triple Crown {n} of 3 · {left} left", { n: season.tripleCrown, left: season.leftForCrown.join(", ") }))
        : "";
  return <div className="core-club-now">
    {feed?.offline && <Calm>{t("Couldn't reach the club just now. This is what Core saw last.")}</Calm>}
    <div className="core-club-now-grid">
      {cards.map((pick, index) => {
        const match = libraryGame(games, pick);
        const focused = active && index === at;
        const beaten = !!beatenBy(member, pick);
        if (index === 0) return <button type="button" key={pick.event + pick.title} className={`core-club-card core-club-lead${focused ? " is-focused" : ""}`}
          onClick={() => open(pick)} onFocus={() => setFocus(index)}>
          <Art src={pick.cover} title={pick.title} inLibrary={!!match} className="core-club-lead-art" />
          <Kicker event={pick.event}>{pickWhen(pick)}</Kicker>
          <span className="core-club-lead-title">{pick.title}</span>
          <span className="core-club-muted">{[pickFacts(pick), pickCounts(pick)].filter(Boolean).join(" · ")}</span>
          <span className="core-club-lead-foot"><span className="core-club-strong">{endsText(pick.ends)}</span>
            <span className="core-club-chips">{beaten && <Chip tone="good">{t("Beaten")}</Chip>}<Chip tone={match ? undefined : "outline"}>{libraryLabel(match)}</Chip></span></span>
          {focused && <FocusLine />}
        </button>;
        return <button type="button" key={pick.event + pick.title} className={`core-club-card core-club-small${focused ? " is-focused" : ""}`}
          onClick={() => open(pick)} onFocus={() => setFocus(index)}>
          <Art src={pick.cover} title={pick.title} inLibrary={!!match} className="core-club-small-art" />
          <span className="core-club-small-text">
            <Kicker event={pick.event}>{eventName(pick)}</Kicker>
            <span className="core-club-small-title">{pick.title}</span>
            <span className="core-club-muted">{[pick.console && (pick.romhack && pick.event === "romhack" ? t("{console} romhack", { console: pick.console }) : pick.console),
              pick.event === "season" && formatRange(pick.starts, pick.ends, true), hoursText(pick.hours)].filter(Boolean).join(" · ")}</span>
            <span className="core-club-quiet">{[pick.beaten != null && t("{n} beaten", { n: numberText(pick.beaten) }),
              pick.rating != null && t("rated {n}", { n: ratingText(pick.rating) })].filter(Boolean).join(" · ")}</span>
            <span className="core-club-strong core-club-small-ends">{endsText(pick.ends)}</span>
            <span className="core-club-chips"><Chip tone={match ? undefined : "outline"}>{match ? libraryLabel(match) : t("Not in library")}</Chip>
              {beaten && <Chip tone="good">{t("Beaten")}</Chip>}</span>
          </span>
          {focused && <FocusLine />}
        </button>;
      })}
    </div>
    <div className="core-club-strip">
      <div className="core-club-card core-club-strip-card"><span className="core-club-strong">{t("Your season")}</span><span className="core-club-muted">{seasonLine}</span></div>
      <div className="core-club-card core-club-strip-card"><span className="core-club-strong">{t("Next Game of the Week")}</span>
        <span className="core-club-muted">{reveal ? t("Revealed {when}", { when: formatSoon(reveal) }) : ""}</span></div>
      <div className="core-club-card core-club-strip-card"><span className="core-club-strong">{t("The club")}</span>
        <span className="core-club-muted">{[totals.players != null && t("{n} players", { n: numberText(totals.players) }),
          totals.beaten != null && t("{n} beaten", { n: numberText(totals.beaten) })].filter(Boolean).join(" · ")}</span></div>
    </div>
  </div>;
}

// ---- Leaderboard -----------------------------------------------------------------------------

type SortKey = "beaten" | "hardcore" | "mastered" | "firsts" | "firstHundred" | "completed" | "hours" | "rating";
const SORTS: [SortKey, string][] = [
  ["beaten", "Most beaten"], ["hardcore", "Most hardcore"], ["mastered", "Most mastered"], ["firsts", "Most first clears"],
  ["firstHundred", "Most first to 100%"], ["completed", "Most at 100%"], ["hours", "Most hours"], ["rating", "Highest rating"],
];

function boardTitle(board: Board) {
  return board.title || t("All time · All events");
}

function Leaderboard({ active, site }: PanelProps) {
  const boards = site?.boards ?? [];
  const [boardAt, setBoardAt] = useState(0);
  const [sort, setSort] = useState(0);
  const [focus, setFocus] = useState(0);
  const board = boards[Math.min(boardAt, Math.max(0, boards.length - 1))];
  const member = site?.member ?? null;
  const clubName = useEternal("clubName").trim();
  const [key] = SORTS[sort];
  const rows = useMemo(() => {
    if (!board) return [];
    if (key === "beaten") return board.rows;
    return [...board.rows].sort((a, b) => (Number(b[key] ?? -1) - Number(a[key] ?? -1)) || b.beaten - a.beaten);
  }, [board, key]);
  const isYou = (row: LeaderRow) => !!clubName && (row.slug && member?.slug === row.slug || row.name.toLowerCase() === clubName.toLowerCase());
  const top = rows.slice(0, 10);
  const youAt = rows.findIndex(isYou);
  const shown: { row: LeaderRow; place: number }[] = top.map((row, index) => ({ row, place: index }));
  if (youAt >= 10) shown.push({ row: rows[youAt], place: youAt });
  const at = Math.min(focus, Math.max(0, shown.length - 1));
  const box = useRef<HTMLDivElement>(null);
  useScrollFocus(box, at);

  useInput((action) => {
    if (action === "y") { setSort((sort + 1) % SORTS.length); return setFocus(0); }
    if ((action === "left" || action === "right") && boards.length > 1) {
      setBoardAt((boardAt + (action === "left" ? -1 : 1) + boards.length) % boards.length);
      return setFocus(0);
    }
    if (!shown.length) return false;
    if (action === "up") return at > 0 ? setFocus(at - 1) : "edge";
    if (action === "down") return at < shown.length - 1 ? setFocus(at + 1) : "edge";
    if (action === "a") return openLink(memberPage(shown[at].row.slug));
    if (moves.has(action)) return "edge";
    return false;
  }, PANEL, active);
  const hints: Hint[] = [[["lb", "rb"], "Tabs"]];
  if (shown.length) hints.push(["a", "Open member"]);
  if (boards.length > 1) hints.push(["dpadx", "Board"]);
  hints.push(["y", "Sort and filter"]);
  useHints(hints, PANEL, active);

  if (!board) return <>{unreadNote(site, "leaderboard") ?? <Calm>{t("The leaderboard isn't here yet. Core reads the club's site once an hour.")}</Calm>}</>;
  const value = (n: number | null | undefined) => n == null ? "–" : numberText(n);
  const line = ({ row, place }: { row: LeaderRow; place: number }, index: number) => {
    const you = isYou(row);
    const focused = active && index === at;
    const events = EVENTS.map((event) => row.byEvent?.[event] ?? 0).join(" · ");
    return <div key={row.name + place} className={`core-club-lb-row${you ? " is-you" : ""}${focused ? " is-focused" : ""}`} onClick={() => setFocus(index)}>
      <span className="core-club-muted">{key === "beaten" ? row.rank : place + 1}</span>
      <span className="core-club-lb-name">{you ? t("You") : row.name}</span>
      <span className="core-club-lb-key">{row.beaten}</span>
      <span className="core-club-muted">{events}</span>
      <span className="core-club-muted">{value(row.hardcore)}</span>
      <span className="core-club-muted">{value(row.mastered)}</span>
      <span className="core-club-muted">{value(row.firsts)}</span>
      <span className="core-club-muted">{value(row.hours == null ? null : Math.round(row.hours))}</span>
      <span className="core-club-muted">{row.rating == null ? "–" : ratingText(row.rating)}</span>
      {focused && <FocusLine />}
    </div>;
  };
  return <div className="core-club-lb">
    {unreadNote(site, "leaderboard")}
    <div className="core-club-chips core-club-filters">
      <Chip tone="quiet">{boardTitle(board)}</Chip>
      <Chip>{t(SORTS[sort][1])}</Chip>
      {!clubName && <span className="core-club-quiet">{t("Add your club name in Settings › Accounts to see your place")}</span>}
    </div>
    <div className="core-club-lb-table" ref={box}>
      <div className="core-club-lb-row is-head">
        <span>#</span><span>{t("Member")}</span><span>{t("Beaten")}</span><span>{t("Week · Month · Romhack · Season · Special")}</span>
        <span>{t("Hardcore")}</span><span>{t("Mastered")}</span><span>{t("First clears")}</span><span>{t("Hours")}</span><span>{t("Rating")}</span>
      </div>
      {shown.slice(0, Math.min(shown.length, 10)).map(line)}
      {shown.length > 10 && <><div className="core-club-lb-gap" aria-hidden="true" />{line(shown[10], 10)}</>}
    </div>
  </div>;
}

// ---- Hall of Fame -----------------------------------------------------------------------------

function HallOfFame({ active, feed, site }: PanelProps) {
  const hall = site?.hall;
  const season = useMemo(() => seasonState(feed, site), [feed, site]);
  const member = site?.member ?? null;
  const clubName = useEternal("clubName").trim();
  const lists = (hall?.lists ?? []).slice(0, 3);
  const cards = 1 + (hall?.figures.length ? 1 : 0) + lists.length;
  const [focus, setFocus] = useState(0);
  const at = Math.min(focus, cards - 1);
  const hallPage = site?.home.links.hallOfFame ?? `${CLUB_SITE}/hall-of-fame/`;

  useInput((action) => {
    if (action === "left" || action === "up") return at > 0 ? setFocus(at - 1) : "edge";
    if (action === "right" || action === "down") return at < cards - 1 ? setFocus(at + 1) : "edge";
    if (action === "a") return openLink(at === 0 && member ? memberPage(member.slug) : hallPage);
    return false;
  }, PANEL, active);
  useHints([[["lb", "rb"], "Tabs"], ["a", "Open"]], PANEL, active);

  const figures = hall?.figures.slice(0, 6) ?? [];
  const nextCrown = season && season.tripleCrown < 3 && season.seasonEnds
    ? t("beat {left} by {when}", { left: season.leftForCrown.join(", "), when: formatMoment(season.seasonEnds) }) : season ? t("Won") : "";
  return <div className="core-club-hall">
    {unreadNote(site, "hallOfFame")}
    <div className="core-club-hall-top">
      <div className={`core-club-card core-club-crowns${active && at === 0 ? " is-focused" : ""}`} onClick={() => setFocus(0)}>
        <h2 className="core-club-h2 is-large">{season ? t("Your crowns · {season}", { season: season.label }) : t("Your crowns")}</h2>
        <p className="core-club-muted core-club-para">{t("Triple Crown: one Game of the Month, one Romhack of the Month and the Game of the Season, all in one season. Perfect Season: all three months of both, plus the season's game.")}</p>
        {season ? <>
          <div className="core-club-slots">
            {season.slots.map((slot, index) => <div key={index} className="core-club-slot">
              <span className={`core-club-slot-mark${slot.beaten ? " is-beaten" : ""}`} title={slot.title}>{slot.label}</span>
              <span className="core-club-quiet">{slot.kind === "month" ? t("Month") : slot.kind === "romhack" ? t("Romhack") : t("Season")}</span>
            </div>)}
          </div>
          <div className="core-club-row"><span>{t("Triple Crown")}</span><span className="core-club-muted">{nextCrown}</span></div>
          <div className="core-club-row"><span>{t("Perfect Season")}</span><span className="core-club-muted">
            {[t("{n} of 7", { n: season.perfect }), season.closedNote].filter(Boolean).join(" · ")}</span></div>
          {member && member.crowns.length > 0 && <div className="core-club-row"><span>{t("Crowns won")}</span>
            <span className="core-club-muted">{member.crowns.slice(0, 3).map((crown) => `${crown.crown}${crown.tier ? `, ${crown.tier}` : ""} · ${crown.period}`).join("  ·  ")}</span></div>}
        </> : <Calm>{clubName ? t("Your name isn't on the club's leaderboard yet, so Core can't show your crowns.") : t("Add your club name in Settings › Accounts to see your crowns.")}</Calm>}
        {active && at === 0 && <FocusLine />}
      </div>
      {figures.length > 0 && <div className={`core-club-card core-club-figures${active && at === 1 ? " is-focused" : ""}`} onClick={() => setFocus(1)}>
        {figures.map((figure) => <div key={figure.label}><div className="core-club-figure">{figure.value}</div><div className="core-club-quiet">{figure.label}</div></div>)}
        {active && at === 1 && <FocusLine />}
      </div>}
    </div>
    <div className="core-club-hall-lists">
      {lists.map((list, index) => {
        const slot = 1 + (figures.length ? 1 : 0) + index;
        return <div key={list.title} className={`core-club-card core-club-list${active && at === slot ? " is-focused" : ""}`} onClick={() => setFocus(slot)}>
          <h2 className="core-club-h2">{list.title}</h2>
          {list.rows.slice(0, 3).map((row) => <div key={row.name} className="core-club-row"><span>{row.name}</span><span className="core-club-muted">{row.value}</span></div>)}
          {active && at === slot && <FocusLine />}
        </div>;
      })}
    </div>
    {!hall?.figures.length && !lists.length && !site?.unread.includes("hallOfFame") && <Calm>{t("The Hall of Fame isn't here yet. Core reads the club's site once an hour.")}</Calm>}
  </div>;
}

// ---- Past picks -------------------------------------------------------------------------------

const PAST_COLUMNS = 6;

function PastPicks({ active, feed, open }: PanelProps) {
  const games = useLibraryGames();
  const [filter, setFilter] = useState<ClubEvent | "all">("all");
  const [focus, setFocus] = useState(0);
  const all = useMemo(() => [...(feed?.games ?? [])].filter((game) => game.picks.length)
    .sort((a, b) => (when(latestRun(b)?.starts) ?? 0) - (when(latestRun(a)?.starts) ?? 0)), [feed]);
  const list = filter === "all" ? all : all.filter((game) => game.picks.some((run) => run.event === filter));
  const at = Math.min(focus, Math.max(0, list.length - 1));
  const box = useRef<HTMLDivElement>(null);
  useScrollFocus(box, at);
  const first = all.map((game) => when(game.picks.reduce((min, run) => (when(run.starts) ?? Infinity) < (when(min?.starts) ?? Infinity) ? run : min, game.picks[0])?.starts))
    .filter((ms): ms is number => ms !== null).sort((a, b) => a - b)[0];
  const filters: (ClubEvent | "all")[] = ["all", ...EVENTS];

  useInput((action) => {
    if (action === "y") { setFilter(filters[(filters.indexOf(filter) + 1) % filters.length]); return setFocus(0); }
    if (!list.length) return false;
    const column = at % PAST_COLUMNS;
    if (action === "left") return column > 0 ? setFocus(at - 1) : "edge";
    if (action === "right") return column < PAST_COLUMNS - 1 && at < list.length - 1 ? setFocus(at + 1) : "edge";
    if (action === "up") return at >= PAST_COLUMNS ? setFocus(at - PAST_COLUMNS) : "edge";
    if (action === "down") return at + PAST_COLUMNS < list.length ? setFocus(at + PAST_COLUMNS) : at < list.length - 1 && Math.floor(at / PAST_COLUMNS) < Math.floor((list.length - 1) / PAST_COLUMNS) ? setFocus(list.length - 1) : "edge";
    if (action === "a") return open(pastPick(list[at]));
    return false;
  }, PANEL, active);
  useHints(list.length ? [[["lb", "rb"], "Tabs"], ["a", "Open"], ["y", "Filter and sort"]] : [[["lb", "rb"], "Tabs"], ["y", "Filter and sort"]], PANEL, active);

  if (!all.length) return <NoClub feed={feed} site={null} />;
  return <div className="core-club-past">
    <div className="core-club-past-head">
      <div className="core-club-chips core-club-filters">
        <Chip tone="quiet">{filter === "all" ? t("All events") : eventName({ event: filter })}</Chip>
        <Chip>{t("All systems")}</Chip><Chip>{t("Any year")}</Chip><Chip>{t("Newest first")}</Chip>
      </div>
      <span className="core-club-quiet">{[first ? t("{n} picks since {when}", { n: all.length, when: new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(first) })
        : t("{n} picks", { n: all.length }), t("grey edge = in your library")].join(" · ")}</span>
    </div>
    <div className="core-club-past-grid" ref={box}>
      {list.map((game, index) => {
        const run = latestRun(game);
        const match = libraryGame(games, game);
        const focused = active && index === at;
        const months = run?.event === "month" || run?.event === "romhack" || run?.event === "season";
        const line = [run && eventShort(run.event), run && (formatRange(run.starts, run.ends, months) || run.period), game.console,
          game.beaten != null && t("{n} beaten", { n: numberText(game.beaten) }), game.rating != null && ratingText(game.rating)].filter(Boolean).join(" · ");
        return <button type="button" key={game.title + index} className={`core-club-tile${focused ? " is-focused" : ""}`} onClick={() => open(pastPick(game))} onFocus={() => setFocus(index)}>
          <Art src={game.cover} title={game.title} inLibrary={!!match} className="core-club-tile-art" />
          <span className="core-club-ell core-club-tile-title">{game.title}</span>
          <span className="core-club-ell core-club-quiet">{line}</span>
          {focused && <FocusLine />}
        </button>;
      })}
    </div>
  </div>;
}

// ---- Vote -------------------------------------------------------------------------------------

function Vote({ active, feed, site, picks }: PanelProps) {
  const games = useLibraryGames();
  const groups = (site?.nominations ?? []).filter((group) => group.event === "month" || group.event === "romhack" || group.event === "season").slice(0, 3);
  const [column, setColumn] = useState(0);
  const [row, setRow] = useState(0);
  const col = Math.min(column, Math.max(0, groups.length - 1));
  const items = groups[col]?.items.slice(0, 8) ?? [];
  const at = Math.min(row, Math.max(0, items.length - 1));
  const current = items[at];
  const match = current ? libraryGame(games, current) : null;

  const vote = picks.find((pick) => pick.vote)?.vote ?? feed?.schedule.votes[0];
  const opens = when(groups.find((group) => group.opens)?.opens ?? vote?.opens);
  const closes = when(groups.find((group) => group.closes)?.closes ?? vote?.closes);
  const month = groups.find((group) => group.event === "month")?.period?.split(" ")[0];

  useInput((action) => {
    if (!groups.length) return false;
    if (action === "left") return col > 0 ? setColumn(col - 1) : "edge";
    if (action === "right") return col < groups.length - 1 ? setColumn(col + 1) : "edge";
    if (action === "up") return at > 0 ? setRow(at - 1) : "edge";
    if (action === "down") return at < items.length - 1 ? setRow(at + 1) : "edge";
    if (action === "a") return voteInDiscord();
    if (action === "y") return match ? showInLibrary(match) : "edge";
    return false;
  }, PANEL, active);
  const hints: Hint[] = [[["lb", "rb"], "Tabs"]];
  if (groups.length) hints.push(["a", "Vote in Discord"]);
  if (match) hints.push(["y", "Show in library"]);
  useHints(hints, PANEL, active);

  if (!groups.length) return <>{unreadNote(site, "nominations") ?? <Calm>{t("No nominations to show right now. Core reads the club's site once an hour.")}</Calm>}</>;
  return <div className="core-club-vote">
    {unreadNote(site, "nominations")}
    <div className="core-club-card core-club-vote-head">
      <span className="core-club-strong">{month ? t("{month} vote: one vote each, shared by Discord and the forum", { month }) : t("One vote each, shared by Discord and the forum")}</span>
      <span className="core-club-muted">{[opens && t("Opens {when}", { when: formatMoment(opens) }), closes && t("closes {when}", { when: formatMoment(closes) })].filter(Boolean).join(" · ")}</span>
    </div>
    <div className="core-club-vote-columns">
      {groups.map((group, index) => {
        const more = (group.count ?? group.items.length) - Math.min(group.items.length, 8);
        const rest = group.items.slice(8, 10).map((item) => item.title).join(", ");
        return <section key={group.event} className="core-club-vote-column">
          <Kicker event={group.event}>{[eventName(group), group.period].filter(Boolean).join(" · ")}</Kicker>
          <span className="core-club-quiet">{[group.count != null && t("{n} nominated", { n: group.count }), group.opens && when(group.opens)! > Date.now()
            && t("vote opens {when}", { when: formatMoment(when(group.opens)!) })].filter(Boolean).join(" · ")}</span>
          {group.items.slice(0, 8).map((item, itemIndex) => {
            const focused = active && index === col && itemIndex === at;
            const owned = !!libraryGame(games, item);
            return <div key={item.title + itemIndex} className={`core-club-vote-row${focused ? " is-focused" : ""}`} onClick={() => { setColumn(index); setRow(itemIndex); }}>
              <span className="core-club-ell"><span className="core-club-strong">{item.title}</span>{item.console && <span className="core-club-quiet"> · {item.console}</span>}</span>
              {owned && <Chip>{t("In library")}</Chip>}
              {focused && <FocusLine />}
            </div>;
          })}
          {more > 0 && <div className="core-club-vote-row is-more"><span className="core-club-ell"><span className="core-club-strong">{t("+ {n} more", { n: more })}</span>
            {rest && <span className="core-club-quiet"> · {rest}…</span>}</span></div>}
        </section>;
      })}
    </div>
  </div>;
}

// ---- Reviews ----------------------------------------------------------------------------------

function Reviews({ active, feed, site, picks, open }: PanelProps) {
  const reviews = (site?.reviews ?? []).slice(0, 4);
  const member = site?.member ?? null;
  const toRate = picks.map((pick) => ({ pick, beaten: beatenBy(member, pick) })).find((entry) => entry.beaten);
  const rated = picks.filter((pick) => pick.rating != null).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  const slots = reviews.length + (toRate ? 1 : 0);
  const [focus, setFocus] = useState(0);
  const at = Math.min(focus, Math.max(0, slots - 1));
  const reviewsPage = site?.home.links.reviews ?? `${CLUB_SITE}/reviews/`;
  const pickFor = (title: string, slug?: string | null) => picks.find((pick) => sameGame(pick, { title, slug }))
    ?? (feed?.games.find((game) => sameGame(game, { title, slug })) ? pastPick(feed!.games.find((game) => sameGame(game, { title, slug }))!) : null);

  useInput((action) => {
    if (!slots) return false;
    if (action === "up" || action === "left") return at > 0 ? setFocus(at - 1) : "edge";
    if (action === "down" || action === "right") return at < slots - 1 ? setFocus(at + 1) : "edge";
    if (action === "a") {
      if (at < reviews.length) { const pick = pickFor(reviews[at].game, reviews[at].slug); return pick ? open(pick) : openLink(reviewsPage); }
      return logCompletion(toRate?.pick ?? null);
    }
    return false;
  }, PANEL, active);
  useHints(slots ? [[["lb", "rb"], "Tabs"], ["a", "Open"]] : [[["lb", "rb"], "Tabs"]], PANEL, active);

  return <div className="core-club-reviews">
    <div className="core-club-reviews-column">
      <h2 className="core-club-h2 core-club-muted">{t("Latest reviews")}</h2>
      {unreadNote(site, "reviews")}
      {!reviews.length && !site?.unread.includes("reviews") && <Calm>{t("No reviews to show yet.")}</Calm>}
      {reviews.map((review, index) => <div key={review.game + index} className={`core-club-card core-club-review${active && at === index ? " is-focused" : ""}`} onClick={() => setFocus(index)}>
        <div className="core-club-row"><span className="core-club-strong">{review.game}</span>{review.score != null && <span className="core-club-score">{ratingText(review.score).replace(/\.0$/, "")}</span>}</div>
        <p className="core-club-muted core-club-para">“{review.text}”</p>
        {review.member && <span className="core-club-quiet">{review.member}</span>}
        {active && at === index && <FocusLine />}
      </div>)}
    </div>
    <div className="core-club-reviews-column">
      <h2 className="core-club-h2 core-club-muted">{t("Club ratings, current picks")}</h2>
      {rated.length > 0 && <div className="core-club-card core-club-ratings">
        {rated.map((pick) => <div key={pick.event + pick.title} className="core-club-rating">
          <span className="core-club-ell">{pick.title}</span>
          <span className="core-club-bar"><span style={{ width: `${Math.min(100, (pick.rating ?? 0) * 10)}%` }} /></span>
          <span className="core-club-muted">{ratingText(pick.rating)}</span>
        </div>)}
      </div>}
      {toRate && <div className={`core-club-card core-club-rate${active && at === reviews.length ? " is-focused" : ""}`} onClick={() => setFocus(reviews.length)}>
        <span className="core-club-strong">{t("Rate {game}", { game: toRate.pick.title })}</span>
        <span className="core-club-muted">{[toRate.beaten?.at && when(toRate.beaten.at) ? t("You beat it {when}", { when: formatDay(when(toRate.beaten.at)!) }) : t("You beat it"),
          t("rate it when you log it")].join(" · ")}</span>
        {active && at === reviews.length && <FocusLine />}
      </div>}
    </div>
  </div>;
}

// ---- A pick's page ----------------------------------------------------------------------------

type PickAction = { id: string; label: string; run: () => void };

function PickPage({ pick, active, site, onBack }: { pick: ClubPick; active: boolean; site: Site | null; onBack: () => void }) {
  const games = useLibraryGames();
  const match: LibraryMatch | null = libraryGame(games, pick);
  const [focus, setFocus] = useState(0);
  const actions: PickAction[] = [
    ...(match ? [{ id: "play", label: t("Play"), run: () => playPick(match) }] : []),
    ...(!pick.past ? [{ id: "log", label: t("Log completion"), run: () => logCompletion(pick) }] : []),
    ...(pick.guide ? [{ id: "guide", label: t("Guide"), run: () => openLink(pick.guide) }] : []),
    ...(pick.manual ? [{ id: "manual", label: t("Manual"), run: () => openLink(pick.manual) }] : []),
    ...(pick.retroAchievements?.url ? [{ id: "ra", label: "RetroAchievements", run: () => openLink(pick.retroAchievements?.url) }] : []),
    ...(!match && pick.page ? [{ id: "page", label: t("Club page"), run: () => openLink(pick.page) }] : []),
  ];
  const at = Math.min(focus, Math.max(0, actions.length - 1));
  const reviews = (site?.reviews ?? []).filter((review) => sameGame({ title: review.game, slug: review.slug }, pick)).slice(0, 3);
  const beaten = beatenBy(site?.member, pick);

  useInput((action) => {
    if (action === "b") return onBack();
    if (action === "left") return at > 0 ? setFocus(at - 1) : "edge";
    if (action === "right") return at < actions.length - 1 ? setFocus(at + 1) : "edge";
    if (action === "a") return actions[at]?.run();
    if (action === "x" && !pick.past) return logCompletion(pick);
    if (action === "y") return match ? showInLibrary(match) : "edge";
    if (action === "home" || action === "view" || action === "menu") return false;
    return "silent";
  }, PAGE, active);
  const hints: Hint[] = [];
  if (actions[at]) hints.push(["a", actions[at].label]);
  if (!pick.past) hints.push(["x", "Log completion"]);
  if (match) hints.push(["y", "Show in library"]);
  hints.push(["b", "Back"]);
  useHints(hints, PAGE, active);

  const months = pick.event === "month" || pick.event === "romhack" || pick.event === "season";
  const range = formatRange(pick.starts, pick.ends, months);
  const info = [pick.console, !pick.past && endsText(pick.ends).toLowerCase(), match && (match.romm ? t("in your library from RomM") : t("in your library")),
    pick.retroAchievements && t("RetroAchievements set available"), pick.year, pick.genre].filter(Boolean).join(" · ");
  const firsts = [pick.firstClear && { label: t("First clear"), value: [pick.firstClear.name, pick.firstClear.at && when(pick.firstClear.at) && formatDay(when(pick.firstClear.at)!),
    pick.firstClear.note].filter(Boolean).join(" · ") }, pick.firstHundred && { label: t("First 100%"), value: [pick.firstHundred.name,
    pick.firstHundred.at && when(pick.firstHundred.at) && formatDay(when(pick.firstHundred.at)!)].filter(Boolean).join(" · ") }].filter(Boolean) as { label: string; value: string }[];
  const stats = [pick.hours && [hoursText(pick.hours).replace(/^about /, ""), t("average to beat")], pick.beaten != null && [numberText(pick.beaten), t("beaten")],
    pick.hundred != null && [numberText(pick.hundred), t("at 100%")], pick.rating != null && [ratingText(pick.rating), t("club rating")]].filter(Boolean) as [string, string][];
  return <section className="core-club-pick" aria-label={pick.title}>
    <Art src={pick.cover} title={pick.title} inLibrary={!!match} className="core-club-pick-art" />
    <div className="core-club-pick-body">
      <Kicker event={pick.event}>{[eventName(pick), range].filter(Boolean).join(" · ")}</Kicker>
      <h1 className="core-club-pick-title">{pick.title}</h1>
      <div className="core-club-muted core-club-pick-info">{info}</div>
      {stats.length > 0 && <div className="core-club-pick-stats">{stats.map(([value, label]) => <div key={label}><div className="core-club-stat">{value}</div><div className="core-club-quiet">{label}</div></div>)}</div>}
      {(firsts.length > 0 || beaten) && <div className="core-club-pick-firsts">
        {firsts.map((first) => <span key={first.label}><span className="core-club-quiet">{first.label} </span>{first.value}</span>)}
        {beaten && <span><span className="core-club-quiet">{t("You")} </span>{t("beat it")}{beaten.at && when(beaten.at) ? ` · ${formatDay(when(beaten.at)!)}` : ""}</span>}
      </div>}
      <div className="core-club-pick-actions">
        {actions.map((action, index) => <button key={action.id} type="button" className={`btn ${index === 0 ? "btn-play" : "btn-pill"}${active && index === at ? " is-focused" : ""}`}
          onClick={action.run} onFocus={() => setFocus(index)}>{action.label}</button>)}
      </div>
      {!pick.past && <div className="core-club-card core-club-pick-card">
        <h2 className="core-club-h2">{t("Logging a completion")}</h2>
        <p className="core-club-muted core-club-para">{t("Beat it before the pick ends, then Log completion opens the club's Discord with /completed copied, ready to paste, so you can rate it too. With your RetroAchievements name, the club's bot confirms the beat and counts hardcore, 100% and play time.")}</p>
      </div>}
      {reviews.length > 0 && <div className="core-club-card core-club-pick-card">
        <h2 className="core-club-h2">{t("Reviews")}</h2>
        {reviews.map((review, index) => <div key={index} className="core-club-row"><span>“{review.text}”</span>
          <span className="core-club-muted">{[review.member, review.score != null && ratingText(review.score).replace(/\.0$/, "")].filter(Boolean).join(" · ")}</span></div>)}
      </div>}
    </div>
  </section>;
}
