// The Now playing card (1.4.0, T13NowPlaying). While a game runs, A on the Control Center's "Your game" card
// opens it out: the game, this session, time to beat ("12 / 32 hours", drawn like "31 / 50 achievements"),
// the newest unlock, and three buttons: A resumes the game, X opens its achievements, Y grows the card into
// the guide (Where am I?, the walkthrough that picks up where you stopped, Steam Community guides readable
// with the controller). With no game running, Aster's own page shows. Aster mode keeps Aster's page.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useIsPresent } from "motion/react";
import { locale, t } from "../../i18n";
import { useInput } from "../../input";
import { resumeGameWindow, useStore } from "../../store";
import type { Achievement, Game } from "../../types";
import { useHints, type Hint } from "../../components/Hints";
import { Img } from "../../components/Img";
import { AsterIcon } from "../../components/AsterIcon";
import { chooseActiveSession, GameSessionPage, useSessionAchievements } from "../../components/ControlCenterSession";
import { useHltb } from "../hltb";
import "./now-playing.css";
import { useCoreMarks } from "../shell/marks";
import {
  chaptersOf, clock, communityGuides, guideProgress, readGuide, saveGuideProgress, walkthroughs, whereAmI,
  type CommunityGuide, type GuideChapter, type GuideText, type GuideVideo,
} from "../guides/guides";

type Leave = (action: () => void, restore?: boolean, showMain?: boolean) => void;
type View = "card" | "achievements" | "guide" | "reader";

const STORES: Partial<Record<Game["source"], string>> = { steam: "Steam", xbox: "Xbox", epic: "Epic", gog: "GOG", ubisoft: "Ubisoft", ea: "EA", battlenet: "Battle.net", amazon: "Amazon" };

/** The game the Now playing card is about: a detected running game (null otherwise). */
export function useNowPlayingGame(): Game | null {
  const running = useStore((state) => state.running);
  const games = useStore((state) => state.games);
  return useMemo(() => {
    const session = chooseActiveSession(running, games);
    return session?.running.detected ? session.game : null;
  }, [running, games]);
}

/** Core's page for the "Your game" card: the Now playing card while a game runs, Aster's page otherwise. */
export function CoreGameSessionPage({ back, leave, priority, fallback }: { back: () => void; leave: Leave; priority: number; fallback: ReactNode }) {
  const core = useCoreMarks();
  const game = useNowPlayingGame();
  if (!core || !game) return <>{fallback}</>;
  return <NowPlaying key={game.id} game={game} back={back} leave={leave} priority={priority} />;
}

const unlockMs = (value?: number | null) => !value ? 0 : value < 1e12 ? value * 1000 : value;

/** The achievement bar's colour by how far along it is (the game page's tiers, 1.4.0). */
function tierFill(share: number) {
  if (share >= 1) return "linear-gradient(90deg, #E0314A, #F5C451, #4fd58b, #5AB8FF, #B44CFF)";
  if (share >= .9) return "linear-gradient(90deg, #E0314A, #F5C451)";
  if (share >= .75) return "#F5C451";
  if (share >= .5) return "#E0314A";
  return "rgb(244 244 241 / .55)";
}

function Meter({ value, total, unit, fill, note }: { value: number; total: number; unit: string; fill: string; note: string }) {
  const share = total > 0 ? Math.max(0, Math.min(1, value / total)) : 0;
  return <div className="core-np-meter">
    <div className="core-np-meter-figure"><b>{value}</b><span> / {total} {unit}</span></div>
    <span className="core-np-meter-bar" aria-hidden="true"><i style={{ width: `${share * 100}%`, background: fill }} /></span>
    <small>{note}</small>
  </div>;
}

function useSessionClock(startedAt: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return Math.max(0, Math.floor(now / 1000 - startedAt));
}

