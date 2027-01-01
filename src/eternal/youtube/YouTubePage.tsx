// Core 4.0.0 (drawing 43 M35YouTube, signed off 29 Dec): YouTube, a page of Core's own beside Stremio.
// Tabs on L1/R1: Home (Keep watching, New from your subscriptions, Watch later), Subscriptions, Watch later, and All of
// YouTube (YouTube's own TV page, for the rest). A plays the video in YouTube's own player, so Premium and his history carry
// on; X on a video: save to Watch later, a small window (picture in picture), not interested. Lists: youtube.ts.
// Core 4.1.0 (drawing 107 M41Tube): six more rows on Home (For you, Live now, the channels he watches most, Ten minutes, More
// like what he just watched, his playlists), a channel and a playlist as pages of Core's own, and Start: his rows. The focus is
// kept by card, so after a video (or a list read again) he is back on the same one.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useHints } from "../../components/Hints";
import { Img } from "../../components/Img";
import { AsterIcon } from "../../components/AsterIcon";
import { t } from "../../i18n";
import { Layer, useInput } from "../../input";
import { sound } from "../../sound";
import { toast } from "../../store";
import { useMeanings } from "../controls/useMeanings";
import { openInPip } from "../media/pipPlayer";
import { setEternal, useEternal } from "../settings";
import { useReducedMotionSetting } from "../shell/marks";
import { OptionsSheet, SHEET_ICONS } from "../ui/OptionsSheet";
import { channelLine, channelRows, clock, findCard, freshHidden, gridRows, homeRows, minutesLeft, rowShift, shown, shownMore, startedLine, step, YT_TABS, type YtChannel, type YtPlaylist,
  type YtRow, type YtTab, type YtVideo } from "./rules";
import { rowName, RowsSheet } from "./RowsSheet";
import { notInterested, openAllOfYouTube, playYouTube, readChannel, readPlaylist, refreshYouTube, saveForLater, useYouTube, type YtChannelPage } from "./youtube";
import { useCoreShell } from "../controls/state";
import "./youtube.css";

/** A page on top of the tabs: a channel's, or a playlist's. `from` is where B goes back to. */
type Sub = ({ kind: "channel"; channel: Pick<YtChannel, "id" | "name" | "thumb">; page: YtChannelPage | null } | { kind: "playlist"; list: YtPlaylist; videos: YtVideo[] | null })
  & { failed?: boolean };
