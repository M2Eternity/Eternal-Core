// Core 3.3.0 (S3, boards Tour32Dock, DockLooks): the dock's own window on the monitor under the TV. It only draws what the
// main window sends (DockFeed.tsx): no settings, no saving, no background jobs of its own (settings_guard.rs's rule for
// overlay windows). The clock ticks here; everything else waits for the feed. Beside a game nothing moves but the clock.
// Core 3.4.0 (his 3.3.0 tour 10 to 12, board M34Dock): beside a game it shows time, how long he's played, achievements and
// music, with friends, notices and open windows; after Home twice that controller works it (the ring shows only then), and
// while a game starts it shows the game's name and art. Presses come from Rust (dock_pad.rs, "core-dock-pad"); what they ask
// for goes back to the main window ("core-dock-action"), which does the work. No button hints at the foot (his 3.4.0 rule).
import { useEffect, useRef, useState } from "react";
import { clockText, dockMove, dockStops, frameLine, NO_EXTRA, playingFor, type DockExtra, type DockFeed } from "./rules.ts";
import "../../look/motion.css";
import "./dock.css";

const DATE = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" });

export function Dock() {
  const [feed, setFeed] = useState<DockFeed | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [marker, setMarker] = useState<{ text: string; detail?: string; at: number } | null>(null);
  // Home's first press, from a controller on the monitor, while the first tap waits for a second (F-screencontrols).
  const [glow, setGlow] = useState(0);
  const [extra, setExtra] = useState<DockExtra>(NO_EXTRA);
  const [hands, setHands] = useState(false);
  const [at, setAt] = useState({ row: 0, col: 0 });
  const [open, setOpen] = useState<"" | "friends" | "notices">("");
  const pressRef = useRef<(press: string) => void>(() => {});
  useEffect(() => {
    document.documentElement.classList.add("core-dock-window");
    let off = () => {};
    let live = true;
    void import("@tauri-apps/api/event").then(({ listen }) => Promise.all([
      listen<DockFeed>("core-dock-feed", ({ payload }) => setFeed(payload), { target: "core-dock" }),
      // A controller moved here (Home twice): "Controller 1 is here" with a glow along the top, for 2 s.
      listen<{ text: string; detail?: string }>("core-dock-marker", ({ payload }) => setMarker({ text: payload.text, detail: payload.detail, at: Date.now() }), { target: "core-dock" }),
      listen("core-dock-glow", () => setGlow(Date.now()), { target: "core-dock" }),
      listen<DockExtra>("core-dock-extra", ({ payload }) => setExtra({ ...NO_EXTRA, ...payload }), { target: "core-dock" }),
      listen<{ on: boolean }>("core-dock-hands", ({ payload }) => { setHands(!!payload?.on); if (!payload?.on) setOpen(""); }, { target: "core-dock" }),
      listen<{ press: string }>("core-dock-pad", ({ payload }) => pressRef.current(payload?.press ?? ""), { target: "core-dock" }),
    ])).then((stops) => { const stop = () => stops.forEach((each) => each()); if (live) off = stop; else stop(); }, () => {});
    return () => { live = false; off(); };
  }, []);
  // The clock: once a second, on the second.
  useEffect(() => {
    let timer = 0;
    const next = () => { setNow(new Date()); timer = window.setTimeout(next, 1000 - (Date.now() % 1000)); };
    timer = window.setTimeout(next, 1000 - (Date.now() % 1000));
    return () => window.clearTimeout(timer);
  }, []);
  // In his hands (M34Dock): the D-pad or stick moves the ring over the cards and open windows; A presses, X is play or
  // pause anywhere, LB and RB skip songs, B closes an opened card. Nothing here runs a job: each press is sent to Core.
  const rows = dockStops(extra);
  const focus = rows[at.row]?.[at.col] ?? rows[0]?.[0] ?? "";
  pressRef.current = (press) => {
    if (!hands) return;
    const ask = (action: string) => void import("@tauri-apps/api/event").then(({ emitTo }) => emitTo("main", "core-dock-action", { action })).catch(() => {});
    if (open) {
      if (press === "b") setOpen("");
      else if (press === "a" && open === "friends") { ask("friends:open"); setOpen(""); }
      return;
    }
    if (press === "up" || press === "down" || press === "left" || press === "right") {
      const next = dockMove(rows, rows[at.row]?.[at.col] ? at : { row: 0, col: 0 }, press);
      if (next) setAt(next);
      return;
    }
    if (press === "x") return ask("music:toggle");
    if (press === "lb") return ask("music:previous");
    if (press === "rb") return ask("music:next");
    if (press !== "a") return;
    if (focus === "music") ask("music:toggle");
    else if (focus === "friends" && extra.friends.length) setOpen("friends");
    else if (focus === "notices" && extra.notices.length) setOpen("notices");
    else if (focus.startsWith("window:")) ask(focus);
  };
  if (!feed) return <div className="core-dock is-black" />;
  const launch = extra.launch && !feed.besideGame ? extra.launch : null;
  const page = launch ? "launch" : feed.page;
  const classes = ["core-dock", `look-${feed.look}`, `page-${page}`, `idle-${feed.idle}`, hands ? "has-hands" : "",
    (feed.besideGame && !hands) || feed.reduced ? "is-still" : ""].filter(Boolean).join(" ");
  return <div className={classes} style={feed.tint ? { ["--dock-tint" as string]: feed.tint } : undefined}>
    {feed.look === "core" && <div className="core-dock-stars" aria-hidden="true" />}
    <div className="core-dock-page" key={page}>
      {launch && <LaunchPage name={launch.name} art={launch.art} />}
      {!launch && feed.page === "home" && <HomePage feed={feed} now={now} />}
      {!launch && feed.page === "game" && feed.game && <GamePage feed={feed} now={now} extra={extra} focus={hands ? focus : ""} open={hands ? open : ""} />}
      {!launch && feed.page === "stremio" && feed.film && <FilmPage feed={feed} now={now} />}
      {!launch && feed.page === "music" && feed.song && <MusicPage feed={feed} now={now} />}
      {!launch && feed.page === "idle" && <IdlePage feed={feed} now={now} />}
    </div>
    {marker && now.getTime() - marker.at < (marker.detail ? 3500 : 2000) && <div className="core-dock-marker" role="status" key={marker.at}>
      <span>{marker.text}{marker.detail && <small>{marker.detail}</small>}</span></div>}
    {glow > 0 && <div className="core-dock-glow" key={glow} aria-hidden="true" />}
    {feed.trouble && <div className="core-dock-notice" role="status"><strong>{feed.trouble.title}</strong><span>{feed.trouble.line}</span></div>}
  </div>;
}