function NowPlaying({ game, back, leave, priority }: { game: Game; back: () => void; leave: Leave; priority: number }) {
  const [view, setView] = useState<View>("card");
  const [reading, setReading] = useState<CommunityGuide | null>(null);
  const achievements = useSessionAchievements(game, true);
  const list = achievements.list ?? [];
  const latest = useMemo(() => list.filter((item) => item.unlocked && item.unlockedAt)
    .sort((a, b) => unlockMs(b.unlockedAt) - unlockMs(a.unlockedAt))[0] ?? null, [list]);
  if (view === "achievements") return <GameSessionPage back={() => setView("card")} leave={leave} priority={priority} />;
  if (view === "reader" && reading) return <GuideReader guide={reading} back={() => setView("guide")} priority={priority} />;
  if (view === "guide") return <GuideView game={game} latest={latest} back={() => setView("card")} leave={leave} priority={priority}
    read={(guide) => { setReading(guide); setView("reader"); }} />;
  return <NowPlayingCard game={game} list={list} latest={latest} back={back} priority={priority}
    resume={() => leave(() => void resumeGameWindow(game.id), false)}
    achievements={() => setView("achievements")} guide={() => setView("guide")} />;
}

function NowPlayingCard({ game, list, latest, back, priority, resume, achievements, guide }: {
  game: Game; list: Achievement[]; latest: Achievement | null; back: () => void; priority: number;
  resume: () => void; achievements: () => void; guide: () => void;
}) {
  const present = useIsPresent();
  const running = useStore((state) => state.running.find((entry) => entry.id === game.id));
  const seconds = useSessionClock(running?.startedAt ?? Date.now() / 1000);
  const hltb = useHltb(game);
  const today = new Date().toDateString();
  const unlockedToday = list.filter((item) => item.unlocked && item.unlockedAt && new Date(unlockMs(item.unlockedAt)).toDateString() === today).length;
  const summary = game.achievements;
  const unlocked = summary?.unlocked ?? list.filter((item) => item.unlocked).length;
  const total = summary?.total || list.length;
  const target = hltb ? (hltb.extras || hltb.main) : 0;
  const played = Math.round(game.playtimeMinutes / 60);
  const started = running ? new Intl.DateTimeFormat(locale(), { hour: "numeric", minute: "2-digit" }).format(new Date(running.startedAt * 1000)) : null;
  const latestAgo = latest ? Math.max(1, Math.round((Date.now() - unlockMs(latest.unlockedAt)) / 60000)) : 0;
  const store = STORES[game.source];
  const where = useMemo(() => guideProgress(game), [game]);
  useInput((action, repeat) => {
    if (repeat) return "silent";
    if (action === "home") return false;
    if (action === "a") { resume(); return; }
    if (action === "x") { achievements(); return; }
    if (action === "y") { guide(); return; }
    if (action === "b") return back();
    return "silent";
  }, priority, present);
  useHints([["a", "Resume game"], ["x", "Achievements"], ["y", "Guide"], ["b", "Back"]], priority, present);
  const left = total ? total - unlocked : 0;
  return <section className="core-np" aria-label={t("Now playing")}>
    <div className="core-np-banner">
      <Img className="core-np-banner-art" srcs={[...game.art.hero, ...game.art.cover]} />
      <div className="core-np-banner-top"><span className="core-np-label">{t("Now playing")}</span>{store && <span className="core-np-chip">{store}</span>}</div>
      <strong className="core-np-title">{game.name}</strong>
      <div className="core-np-session">
        <span className="core-np-live"><i aria-hidden="true" />{t("{time} this session", { time: clock(seconds) })}</span>
        {started && <span>{t("Started {time}", { time: started })}</span>}
        {unlockedToday > 0 && <span className="core-np-today"><AsterIcon name="trophy" />{t("{n} today", { n: unlockedToday })}</span>}
      </div>
    </div>
    <div className="core-np-body">
      <div className="core-np-meters">
        {target > 0 ? <Meter value={played} total={Math.round(target)} unit={t("hours")} fill="#f4f4f1"
          note={hltb?.extras ? t("Main + extras, from HowLongToBeat") : t("Main story, from HowLongToBeat")} />
          : <div className="core-np-meter is-empty"><small>{t("No time to beat for this one yet")}</small></div>}
        {total > 0 ? <Meter value={unlocked} total={total} unit={t("achievements")} fill={tierFill(unlocked / total)}
          note={`${Math.round(100 * unlocked / total)}%`} />
          : <div className="core-np-meter is-empty"><small>{t("No achievements to count")}</small></div>}
      </div>
      {latest && <div className="core-np-latest">
        <span className="core-np-latest-icon">{latest.icon ? <Img srcs={[latest.icon]} /> : <AsterIcon name="trophy" />}</span>
        <span className="core-np-latest-copy"><strong>{latest.name}</strong>
          <small>{latestAgo < 600 ? t("Unlocked {n} minutes ago", { n: latestAgo }) : t("Your newest unlock")}</small></span>
        {latest.rarity != null && latest.rarity < 10 && <span className="core-np-rare">{t("RARE")}</span>}
        {latest.rarity != null && <span className="core-np-rarity">{Math.round(latest.rarity * 10) / 10}%</span>}
      </div>}
      <div className="core-np-keys">
        <NpKey glyph="a" title={t("Resume game")} note={t("Back to the game")} primary />
        <NpKey glyph="x" title={t("Achievements")} note={left ? t("{n} still to get", { n: left }) : total ? t("All of them. Well played.") : t("What it tracks")} />
        <NpKey glyph="y" title={t("Guide")} note={where.chapter != null ? t("Picks up at part {n}", { n: where.chapter + 1 }) : t("Walkthrough and guides")} />
      </div>
    </div>
  </section>;
}

