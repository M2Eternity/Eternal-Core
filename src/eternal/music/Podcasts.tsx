// Music › Podcasts (Core 1.4.0, T13MusicLibrary): shows you follow, Continue listening, new episodes with New,
// Played and time-left marks, and the playback speed. A show opens its page (Follow, every episode). Shows are
// found through Search (Y). X marks an episode played or not.
import { useEffect, useMemo, useState } from "react";
import { MusicTransportIcon } from "../../components/MusicTransportIcon";
import { t } from "../../i18n";
import { toast } from "../../store";
import { CheckIcon, GaugeIcon } from "./icons";
import { jumpPodcast, length, playEpisode, podcastFeed, timeLeft, togglePodcast, usePodcastPlayer, type PodcastEpisode, type PodcastFeed } from "./podcastPlayer";
import { markPlayed, nextSpeed, toggleFollow, useMusicMemory, type PodcastShow } from "./state";
import { Art, Empty, Pill, Section, SongRow, Tile, useFocusProps } from "./ui";

type Listed = PodcastEpisode & { show: PodcastShow };
const DAY = 86_400_000;

function when(published?: string | null) {
  const at = published ? Date.parse(published) : NaN;
  if (!Number.isFinite(at)) return "";
  const days = Math.floor((Date.now() - at) / DAY);
  if (days <= 0) return t("Today");
  if (days === 1) return t("Yesterday");
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** The New, Played or time-left mark of an episode. */
function Mark({ episode }: { episode: Listed }) {
  const played = useMusicMemory((state) => !!state.played[episode.id]);
  const progress = useMusicMemory((state) => state.progress[episode.id]);
  if (played) return <span className="cm-mark is-played"><CheckIcon size={16} />{t("Played")}</span>;
  if (progress?.duration) return <span className="cm-mark"><span className="cm-bar"><i style={{ width: `${Math.round(progress.position / progress.duration * 100)}%` }} /></span>{timeLeft(progress.position, progress.duration)}</span>;
  const fresh = episode.published && Date.now() - Date.parse(episode.published) < 7 * DAY;
  return fresh ? <span className="cm-mark is-new"><i />{t("New")}</span> : <span className="cm-mark">{length(episode.duration)}</span>;
}

export function useFollowedEpisodes(shows: PodcastShow[], active: boolean) {
  const [feeds, setFeeds] = useState<Record<string, PodcastFeed>>({});
  useEffect(() => {
    if (!active) return;
    let live = true;
    for (const show of shows) {
      void podcastFeed(show.feed).then((feed) => { if (live) setFeeds((before) => ({ ...before, [show.feed]: feed })); }, () => {});
    }
    return () => { live = false; };
  }, [active, shows]);
  return useMemo(() => shows.flatMap((show) => (feeds[show.feed]?.episodes ?? []).slice(0, 6).map((episode) => ({ ...episode, show })))
    .sort((a, b) => (Date.parse(b.published ?? "") || 0) - (Date.parse(a.published ?? "") || 0)), [feeds, shows]);
}

export function MusicPodcasts({ active, openShow, setOpenShow }: { active: boolean; openShow: PodcastShow | null; setOpenShow: (show: PodcastShow | null) => void }) {
  const shows = useMusicMemory((state) => state.shows);
  const speed = useMusicMemory((state) => state.speed);
  const progress = useMusicMemory((state) => state.progress);
  const episodes = useFollowedEpisodes(shows, active && !openShow);
  const listening = Object.entries(progress).sort((a, b) => b[1].at - a[1].at).slice(0, 3);

  if (openShow) return <ShowPage show={openShow} active={active} back={() => setOpenShow(null)} />;
  return <div className="cm-podcasts">
    <NowPlayingEpisode />
    <div className="cm-filters">
      <Pill id="pod:speed" onPress={() => toast(`${t("Playback speed")} ${nextSpeed()}×`, "info")}><GaugeIcon size={18} />{speed}×</Pill>
      <span className="cm-count">{t("Playback speed")}</span>
    </div>
    {!shows.length && <Empty title={t("No shows yet")}>{t("Press Y to search for one, then follow it from its page.")}</Empty>}
    {shows.length > 0 && <Section title={t("Shows you follow")} note={`${shows.length} ${t(shows.length === 1 ? "show" : "shows")}`}>
      <div className="cm-rail cinema-rail">
        {shows.map((show) => <Tile key={show.feed} id={`show:${show.feed}`} title={show.title} subtitle={show.author ?? undefined} art={show.art} onPress={() => setOpenShow(show)} />)}
      </div>
    </Section>}
    {listening.length > 0 && <Section title={t("Continue listening")}>
      <div className="cm-list">
        {listening.map(([id, item]) => <SongRow key={id} id={`pc:${id}`} title={item.title} subtitle={item.show} art={item.art}
          trailing={<span className="cm-mark">{timeLeft(item.position, item.duration)}</span>}
          onPress={() => playEpisode({ id, title: item.title, show: item.show, art: item.art, audio: item.audio })} />)}
      </div>
    </Section>}
    {episodes.length > 0 && <Section title={t("New episodes")}>
      <div className="cm-list">
        {episodes.slice(0, 24).map((episode) => <EpisodeRow key={episode.show.feed + episode.id} episode={episode} />)}
      </div>
    </Section>}
  </div>;
}

function EpisodeRow({ episode }: { episode: Listed }) {
  const played = useMusicMemory((state) => !!state.played[episode.id]);
  return <SongRow id={`ep:${episode.id}`} title={episode.title} subtitle={[episode.show.title, when(episode.published), length(episode.duration)].filter(Boolean).join(" · ")}
    art={episode.art ?? episode.show.art} dim={played} trailing={<Mark episode={episode} />}
    onPress={() => playEpisode({ id: episode.id, title: episode.title, show: episode.show.title, art: episode.art ?? episode.show.art, audio: episode.audio })} />;
}

/** X on an episode row: played or not. Answers whether the key was an episode. */
export function toggleEpisodePlayed(key: string) {
  if (!key.startsWith("ep:")) return false;
  const id = key.slice(3);
  const played = !useMusicMemory.getState().played[id];
  markPlayed(id, played);
  toast(played ? t("Marked as played") : t("Marked as not played"), "info");
  return true;
}

function ShowPage({ show, active, back }: { show: PodcastShow; active: boolean; back: () => void }) {
  const following = useMusicMemory((state) => state.shows.some((item) => item.feed === show.feed));
  const [feed, setFeed] = useState<PodcastFeed | null | undefined>();
  useEffect(() => {
    if (!active) return;
    let live = true;
    void podcastFeed(show.feed).then((value) => { if (live) setFeed(value); }, () => { if (live) setFeed(null); });
    return () => { live = false; };
  }, [active, show.feed]);
  const full: PodcastShow = { ...show, art: show.art ?? feed?.art ?? null, author: show.author ?? feed?.author ?? null };
  return <div className="cm-podcasts cm-show">
    <header className="cm-show-head">
      <Art src={full.art} />
      <div>
        <h2>{feed?.title ?? show.title}</h2>
        {full.author && <p className="cm-muted">{full.author}</p>}
        {feed?.description && <p className="cm-show-about">{feed.description}</p>}
        <div className="cm-actions">
          <Pill id="show:follow" active={following} onPress={() => toggleFollow(full)}>{following ? t("Following") : t("Follow")}</Pill>
          <Pill id="show:back" onPress={back}>{t("Back")}</Pill>
        </div>
      </div>
    </header>
    {feed === undefined && <p className="cm-muted" role="status">{t("Reading the show's episodes…")}</p>}
    {feed === null && <Empty title={t("This show didn't answer")}>{t("Its feed may be down for a moment. Try again later.")}</Empty>}
    {feed && <Section title={t("Episodes")} note={`${feed.episodes.length}`}>
      <div className="cm-list">{feed.episodes.slice(0, 60).map((episode) => <EpisodeRow key={episode.id} episode={{ ...episode, show: full }} />)}</div>
    </Section>}
  </div>;
}

/** The episode playing, with its controls. */
function NowPlayingEpisode() {
  const { episode, playing, position, duration } = usePodcastPlayer();
  const back = useFocusProps("pod:back10", "cm-round");
  const toggle = useFocusProps("pod:toggle", "cm-round cm-play");
  const ahead = useFocusProps("pod:ahead30", "cm-round");
  if (!episode) return null;
  return <section className="cm-episode-now core-surface-glass" aria-label={t("Playing")}>
    <Art src={episode.art} />
    <div className="cm-episode-copy">
      <small className="cm-ell">{episode.show}</small>
      <strong className="cm-ell">{episode.title}</strong>
      <span className="cm-progress"><span className="cm-bar"><i style={{ width: duration ? `${Math.round(position / duration * 100)}%` : "0%" }} /></span><small>{timeLeft(position, duration)}</small></span>
    </div>
    <div className="cm-episode-controls">
      <button type="button" {...back} aria-label={t("Back 10 seconds")} onClick={() => jumpPodcast(-10)}>−10</button>
      <button type="button" {...toggle} aria-label={playing ? t("Pause") : t("Play")} onClick={togglePodcast}><MusicTransportIcon name={playing ? "pause" : "play"} /></button>
      <button type="button" {...ahead} aria-label={t("Ahead 30 seconds")} onClick={() => jumpPodcast(30)}>+30</button>
    </div>
  </section>;
}