type At = { row: number; col: number; want: { row: string; item: string } | null };
const START: At = { row: 0, col: 0, want: null };
/** A channel's round, without a face: its first letter on a colour of its own, as drawn. */
const TINTS = ["#9A4A2C", "#1F6168", "#8A2340", "#8F5B1E", "#0E5A7A", "#3A4463", "#5A2A70"];
const tint = (id: string) => TINTS[[...id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % TINTS.length];

function Card({ video, big, focused, keep, onPick }: { video: YtVideo; big: boolean; focused: boolean; keep: boolean; onPick: () => void }) {
  const art = [video.thumb, `https://i.ytimg.com/vi/${video.id}/mqdefault.jpg`].filter((src): src is string => !!src);
  return <button type="button" className={`core-yt-card${big ? " is-big" : ""}${focused ? " is-focused" : ""}`} onClick={onPick}>
    <span className="core-yt-art">
      <Img srcs={art} lazy className="core-yt-img" fallback={<span className="core-yt-art-none">{video.title}</span>} />
      <span className="core-yt-shade" aria-hidden="true" />
      {video.live ? <span className="core-yt-badge is-live">{t("Live")}</span> : keep ? <span className="core-yt-badge">{t("{m} min left", { m: minutesLeft(video) })}</span>
        : video.seconds > 0 && <span className="core-yt-badge">{clock(video.seconds)}</span>}
      {(keep || !!video.progress && video.progress > .02) && <span className="core-yt-progress" aria-hidden="true"><b style={{ width: `${Math.round((video.progress ?? 0) * 100)}%` }} /></span>}
    </span>
    <span className="core-yt-title">{video.title}</span>
    <span className="core-yt-sub">{keep ? video.channel : channelLine(video)}</span>
  </button>;
}

function Face({ channel }: { channel: Pick<YtChannel, "id" | "name" | "thumb"> }) {
  const letter = <span className="core-yt-letter" style={{ background: tint(channel.id) }}>{[...channel.name][0]?.toUpperCase() ?? ""}</span>;
  return channel.thumb ? <Img srcs={[channel.thumb]} lazy className="core-yt-img" fallback={letter} /> : letter;
}

function ChannelCard({ channel, focused, onPick }: { channel: YtChannel; focused: boolean; onPick: () => void }) {
  return <button type="button" className={`core-yt-channel${focused ? " is-focused" : ""}`} onClick={onPick}>
    <span className="core-yt-face"><Face channel={channel} /></span>
    {channel.live && <span className="core-yt-live">{t("Live")}</span>}
    <span className="core-yt-channel-name">{channel.name}</span>
  </button>;
}

function PlaylistCard({ list, focused, onPick }: { list: YtPlaylist; focused: boolean; onPick: () => void }) {
  return <button type="button" className={`core-yt-card${focused ? " is-focused" : ""}`} onClick={onPick}>
    <span className="core-yt-art"><Img srcs={list.thumb ? [list.thumb] : []} lazy className="core-yt-img" fallback={<span className="core-yt-art-none">{list.title}</span>} />
      <span className="core-yt-shade" aria-hidden="true" /></span>
    <span className="core-yt-title">{list.title}</span>
    <span className="core-yt-sub">{list.count}</span>
  </button>;
}

function YouTubePageInner({ active }: { active: boolean }) {
  const away = useCoreShell((state) => state.navigationBusy); // 4.1.0: Orbit is on the line
  const { lists, more, likeOf, signedIn, missing, loading, failed } = useYouTube();
  const savedTab = useEternal("youtubeTab");
  const hiddenSaved = useEternal("youtubeHidden");
  const reduced = useReducedMotionSetting();
  const [tab, setTab] = useState<YtTab>(savedTab ?? "home");
  const rowPrefs = useEternal("youtubeRows");
  const [at, setAt] = useState<At>(START);
  const [sub, setSub] = useState<Sub | null>(null);
  const back = useRef<At>(START);
  const [rowsSheet, setRowsSheet] = useState(false);
  const [sheet, setSheet] = useState<YtVideo | null>(null);
  const page = useRef<HTMLDivElement>(null);

  useEffect(() => { if (active) void refreshYouTube(); }, [active]);
  const visible = useMemo(() => shown(lists, freshHidden(hiddenSaved, Date.now())), [lists, hiddenSaved]);
  const extra = useMemo(() => shownMore(more, freshHidden(hiddenSaved, Date.now())), [more, hiddenSaved]);
  const channelPage = useMemo(() => sub?.kind === "channel" && sub.page ? channelRows(sub.channel.id, sub.page, visible.keep) : null, [sub, visible]);
  const rows: YtRow[] = useMemo(() => {
    const grid = (id: string, title: string, list: YtVideo[]) => gridRows(list, 4).map((items, n): YtRow => ({ id: `${id}:${n}`, title: n === 0 ? title : "", kind: "video", items, big: false }));
    if (sub) return sub.kind === "channel" ? channelPage?.rows ?? [] : grid("list", "", sub.videos ?? []);
    if (tab === "home") return homeRows(visible, extra, rowPrefs, likeOf);
    if (tab === "subscriptions" || tab === "later") {
      return grid(tab, t(tab === "later" ? "Watch later" : "New from your subscriptions"), tab === "later" ? visible.later : visible.subscriptions);
    }
    return [];
  }, [tab, visible, extra, rowPrefs, likeOf, sub, channelPage]);
  const lengths = rows.map((row) => row.items.length);
  const { row, col } = findCard(rows, at.want, at);
  const here = rows[row];
  const current: YtVideo | null = here?.kind === "video" ? here.items[col] ?? null : null;
  const isKeep = (video: YtVideo) => !!video.progress && video.progress > 0.02 && video.progress < 0.95;
  const goTo = (next: { row: number; col: number }) => setAt({ ...next, want: rows[next.row]?.items[next.col] ? { row: rows[next.row].id, item: rows[next.row].items[next.col].id } : null });

  // The row in focus stays in view: the page scrolls by whole rows, smoothly (instantly with Reduce Motion).
  const home = tab === "home" && !sub; // 4.1.0: the row he is on sits at the top, so the next ones show below it
  useLayoutEffect(() => {
    const node = page.current?.querySelector<HTMLElement>(`[data-row="${row}"]`);
    node?.scrollIntoView({ block: row === 0 || home ? "start" : "nearest", behavior: reduced ? "instant" : "smooth" });
  }, [row, tab, reduced, sub]);

  const openSub = (next: Sub) => {
    sound.open();
    back.current = { row, col, want: here?.items[col] ? { row: here.id, item: here.items[col].id } : null };
    setSub(next);
    setAt(START);
    const mine = (now: Sub | null) => !!now && now.kind === next.kind && (now.kind === "channel" ? now.channel.id === (next as typeof now).channel.id : now.list.id === (next as typeof now).list.id);
    if (next.kind === "channel") void readChannel(next.channel.id).then((page) => setSub((now) => mine(now) ? { ...now!, channel: { ...next.channel, name: page.channel.name || next.channel.name,
      thumb: page.channel.thumb ?? next.channel.thumb }, page } as Sub : now), () => setSub((now) => mine(now) ? { ...now!, failed: true } : now));
    else void readPlaylist(next.list.id).then((videos) => setSub((now) => mine(now) ? { ...now!, videos } as Sub : now), () => setSub((now) => mine(now) ? { ...now!, failed: true } : now));
  };
  const openChannel = (channel: Pick<YtChannel, "id" | "name" | "thumb">) => openSub({ kind: "channel", channel, page: null });
  const closeSub = () => { sound.back(); setSub(null); setAt(back.current); };
  const changeTab = (side: number) => {
    if (sub) { sound.edge(); return "silent" as const; }
    const index = YT_TABS.findIndex((entry) => entry.id === tab);
    const next = YT_TABS[index + (side > 0 ? 1 : -1)];
    if (!next) { sound.edge(); return "silent" as const; }
    sound.move();
    setTab(next.id);
    setAt(START);
    void setEternal({ youtubeTab: next.id });
    return "silent" as const;
  };
  const play = (video: YtVideo) => { sound.open(); playYouTube(video, isKeep(video)); };
  const pick = (r: number, c: number) => {
    const entry = rows[r];
    if (entry?.kind === "video" && entry.items[c]) play(entry.items[c]);
    else if (entry?.kind === "channel" && entry.items[c]) openChannel(entry.items[c]);
    else if (entry?.kind === "playlist" && entry.items[c]) openSub({ kind: "playlist", list: entry.items[c], videos: null });
  };
  const live = active && !sheet && !rowsSheet;
  useMeanings("screen", {
    tabs: changeTab,
    select: () => {
      if (tab === "all" && !sub) { openAllOfYouTube(); return; }
      pick(row, col);
    },
    ...(sub ? { back: closeSub } : {}),
    more: () => { if (tab === "home" && !sub) { sound.open(); setRowsSheet(true); } else sound.edge(); },
    options: () => { if (current) { sound.open(); setSheet(current); } else sound.edge(); },
  }, Layer.view + 1, live);
  useInput((action) => {
    if (action !== "up" && action !== "down" && action !== "left" && action !== "right") return false;
    const next = step({ row, col }, action, lengths);
    if (!next) return "edge";
    sound.move();
    goTo(next);
  }, Layer.view + 1, live && (tab !== "all" || !!sub));
  useHints(tab === "all" && !sub ? [["a", "Open YouTube"], [["lb", "rb"], "Tabs"]] : sub ? [["a", "Play"], ["x", "Options"], ["b", "Back"]] : [["a", current ? "Play" : "Open"], ["x", "Options"], ["menu", "More"], [["lb", "rb"], "Tabs"]], Layer.view + 1, live);

  const empty = (() => {
    if (sub) return sub.failed ? t("YouTube didn't hand this page over just now.") : sub.kind === "channel" ? sub.page ? rows.length ? null : t("No videos here yet.") : t("Reading the channel…")
      : sub.videos ? rows.length ? null : t("No videos here yet.") : t("Reading the playlist…");
    if (tab === "all") return null;
    if (loading && !lists.keep.length && !lists.subscriptions.length && !lists.later.length) return t("Reading your YouTube…");
    if (signedIn === false) return t("Sign in on YouTube's own page first: All of YouTube opens it, and it signs in from your phone.");
    if (failed || missing.length === 3) return t("YouTube's lists couldn't be read just now. All of YouTube still works.");
    if (!rows.length) return tab === "later" ? t("Nothing saved for later yet. X on a video saves it.") : t("Nothing new from your subscriptions.");
    return null;
  })();
  const partly = !empty && missing.length > 0 && missing.length < 3 && tab === "home" && !sub;

  return <div className="core-yt" ref={page}>
    {sub ? <header className="core-yt-sub-head" key={sub.kind}>
      {sub.kind === "channel" && <span className="core-yt-face"><Face channel={sub.channel} /></span>}
      <span><h1>{sub.kind === "channel" ? sub.channel.name : sub.list.title}</h1>
        <small>{sub.kind === "channel" ? t(startedLine(channelPage?.started ?? 0)) : sub.list.count}</small></span>
    </header> : <nav className="core-yt-tabs" data-away={away || undefined} aria-label={t("YouTube")}>
      <span className="core-yt-shoulder" aria-hidden="true">L1</span>
      {YT_TABS.map((entry) => <span key={entry.id} className={`core-yt-tab${entry.id === tab ? " is-active" : ""}`}>{t(entry.label)}</span>)}
      <span className="core-yt-shoulder" aria-hidden="true">R1</span>
    </nav>}
    {tab === "all" && !sub ? <section className="core-yt-all">
      <button type="button" className={`core-yt-allcard${live ? " is-focused" : ""}`} onClick={openAllOfYouTube}>
        <span className="core-yt-mark"><AsterIcon name="youtube" /></span>
        <span className="core-yt-all-title">{t("All of YouTube")}</span>
        <span className="core-yt-all-sub">{t("YouTube's own TV page, for everything else. Its player plays every video, so Premium and your history carry on.")}</span>
      </button>
    </section> : empty ? <p className={`core-yt-empty${sub ? " is-sub" : ""}`}>{empty}</p> : <div className={`core-yt-rows${sub ? " is-sub" : ""}`} key={sub ? "sub" : tab}>
      {rows.map((entry, r) => <section key={entry.id} data-row={r} className={`core-yt-row${entry.big ? " is-big" : ""}${entry.title ? "" : " is-untitled"}`}>
        {entry.title && <h2 className="core-yt-head">{rowName(entry.title)}{entry.note && <small>{t(entry.note)}</small>}</h2>}
        <div className="core-yt-track" style={{ translate: tab === "home" || sub ? `calc(${-rowShift(r === row ? col : 0, entry.big, entry.kind === "channel")} * var(--core-yt-step${entry.kind === "channel" ? "-channel" : entry.big ? "-big" : ""})) 0` : undefined }}>
          {entry.items.map((item, c) => {
            const props = { focused: live && r === row && c === col, onPick: () => { goTo({ row: r, col: c }); pick(r, c); } };
            return entry.kind === "channel" ? <ChannelCard key={item.id} channel={item as YtChannel} {...props} /> : entry.kind === "playlist" ? <PlaylistCard key={item.id} list={item as YtPlaylist} {...props} />
              : <Card key={item.id} video={item as YtVideo} big={entry.big} keep={entry.id === "keep" || entry.id === "started"} {...props} />;
          })}
        </div>
      </section>)}
      {partly && <p className="core-yt-note">{t("Some of your lists couldn't be read just now; the rest are here.")}</p>}
    </div>}
    <OptionsSheet open={!!sheet} title={sheet?.title} context={sheet ? channelLine(sheet) : undefined} onClose={() => setSheet(null)} sections={[{ rows: sheet ? [
      { id: "later", label: t("Save to Watch later"), sub: t("In your YouTube account"), icon: SHEET_ICONS.library, run: () => {
        const video = sheet;
        setSheet(null);
        void saveForLater(video.id).then((result) => toast(result === "saved" ? t("Saved to Watch later.") : result === "unconfirmed"
          ? t("Sent to Watch later. YouTube hasn't shown it there yet.") : t("Couldn't save it to Watch later just now."), result === "failed" ? "warn" : result === "saved" ? "good" : "info"));
      } },
      { id: "pip", label: t("Small window"), sub: t("Keeps playing in a corner while you do other things"), icon: SHEET_ICONS.play, run: () => {
        const video = sheet;
        setSheet(null);
        void openInPip({ kind: "youtube", id: video.id, at: isKeep(video) ? Math.floor(video.seconds * (video.progress ?? 0)) : 0, title: video.title, art: video.thumb }, "youtube-page");
      } },
      ...(sheet.channelId && sub?.kind !== "channel" ? [{ id: "channel", label: t("Go to {name}", { name: sheet.channel || t("the channel") }), sub: t("Its page, in Core"), icon: SHEET_ICONS.library, chevron: true, run: () => {
        const { channelId, channel } = sheet;
        setSheet(null);
        openChannel({ id: channelId!, name: channel, thumb: null });
      } }] : []),
      { id: "not", label: t("Not interested"), sub: t("Gone from here; YouTube is told too when it offers that"), icon: SHEET_ICONS.eye, run: () => {
        const video = sheet;
        setSheet(null);
        void notInterested(video.id);
      } },
    ] : [] }]} />
    <RowsSheet open={rowsSheet} onClose={() => setRowsSheet(false)} />
  </div>;
}

export const YouTubePage = memo(YouTubePageInner);