type Page = { feed: DockFeed; now: Date };

function Clock({ feed, now, small }: Page & { small?: boolean }) {
  return <div className={`core-dock-clock${small ? " is-small" : ""}`}>
    <b>{clockText(now, feed.hour12, false)}</b>
    {feed.hour12 && <i>{now.getHours() < 12 ? "AM" : "PM"}</i>}
  </div>;
}

function HomePage({ feed, now }: Page) {
  const plain = feed.look === "plain";
  return <div className="core-dock-home">
    <Clock feed={feed} now={now} />
    <p className="core-dock-date">{DATE.format(now)}{feed.weather ? ` · ${feed.weather.temp}` : ""}</p>
    {feed.weather && <p className="core-dock-sky">{feed.look === "jarvis" ? `${feed.weather.sky}, sir.` : feed.weather.sky}</p>}
    {!plain && <div className="core-dock-row">
      {feed.resume.length > 0 && <section>
        <h3>Quick Resume</h3>
        {feed.resume.map((game) => <p key={game.name}><strong>{game.name}</strong><span>{game.ago}</span></p>)}
      </section>}
      {feed.song && <section>
        <h3>Now playing</h3>
        <p><strong>{feed.song.title}</strong><span>{feed.song.artist}</span></p>
      </section>}
    </div>}
  </div>;
}

type GameProps = Page & { extra: DockExtra; focus: string; open: "" | "friends" | "notices" };

/** M34Dock: the big clock, the game top right (how long, achievements and the last one), then music, friends and notices,
 *  then open windows. The frame rate shows small under the achievements when Core reads it. */