function NpKey({ glyph, title, note, primary = false }: { glyph: "a" | "x" | "y"; title: string; note: string; primary?: boolean }) {
  return <div className={`core-np-key${primary ? " is-primary" : ""}`}>
    <span className="core-np-key-glyph">{glyph.toUpperCase()}</span>
    <span className="core-np-key-copy"><strong>{title}</strong><small>{note}</small></span>
  </div>;
}

// ---- The guide, inside the same card ----

type Item = { id: string; act: () => void };

function GuideView({ game, latest, back, leave, priority, read }: {
  game: Game; latest: Achievement | null; back: () => void; leave: Leave; priority: number; read: (guide: CommunityGuide) => void;
}) {
  const present = useIsPresent();
  const hltb = useHltb(game);
  const [videos, setVideos] = useState<GuideVideo[] | null>(null);
  const [chapters, setChapters] = useState<GuideChapter[]>([]);
  const [guides, setGuides] = useState<CommunityGuide[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const progress = useMemo(() => guideProgress(game), [game]);
  const video = videos?.find((item) => item.id === progress.video) ?? videos?.[0] ?? null;
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    void walkthroughs(game).then((found) => { if (live) setVideos(found); }, () => { if (live) { setVideos([]); setFailed(true); } });
    if (game.source === "steam" && game.steamAppId) {
      void communityGuides(game.steamAppId).then((found) => { if (live) setGuides(found); }, () => { if (live) setGuides([]); });
    } else setGuides([]);
    return () => { live = false; };
  }, [game]);
  useEffect(() => {
    if (!video) return;
    let live = true;
    void chaptersOf(video.id).then((found) => { if (live) setChapters(found); }, () => { if (live) setChapters([]); });
    return () => { live = false; };
  }, [video?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const where = dismissed ? null : whereAmI(chapters, latest?.name, game.playtimeMinutes / 60, hltb?.main);
  const watch = (chapter?: number) => {
    if (!video) return;
    saveGuideProgress(game, { video: video.id, ...(chapter != null ? { chapter } : {}) });
    leave(() => useStore.setState({ youtubeSiteOpen: true, youtubeSiteBackground: false, youtubeSiteVideo: video.id, overlay: null }), false, true);
  };
  const items: Item[] = [
    ...(where ? [{ id: "where:jump", act: () => watch(where.index) }, { id: "where:not", act: () => setDismissed(true) }] : []),
    ...(video ? [{ id: "video", act: () => watch(progress.chapter) }] : []),
    ...chapters.map((_, index) => ({ id: `chapter:${index}`, act: () => watch(index) })),
    ...(guides ?? []).map((guide) => ({ id: `guide:${guide.id}`, act: () => read(guide) })),
  ];
  const rows = items.filter((item) => item.id !== "where:not");
  const current = items.find((item) => item.id === focus) ?? items[0];
  useEffect(() => {
    list.current?.querySelector(".is-focused")?.scrollIntoView({ block: "nearest" });
  }, [current?.id]);
  useInput((action, repeat) => {
    if (action === "home") return false;
    if (action === "b") { if (!repeat) back(); return; }
    if (action === "x") { if (where) setFocus("where:jump"); return where ? undefined : "edge"; }
    if (!current) return action === "a" ? "edge" : "silent";
    if (action === "a") { if (!repeat) current.act(); return; }
    if (action === "left" || action === "right") {
      if (current.id === "where:jump" && action === "right") return setFocus("where:not");
      if (current.id === "where:not" && action === "left") return setFocus("where:jump");
      return "edge";
    }
    if (action === "up" || action === "down") {
      const at = rows.findIndex((item) => item.id === (current.id === "where:not" ? "where:jump" : current.id));
      const next = rows[at + (action === "up" ? -1 : 1)];
      return next ? setFocus(next.id) : "edge";
    }
    return "silent";
  }, priority, present);
  useHints([["a", current?.id.startsWith("guide:") ? "Read" : current?.id === "where:not" ? "Hide" : "Open"],
    ...(where ? [["x", "Where am I?"] as Hint] : []), ["b", "Back to the card"]], priority, present);
  const focused = (id: string) => current?.id === id ? " is-focused" : "";
  const running = useStore((state) => state.running.find((entry) => entry.id === game.id));
  const seconds = useSessionClock(running?.startedAt ?? Date.now() / 1000);
  return <section className="core-np is-guide" aria-label={t("Guide")}>
    <div className="core-np-guide-head">
      <AsterIcon name="books" /><b>{t("Guide")}</b><span>{game.name} · {t("{time} this session", { time: clock(seconds) })}</span>
    </div>
    <div className="core-np-guide-body" ref={list}>
      {where && <div className="core-np-where">
        <span className="core-np-where-pin"><AsterIcon name="weatherLocation" /></span>
        <span className="core-np-where-copy">
          <small>{t("Where am I?")}</small>
          <strong>{t("Probably: {chapter}", { chapter: chapters[where.index]?.title ?? "" })}</strong>
          <span>{where.reason === "unlock" && latest ? t("Last unlock: {name}", { name: latest.name })
            : t("Going by your hours against HowLongToBeat's main story")}</span>
        </span>
        <span className="core-np-where-buttons">
          <button type="button" tabIndex={-1} className={`core-np-pill${focused("where:jump")}`} onClick={() => watch(where.index)}>{t("Jump to it")}</button>
          <button type="button" tabIndex={-1} className={`core-np-pill is-quiet${focused("where:not")}`} onClick={() => setDismissed(true)}>{t("Not there yet")}</button>
        </span>
      </div>}
      <div className="core-np-section">
        <div className="core-np-section-head"><b>{t("Walkthrough")}</b><span>{t("YouTube · picks up where you stopped")}</span></div>
        {videos === null ? <p className="core-np-quiet">{t("Looking for a walkthrough…")}</p>
          : !video ? <p className="core-np-quiet">{failed ? t("YouTube didn't answer. Try again in a bit.") : t("No walkthrough found for this one.")}</p>
          : <div className="core-np-walk">
            <button type="button" tabIndex={-1} className={`core-np-video${focused("video")}`} onClick={() => watch(progress.chapter)}>
              <span className="core-np-video-art"><Img srcs={[`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`]} /><span className="core-np-chip">YouTube</span></span>
              <span className="core-np-video-copy"><strong>{video.title}</strong>
                <small>{[video.channel, video.seconds ? clock(video.seconds) : null].filter(Boolean).join(" · ")}</small>
                {progress.chapter != null && chapters[progress.chapter] && <small className="core-np-resume">{t("Resume at {time}", { time: clock(chapters[progress.chapter].at) })}</small>}
              </span>
            </button>
            <div className="core-np-chapters">
              {chapters.map((chapter, index) => <button key={index} type="button" tabIndex={-1}
                className={`core-np-chapter${focused(`chapter:${index}`)}${progress.chapter != null && index < progress.chapter ? " is-done" : ""}${where?.index === index ? " is-here" : ""}`}
                onClick={() => watch(index)}>
                <span className="core-np-chapter-n">{index + 1}</span><strong>{chapter.title}</strong>
                {where?.index === index && <span className="core-np-here">{t("You are here")}</span>}
                <time>{clock(chapter.at)}</time>
              </button>)}
            </div>
          </div>}
      </div>
      {(guides === null || guides.length > 0) && <div className="core-np-section">
        <div className="core-np-section-head"><b>{t("Guides")}</b><span>{t("Read here with the controller")}</span></div>
        {guides === null ? <p className="core-np-quiet">{t("Reading Steam Community…")}</p>
          : guides.slice(0, 8).map((guide) => <button key={guide.id} type="button" tabIndex={-1} className={`core-np-guide${focused(`guide:${guide.id}`)}`} onClick={() => read(guide)}>
            <AsterIcon name="books" />
            <span className="core-np-guide-copy"><strong>{guide.title}</strong><small>{["Steam Community", guide.author, guide.summary].filter(Boolean).join(" · ")}</small></span>
            {guide.rating != null && <span className="core-np-rating">★ {guide.rating}</span>}
          </button>)}
      </div>}
    </div>
  </section>;
}

function GuideReader({ guide, back, priority }: { guide: CommunityGuide; back: () => void; priority: number }) {
  const present = useIsPresent();
  const [text, setText] = useState<GuideText | null | false>(null);
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    void readGuide(guide.id).then((value) => { if (live) setText(value); }, () => { if (live) setText(false); });
    return () => { live = false; };
  }, [guide.id]);
  const jump = (direction: -1 | 1) => {
    const root = page.current;
    if (!root) return;
    const heads = Array.from(root.querySelectorAll<HTMLElement>("h3"));
    const top = root.scrollTop + 4;
    const target = direction > 0 ? heads.find((head) => head.offsetTop > top + 4) : [...heads].reverse().find((head) => head.offsetTop < top - 4);
    if (target) root.scrollTo({ top: target.offsetTop - 8, behavior: "smooth" });
  };
  useInput((action) => {
    if (action === "home") return false;
    if (action === "b") return back();
    const root = page.current;
    if (action === "up" || action === "down") { root?.scrollBy({ top: (action === "up" ? -1 : 1) * root.clientHeight * .4, behavior: "smooth" }); return "silent"; }
    if (action === "lb" || action === "rb") { jump(action === "lb" ? -1 : 1); return "silent"; }
    return "silent";
  }, priority, present);
  useHints([["dpad", "Scroll", true], [["lb", "rb"], "Sections", true], ["b", "Back"]], priority, present);
  return <section className="core-np is-guide is-reader" aria-label={guide.title}>
    <div className="core-np-guide-head"><AsterIcon name="books" /><b>{guide.title}</b><span>Steam Community</span></div>
    <div className="core-np-reader" ref={page}>
      {text === null ? <p className="core-np-quiet">{t("Opening the guide…")}</p>
        : text === false || !text.sections.length ? <p className="core-np-quiet">{t("This guide couldn't be read here.")}</p>
        : text.sections.map((section, index) => <div key={index} className="core-np-reader-section">
          {section.title && <h3>{section.title}</h3>}
          {section.text.split(/\n{2,}/).map((paragraph, at) => <p key={at}>{paragraph}</p>)}
        </div>)}
    </div>
  </section>;
}