function GamePage({ feed, now, extra, focus, open }: GameProps) {
  const game = feed.game!;
  const line = frameLine(game.fps, game.low, game.frameMs);
  const song = feed.song;
  const cheevos = extra.achievements;
  const ring = (id: string) => (focus === id ? " is-focus" : "");
  return <div className="core-dock-g34">
    <div className="core-dock-g34-clock">
      <b>{clockText(now, feed.hour12, false)}</b>{feed.hour12 && <i>{now.getHours() < 12 ? "AM" : "PM"}</i>}
      <span className="core-dock-g34-mark" aria-hidden="true" />
    </div>
    <div className="core-dock-g34-game">
      <h1>{game.name}</h1>
      <p>{playingFor(game.minutes)}</p>
      {cheevos && <>
        <p className="is-count">{`${cheevos.unlocked} of ${cheevos.total} achievements`}</p>
        <div className="core-dock-g34-bar"><i style={{ transform: `scaleX(${Math.min(1, cheevos.unlocked / cheevos.total)})` }} /></div>
        {cheevos.last && <p className="is-last">{`Last: ${cheevos.last}${cheevos.lastAt ? `, ${cheevos.lastAt}` : ""}`}</p>}
      </>}
      {line && <p className="is-last">{line}</p>}
    </div>
    <section className={`core-dock-g34-card is-music${song ? "" : " is-empty"}${ring("music")}`}>
      {song ? <>
        {song.art ? <img src={song.art} alt="" /> : <div className="core-dock-g34-cover" aria-hidden="true" />}
        <div className="core-dock-g34-song">
          <strong>{song.title}</strong><span>{song.artist}</span>
          <div className="core-dock-g34-bar is-song"><i style={{ transform: `scaleX(${extra.songAt ?? 0})` }} /></div>
          <div className="core-dock-g34-keys" aria-hidden="true">
            <Icon name="previous" /><span className="is-play"><Icon name={song.playing ? "pause" : "play"} /></span><Icon name="next" />
          </div>
        </div>
      </> : <><h3>Music</h3><p className="is-quiet">Nothing playing</p></>}
    </section>
    <section className={`core-dock-g34-card is-friends${ring("friends")}`}>
      <h3>Friends</h3>
      {extra.friends.slice(0, 2).map((friend) => <Friend key={friend.key} friend={friend} />)}
      {!extra.friends.length && <p className="is-quiet">No one online</p>}
    </section>
    <section className={`core-dock-g34-card is-notices${ring("notices")}`}>
      <h3>Notices</h3>
      {extra.notices[0] ? <><strong>{extra.notices[0].title}</strong><span>{extra.notices[0].line}</span>
        {extra.notices.length > 1 && <em>{`${extra.notices.length - 1} more`}</em>}</> : <p className="is-quiet">Nothing new</p>}
    </section>
    {extra.windows.length > 0 && <section className="core-dock-g34-windows">
      <h3>Open windows</h3>
      <div>{extra.windows.map((window) => <div key={window.id} className={`core-dock-g34-window${ring(`window:${window.id}`)}`}>
        {window.art && <img src={window.art} alt="" />}
        <strong>{window.name}</strong><span>{window.line}</span>
      </div>)}</div>
    </section>}
    {open && <div className="core-dock-g34-sheet" role="dialog" aria-label={open === "friends" ? "Friends" : "Notices"}>
      <h3>{open === "friends" ? "Friends" : "Notices"}</h3>
      {open === "friends" ? extra.friends.map((friend) => <Friend key={friend.key} friend={friend} />)
        : extra.notices.map((notice) => <p key={notice.id}><strong>{notice.title}</strong><span>{notice.line}</span></p>)}
    </div>}
  </div>;
}

function Friend({ friend }: { friend: DockExtra["friends"][number] }) {
  return <div className="core-dock-g34-friend">
    <span className="is-face">{friend.avatar ? <img src={friend.avatar} alt="" /> : friend.name.slice(0, 1)}<i aria-hidden="true" /></span>
    <strong>{friend.name}</strong><span>{friend.line}</span>
  </div>;
}

function Icon({ name }: { name: "previous" | "next" | "play" | "pause" }) {
  const path = { previous: "M19 20 9 12l10-8v16ZM5 19V5", next: "M5 4l10 8-10 8V4Zm14 1v14", play: "M7 4v16l13-8L7 4Z", pause: "M7 4h3v16H7zM14 4h3v16h-3z" }[name];
  return <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}

/** Tour 10 (M34Dock, "While a game starts"): the game's picture and name, never the store's own window. */
function LaunchPage({ name, art }: { name: string; art: string | null }) {
  return <div className="core-dock-launch">
    {art && <div className="core-dock-art" style={{ backgroundImage: `url("${art}")` }} aria-hidden="true" />}
    <h1>{name}</h1>
    <p>Starting on the TV</p>
    <div className="core-dock-launch-bar" aria-hidden="true"><i /></div>
  </div>;
}

function FilmPage({ feed, now }: Page) {
  const film = feed.film!;
  return <div className="core-dock-film">
    <header><Clock feed={feed} now={now} small /><span className="core-dock-tag">On the TV</span></header>
    <h1>{film.title}</h1>
    {film.detail && <p className="core-dock-sub">{film.detail}</p>}
    <div className="core-dock-times">
      {film.left && <p><strong>{film.left}</strong></p>}
      {film.ends && <p>{film.ends}</p>}
    </div>
    {film.next && <section className="core-dock-next"><h3>Up next</h3><p><strong>{film.next}</strong>{film.nextIn && <span>{film.nextIn}</span>}</p></section>}
  </div>;
}

function MusicPage({ feed, now }: Page) {
  const song = feed.song!;
  return <div className="core-dock-music">
    {song.art && <img className="core-dock-cover" src={song.art} alt="" />}
    <div className="core-dock-words">
      <header><Clock feed={feed} now={now} small /></header>
      <h1>{song.title}</h1>
      <p className="core-dock-sub">{song.artist}</p>
      {song.line ? <div className="core-dock-lyrics" key={song.line}>
        <p className="is-now">{song.line}</p>
        {song.nextLine && <p className="is-next">{song.nextLine}</p>}
      </div> : null}
    </div>
  </div>;
}

function IdlePage({ feed, now }: Page) {
  if (feed.idle === "black") return null;
  return <div className="core-dock-idle"><Clock feed={feed} now={now} /></div>;
}
