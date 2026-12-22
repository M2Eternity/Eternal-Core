//! Core 2.4.0 (the owner's choice, 22 Dec: "Yes, I have Premium"): YouTube Music's own player, inside Core's
//! signed-in YouTube Music page (ytm_page.rs), is the one player for every YouTube Music song, upload and podcast
//! episode. Its own queue is Up next, so Core, the phone and the web share history and likes.
//!
//! - **Commands.** youtube_music.rs's `youtube_music_open`, `youtube_music_player` and `youtube_music_queue` (what
//!   every screen calls, Aster's included) come here first ([`open`], [`change`], [`queue`]). Each is sent into the
//!   page (ytm_player.js) as YouTube Music's own actions; the answer shows the change at once and the page's own event
//!   confirms it.
//! - **Events.** The page posts every change of its player and its queue through WebView2's message channel
//!   ([`hook`]); Core sends them on as `core:music`, the event every screen already follows. No poll: the page ticks
//!   the time once a second while a song plays.
//! - **Backup.** When the page fails to start a song twice in a row, or the page itself won't start, ordinary songs
//!   go to the older account-free player (youtube_music.rs's own player with yt-dlp, no account); it is logged
//!   ("[core:music] page player failed: …; using the backup player for ordinary songs") and the self-check shows it
//!   in amber. The page is tried again two minutes later, and at once for an upload. Uploads have no backup.
//! - **Awake.** While the page holds a song it is told it is on show (WebView2's own visibility switch) with a normal
//!   memory target, so WebView2 never slows or suspends it behind a game; the page reports if it ever was held back.
//!
//! The sign-in stays in the page: nothing here reads, copies, logs or passes on a cookie or token, and yt-dlp never
//! gets an account. What comes back from the page is what Core shows and plain words for the log.

use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

/// The page side (installed by the page's init script on every load, ytm_page.rs).
pub(crate) const PLAYER: &str = include_str!("ytm_player.js");
const EVENT: &str = "core:music";
/// After the page failed, ordinary songs stay on the backup this long before the page is tried again.
const PAGE_AGAIN_AFTER: Duration = Duration::from_secs(120);
const START_LIMIT: Duration = Duration::from_secs(12);
/// An upload may start through its own address, a reload of the page.
const UPLOAD_START_LIMIT: Duration = Duration::from_secs(20);

// ---- The rules (pure, tested) ----

/// Who plays YouTube Music now.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) enum Mode {
    #[default]
    Page,
    /// The page failed (`reason`) at `since`; ordinary songs play on the backup player.
    Backup { since: Instant, reason: String },
}

#[derive(Debug, PartialEq)]
pub(crate) enum Route { Page, Backup }

/// Where a press plays: the page, except an ordinary song within two minutes of the page failing. An upload always
/// tries the page (it has no backup).
pub(crate) fn route(upload: bool, mode: &Mode, at: Instant) -> Route {
    match mode {
        Mode::Backup { since, .. } if !upload && at.saturating_duration_since(*since) < PAGE_AGAIN_AFTER => Route::Backup,
        _ => Route::Page,
    }
}

#[derive(Debug, PartialEq)]
pub(crate) enum AfterFailure { TryAgain, Backup, NoBackup }

/// After `failures` failed starts in a row: once is tried again; twice, an ordinary song goes to the backup player and
/// an upload stops there (it has no backup).
pub(crate) fn after_failure(failures: u32, upload: bool) -> AfterFailure {
    if failures < 2 { AfterFailure::TryAgain } else if upload { AfterFailure::NoBackup } else { AfterFailure::Backup }
}

/// The log line for one press (from the press to the page reporting playback).
pub(crate) fn press_line(ms: u128, what: &str, id: &str, how: &str) -> String {
    format!("[core:music] press to sound: {ms} ms, page player ({what} {id}{})", if how.is_empty() { String::new() } else { format!(", {how}") })
}

/// The log line when the page player gives way to the backup.
pub(crate) fn backup_line(reason: &str) -> String {
    format!("[core:music] page player failed: {reason}; using the backup player for ordinary songs")
}

fn way_name(way: &str) -> &'static str {
    match way {
        "here" => "already in YouTube Music's player",
        "queue" => "through YouTube Music's own queue",
        "address" => "through the song's own page",
        _ => "",
    }
}

fn good_video(id: &str) -> bool { id.len() == 11 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') }

/// The song id in a YouTube Music path (/watch?v=…).
pub(crate) fn video_in(path: &str) -> Option<String> {
    let query = path.strip_prefix("/watch?")?;
    let mut ids = query.split('&').filter_map(|pair| pair.strip_prefix("v="));
    let id = ids.next()?;
    (ids.next().is_none() && good_video(id)).then(|| id.to_owned())
}

/// Core's list (youtube_music.rs's YouTubeMusicItem, as JSON) as the page's: id, title, artist, art, length, upload.
/// The chosen song is always in it.
pub(crate) fn songs_from(list: &Value, chosen: &str) -> (Vec<Value>, usize) {
    let mut songs: Vec<Value> = list.as_array().into_iter().flatten().filter_map(|item| {
        let path = item["path"].as_str().unwrap_or_default();
        let id = video_in(path).or_else(|| item["id"].as_str().filter(|id| good_video(id)).map(str::to_owned))?;
        if !matches!(item["kind"].as_str(), None | Some("track" | "song" | "episode")) { return None; }
        Some(json!({ "id": id, "title": item["title"].as_str().unwrap_or_default().chars().take(240).collect::<String>(),
            "artist": item["subtitle"].as_str().or(item["artist"].as_str()), "art": item["art"].as_str().filter(|art| art.starts_with("https://")),
            "seconds": item["seconds"].as_f64(), "upload": item["upload"].as_bool().unwrap_or(false) || crate::eternal::ytm_prefetch::is_upload(&id) }))
    }).take(20_000).collect();
    let index = match songs.iter().position(|song| song["id"].as_str() == Some(chosen)) {
        Some(index) => index,
        None => {
            songs = vec![json!({ "id": chosen, "title": "", "upload": crate::eternal::ytm_prefetch::is_upload(chosen) })];
            0
        }
    };
    (songs, index)
}

fn entry_of(song: &Value) -> Value {
    let id = song["id"].as_str().unwrap_or_default();
    json!({ "id": format!("{id}#0"), "uri": format!("/watch?v={id}"), "title": song["title"], "artist": song["artist"], "art": song["art"],
        "canRemove": true, "seconds": song["seconds"], "upload": song["upload"] })
}

/// What plays after a change, shown before the page confirms it (the page's event follows). Pure.
pub(crate) fn optimistic_now(now: &Value, queue: &Value, change: &Value) -> Value {
    if now.is_null() { return Value::Null; }
    let mut now = now.clone();
    if let Some(volume) = change["volume"].as_f64().filter(|value| value.is_finite()) { now["volume"] = json!(volume.clamp(0., 1.)); }
    if let Some(on) = change["shuffle"].as_bool() { now["shuffle"] = json!(on); }
    if let Some(mode) = change["repeat"].as_str().filter(|mode| matches!(*mode, "off" | "all" | "one")) { now["repeat"] = json!(mode); }
    if let Some(at) = change["position"].as_f64().filter(|value| value.is_finite() && *value >= 0.) { now["elapsed"] = json!(at); }
    match change["action"].as_str() {
        Some("play") => { now["playing"] = json!(true); now["elsewhere"] = json!(false); now["notice"] = Value::Null; }
        Some("pause") => now["playing"] = json!(false),
        Some("toggle") => {
            let playing = now["playing"].as_bool() == Some(true) && now["elsewhere"].as_bool() != Some(true);
            now["playing"] = json!(!playing);
            if !playing { now["elsewhere"] = json!(false); now["notice"] = Value::Null; }
        }
        Some("next") if now["repeat"].as_str() != Some("one") => {
            if let Some(next) = queue["next"].as_array().and_then(|next| next.first()) {
                let video = next["uri"].as_str().and_then(|uri| uri.strip_prefix("/watch?v=")).unwrap_or_default();
                for (to, from) in [("title", "title"), ("artist", "artist"), ("album", "album"), ("cover", "art"), ("upload", "upload")] { now[to] = next[from].clone(); }
                now["id"] = next["id"].clone();
                now["videoId"] = json!(video);
                now["elapsed"] = json!(0.);
                now["duration"] = json!(next["seconds"].as_f64().unwrap_or(0.));
                now["loading"] = json!(true);
                now["playing"] = json!(true);
            }
        }
        _ => {}
    }
    now
}

/// Up next after a change, shown before the page confirms it (the same steps as queueOps.ts). Pure.
pub(crate) fn optimistic_queue(queue: &Value, change: &Value) -> Value {
    if queue.is_null() { return Value::Null; }
    let mut queue = queue.clone();
    let mut next: Vec<Value> = queue["next"].as_array().cloned().unwrap_or_default();
    let action = change["action"].as_str().unwrap_or_default();
    if matches!(action, "next" | "add") {
        let entry = change["entry"].clone();
        let video = change["uri"].as_str().and_then(video_in).unwrap_or_default();
        let shown = json!({ "id": format!("{video}#new"), "uri": format!("/watch?v={video}"), "title": entry["title"], "artist": entry["artist"],
            "art": entry["art"], "canRemove": true, "seconds": entry["seconds"], "upload": entry["upload"] });
        if action == "next" { next.insert(0, shown); } else { next.push(shown); }
    } else if let Some(at) = next.iter().position(|entry| entry["id"] == change["id"]) {
        match action {
            "remove" => { next.remove(at); }
            "jump" => { queue["current"] = next[at].clone(); next.drain(..=at); }
            "move" => {
                let moved = next.remove(at);
                let to = change["to"].as_u64().unwrap_or(0).min(next.len() as u64) as usize;
                next.insert(to, moved);
            }
            _ => {}
        }
    }
    queue["next"] = Value::Array(next);
    queue
}

// ---- State ----

struct Press { at: Instant, from: Option<String>, target: Option<String>, what: &'static str, by_start: bool }

#[derive(Default)]
struct State {
    mode: Mode,
    failures: u32,
    /// What the page said last (Null: nothing), and Up next.
    now: Value,
    queue: Value,
    press: Option<Press>,
    playing: bool,
    checking: bool,
    hidden: bool,
    /// A line of Core's own for the player card (the page failed on an upload), and until when.
    notice: Option<(String, Instant)>,
    gaps: VecDeque<u64>,
    said: HashMap<&'static str, Instant>,
}

static STATE: LazyLock<Mutex<State>> = LazyLock::new(Default::default);
/// Each press's number: a newer press supersedes an older one still waiting.
static TOKEN: AtomicU64 = AtomicU64::new(0);
/// The backup player is the one in use (its own events go to the screens then, the page's don't).
static BACKUP: AtomicBool = AtomicBool::new(false);
/// WebView2's browser process for the page (the visualiser reads its sound).
static BROWSER: AtomicU32 = AtomicU32::new(0);

#[derive(Clone, Default)]
struct Signal { started: Option<u64>, failed: Option<(u64, String)>, gaps: u64, playing: Option<String> }
static SIGNAL: LazyLock<tokio::sync::watch::Sender<Signal>> = LazyLock::new(|| tokio::sync::watch::channel(Signal::default()).0);

fn lock() -> std::sync::MutexGuard<'static, State> { STATE.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

/// Whether the backup player is in use (youtube_music.rs sends its events only then).
pub(crate) fn backup_in_use() -> bool { BACKUP.load(Ordering::Acquire) }

/// The backup player's state for the self-check: in use, why, and since how long.
pub(crate) fn backup_state() -> (bool, Option<(String, Duration)>) {
    let mode = lock().mode.clone();
    (backup_in_use(), match mode { Mode::Backup { since, reason } => Some((reason, since.elapsed())), Mode::Page => None })
}

/// The page's browser process while it plays (the visualiser's source), else None.
pub(crate) fn audio_process() -> Option<u32> {
    let pid = BROWSER.load(Ordering::Acquire);
    (pid != 0 && !backup_in_use() && !lock().now.is_null()).then_some(pid)
}

/// The gaps between songs measured lately (ms), newest last.
pub(crate) fn gaps() -> Vec<u64> { lock().gaps.iter().copied().collect() }

/// A kind of log line at most once in `seconds`.
fn once_in(state: &mut State, kind: &'static str, seconds: u64) -> bool {
    let due = state.said.get(kind).is_none_or(|at| at.elapsed() >= Duration::from_secs(seconds));
    if due { state.said.insert(kind, Instant::now()); }
    due
}

/// Sends what plays (and Up next when given) to every screen: the page's word, with Core's own notice where one stands.
fn emit(app: &AppHandle, state: &State, queue: Option<&Value>) {
    if state.checking || backup_in_use() { return; }
    let mut now = state.now.clone();
    if let (false, Some((line, until))) = (now.is_null(), &state.notice) {
        if *until > Instant::now() && now["notice"].is_null() { now["notice"] = json!(line); }
    }
    let mut payload = serde_json::Map::new();
    payload.insert("now".into(), now);
    if let Some(queue) = queue { payload.insert("queue".into(), if state.now.is_null() { Value::Null } else { queue.clone() }); }
    let _ = app.emit(EVENT, Value::Object(payload));
}

/// The page told to stay on show (WebView2's visibility switch) with a normal memory target while it holds a song,
/// and to rest when it holds none.
fn awake(app: &AppHandle, on: bool) {
    crate::eternal::ytm_page::awake(app, on);
    #[cfg(windows)]
    if on {
        if let Some(window) = app.get_webview_window(crate::eternal::ytm_page::LABEL) {
            let _ = window.with_webview(|view| unsafe {
                use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL};
                use windows::core::Interface;
                if let Ok(core) = view.controller().CoreWebView2().and_then(|core| core.cast::<ICoreWebView2_19>()) {
                    let _ = core.SetMemoryUsageTargetLevel(COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL);
                }
            });
        }
    }
}

/// Runs one of the page player's actions (fire and forget: the page's events answer). False when there's no page.
fn run(app: &AppHandle, name: &str, args: Value) -> bool {
    let Some(window) = app.get_webview_window(crate::eternal::ytm_page::LABEL) else { return false };
    let Ok(name) = serde_json::to_string(name) else { return false };
    window.eval(format!("(() => {{ if (!window.__coreYtmPlayer) {{ {PLAYER}; }} return window.__coreYtmPlayer?.run({name}, {args}); }})()")).is_ok()
}

// ---- The page's events ----

/// Listens to the page's messages (once per page window; ytm_page.rs calls this when it makes the window).
pub(crate) fn hook(app: &AppHandle, window: &tauri::WebviewWindow) {
    #[cfg(windows)]
    {
        let app = app.clone();
        let _ = window.with_webview(move |view| unsafe {
            use webview2_com::{take_pwstr, WebMessageReceivedEventHandler};
            use windows::core::PWSTR;
            let Ok(core) = view.controller().CoreWebView2() else { return };
            let mut pid = 0u32;
            if core.BrowserProcessId(&mut pid).is_ok() { BROWSER.store(pid, Ordering::Release); }
            let handler = WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut source = PWSTR::null();
                args.Source(&mut source)?;
                if !reqwest::Url::parse(&take_pwstr(source)).is_ok_and(|url| url.scheme() == "https" && url.host_str() == Some("music.youtube.com")) {
                    return Ok(());
                }
                let mut raw = PWSTR::null();
                if args.WebMessageAsJson(&mut raw).is_err() { return Ok(()); }
                let raw = take_pwstr(raw);
                if raw.len() > 512 * 1024 { return Ok(()); }
                if let Ok(message) = serde_json::from_str::<Value>(&raw) {
                    if message["coreYtm"].as_i64() == Some(1) { on_page(&app, message); }
                }
                Ok(())
            }));
            let mut token = 0;
            let _ = core.add_WebMessageReceived(&handler, &mut token);
        });
    }
    #[cfg(not(windows))]
    let _ = (app, window);
}

fn clip(value: &Value, size: usize) -> String { value.as_str().unwrap_or_default().chars().filter(|c| !c.is_control()).take(size).collect() }

/// One message from the page. Runs on WebView2's thread: quick, and never waits on the page.
fn on_page(app: &AppHandle, message: Value) {
    let kind = message["kind"].as_str().unwrap_or_default();
    let mut state = lock();
    match kind {
        "state" => {
            let now = message["now"].clone();
            let queue = message.get("queue").cloned();
            // A press (Next, Previous, a song in Up next) is heard once a new song plays.
            let id = now["videoId"].as_str().map(str::to_owned);
            let heard = now["playing"].as_bool() == Some(true) && now["loading"].as_bool() != Some(true);
            let resolved = state.press.as_ref().filter(|press| !press.by_start).and_then(|press| {
                if heard && id.is_some() && id != press.from && press.target.as_ref().is_none_or(|target| Some(target) == id.as_ref()) {
                    Some(Ok(press_line(press.at.elapsed().as_millis(), press.what, id.as_deref().unwrap_or_default(), "")))
                } else if press.at.elapsed() > Duration::from_secs(60) {
                    Some(Err(format!("[core:music] press to sound: no new song 60 s after the press ({})", press.what)))
                } else { None }
            });
            if let Some(line) = resolved {
                match line { Ok(line) => crate::log::info(&line), Err(line) => crate::log::warn(&line) }
                state.press = None;
            }
            // The page started playing: Core's other players stop, as when the backup starts.
            if heard && !state.playing && !state.checking {
                let host = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _switch = crate::music_exclusive::SWITCH.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
                    crate::music_exclusive::youtube_started(&host);
                });
            }
            state.playing = heard;
            if now.is_null() != state.now.is_null() && !state.checking { awake(app, !now.is_null()); }
            state.now = now;
            if let Some(queue) = &queue { state.queue = queue.clone(); }
            if !state.checking && backup_in_use() && heard {
                // The page plays again (a song it was asked for, or the phone handed it back): the backup steps aside.
                crate::log::info("[core:music] the page player plays again; the backup player steps aside");
                BACKUP.store(false, Ordering::Release);
                state.mode = Mode::Page;
                let host = app.clone();
                tauri::async_runtime::spawn(async move { crate::youtube_music::pause_backup(&host); });
            }
            emit(app, &state, queue.as_ref());
            drop(state);
            SIGNAL.send_modify(|signal| { signal.playing = if heard { id } else { None }; });
        }
        "started" => {
            let token = message["token"].as_u64().unwrap_or(0);
            let id = clip(&message["id"], 11);
            let line = state.press.as_ref().filter(|press| press.by_start && press.target.as_deref() == Some(id.as_str()))
                .map(|press| press_line(press.at.elapsed().as_millis(), press.what, &id, way_name(message["way"].as_str().unwrap_or_default())));
            if let Some(line) = line {
                crate::log::info(&line);
                state.press = None;
            }
            drop(state);
            SIGNAL.send_modify(|signal| { signal.started = Some(token); });
        }
        "failed" => {
            let token = message["token"].as_u64().unwrap_or(0);
            let reason = clip(&message["reason"], 160);
            drop(state);
            SIGNAL.send_modify(|signal| { signal.failed = Some((token, reason)); });
        }
        "gap" => {
            let ms = message["ms"].as_u64().unwrap_or(0);
            crate::log::info(&format!("[core:music] gap between songs: {ms} ms ({} to {})", clip(&message["from"], 11), clip(&message["to"], 11)));
            state.gaps.push_back(ms);
            while state.gaps.len() > 20 { state.gaps.pop_front(); }
            drop(state);
            SIGNAL.send_modify(|signal| { signal.gaps += 1; });
        }
        "ad" => {
            if message["on"].as_bool() == Some(true) {
                crate::log::warn(&format!("[core:music] an ad is playing in YouTube Music's page ({}); with Premium there should be none", clip(&message["id"], 11)));
            } else {
                crate::log::info("[core:music] the ad in YouTube Music's page ended");
            }
        }
        "elsewhere" => crate::log::info(if message["on"].as_bool() == Some(true) {
            "[core:music] YouTube Music paused: the account is playing on another device (Resume here takes it back)"
        } else { "[core:music] YouTube Music plays here again" }),
        "visibility" => {
            state.hidden = message["hidden"].as_bool() == Some(true);
            if state.hidden && state.playing {
                crate::log::warn("[core:music] the page says it's hidden while a song plays; WebView2 may slow it (Core keeps it on show while it plays)");
            }
        }
        "throttled" if once_in(&mut state, "throttled", 30) => crate::log::warn(&format!(
            "[core:music] the page's timers were held back {} ms (page hidden: {}); WebView2 slowed it", message["ms"].as_u64().unwrap_or(0),
            if message["hidden"].as_bool() == Some(true) { "yes" } else { "no" })),
        "paused" if once_in(&mut state, "paused", 30) => crate::log::warn(&format!(
            "[core:music] the page paused by itself; Core didn't ask (page hidden: {}, {})", if message["hidden"].as_bool() == Some(true) { "yes" } else { "no" },
            clip(&message["visibility"], 20))),
        "frozen" => crate::log::warn("[core:music] WebView2 froze YouTube Music's page; its song stopped for that reason"),
        "resumed" => crate::log::warn("[core:music] WebView2 let YouTube Music's page go again after freezing it; its song had stopped for that reason"),
        "error" => crate::log::warn(&format!("[core:music] YouTube Music's player reported error {} ({})", message["code"].as_i64().unwrap_or(0), clip(&message["id"], 11))),
        "log" => crate::log::info(&format!("[core:music] page: {}", clip(&message["text"], 300))),
        "hello" => crate::log::info(&format!("[core:music] YouTube Music's page player is ready (signed in: {}{})",
            if message["signedIn"].as_bool() == Some(true) { "yes" } else { "no" },
            if message["carrying"].as_bool() == Some(true) { "; carrying on with the song it was starting" } else { "" })),
        _ => {}
    }
}

// ---- Commands (from youtube_music.rs) ----

enum Attempt { Superseded, Failed(String) }

/// Plays `path`'s song with the rest of `list` as Up next. None: the backup player takes it (youtube_music.rs goes on).
pub(crate) async fn open(app: &AppHandle, list: Value, path: &str, start: Option<f64>) -> Option<Result<(), &'static str>> {
    let chosen = video_in(path)?;
    let (songs, index) = songs_from(&list, &chosen);
    let upload = songs[index]["upload"].as_bool() == Some(true);
    let mode = lock().mode.clone();
    if route(upload, &mode, Instant::now()) == Route::Backup {
        BACKUP.store(true, Ordering::Release);
        return None;
    }
    let token = TOKEN.fetch_add(1, Ordering::AcqRel) + 1;
    {
        let mut state = lock();
        let from = state.now["videoId"].as_str().map(str::to_owned);
        state.press = Some(Press { at: Instant::now(), from, target: Some(chosen.clone()), what: if upload { "upload" } else { "song" }, by_start: true });
        state.notice = None;
        // The chosen song shows at once (the page's own event follows).
        let song = &songs[index];
        let volume = state.now["volume"].as_f64().unwrap_or(1.);
        let (shuffle, repeat) = (state.now["shuffle"].as_bool().unwrap_or(false), state.now["repeat"].as_str().unwrap_or("off").to_owned());
        state.now = json!({ "id": format!("{chosen}#0"), "videoId": chosen, "title": song["title"], "artist": song["artist"], "album": null, "cover": song["art"],
            "duration": song["seconds"].as_f64().unwrap_or(0.), "elapsed": 0., "volume": volume, "playing": true, "loading": true, "shuffle": shuffle,
            "repeat": repeat, "canShuffle": true, "canRepeat": true, "notice": null, "upload": upload, "elsewhere": false, "ad": false, "engine": "page" });
        state.queue = json!({ "current": entry_of(song), "next": songs[index + 1..].iter().take(200).map(entry_of).collect::<Vec<_>>(),
            "total": songs.len() - index - 1 });
        // The backup goes quiet; its events stop with it.
        let was_backup = BACKUP.swap(false, Ordering::AcqRel);
        if was_backup { crate::youtube_music::pause_backup(app); }
        let queue = state.queue.clone();
        emit(app, &state, Some(&queue));
    }
    SIGNAL.send_modify(|_| {}); // an older press still waiting gives way
    loop {
        match attempt(app, &songs, index, start, token, upload).await {
            Ok(()) => {
                let mut state = lock();
                if state.failures > 0 || mode != Mode::Page { crate::log::info("[core:music] the page player starts songs again"); }
                state.failures = 0;
                state.mode = Mode::Page;
                return Some(Ok(()));
            }
            Err(Attempt::Superseded) => return Some(Ok(())),
            Err(Attempt::Failed(reason)) => {
                let mut state = lock();
                state.failures += 1;
                crate::log::warn(&format!("[core:music] the page player didn't start {chosen} (try {}): {reason}", state.failures));
                match after_failure(state.failures, upload) {
                    AfterFailure::TryAgain => continue,
                    AfterFailure::Backup => {
                        crate::log::warn(&backup_line(&reason));
                        state.failures = 0;
                        state.mode = Mode::Backup { since: Instant::now(), reason };
                        state.press = None;
                        drop(state);
                        run(app, "control", json!({ "action": "stop" }));
                        BACKUP.store(true, Ordering::Release);
                        return None;
                    }
                    AfterFailure::NoBackup => {
                        crate::log::warn(&format!("[core:music] page player failed: {reason}; uploads have no backup player"));
                        state.failures = 0;
                        state.press = None;
                        state.notice = Some(("Your upload didn't start in YouTube Music's player, and uploads have no backup. Try it again in a moment.".into(),
                            Instant::now() + Duration::from_secs(20)));
                        if !state.now.is_null() { state.now["playing"] = json!(false); state.now["loading"] = json!(false); }
                        emit(app, &state, None);
                        return Some(Err("youtube-music-content"));
                    }
                }
            }
        }
    }
}

/// One try at starting the song in the page: the page up and signed in, the song asked for, then its own word that
/// it plays (or failed), within 12 s (20 s for an upload).
async fn attempt(app: &AppHandle, songs: &[Value], index: usize, start: Option<f64>, token: u64, upload: bool) -> Result<(), Attempt> {
    let ready = crate::eternal::ytm_page::call(app, "ready", json!({}), Duration::from_secs(30)).await
        .map_err(|error| Attempt::Failed(format!("the page didn't start ({})", error.chars().take(80).collect::<String>())))?;
    if TOKEN.load(Ordering::Acquire) != token { return Err(Attempt::Superseded); }
    if ready["signedIn"].as_bool() == Some(false) { return Err(Attempt::Failed("YouTube Music says you're signed out".into())); }
    awake(app, true);
    crate::eternal::ytm_page::quiet_catalog(app);
    play_in_page(app, songs, index, start.unwrap_or(0.), token, false, if upload { UPLOAD_START_LIMIT } else { START_LIMIT }).await
}

/// Asks the page to play and waits for its answer.
async fn play_in_page(app: &AppHandle, songs: &[Value], index: usize, start: f64, token: u64, paused: bool, limit: Duration) -> Result<(), Attempt> {
    let mut signal = SIGNAL.subscribe();
    if !run(app, "playList", json!({ "list": songs, "index": index, "start": start.max(0.), "token": token, "paused": paused })) {
        return Err(Attempt::Failed("the page couldn't be asked".into()));
    }
    let waited = tokio::time::timeout(limit, signal.wait_for(|signal| signal.started == Some(token)
        || signal.failed.as_ref().is_some_and(|(failed, _)| *failed == token) || TOKEN.load(Ordering::Acquire) != token)).await;
    if TOKEN.load(Ordering::Acquire) != token { return Err(Attempt::Superseded); }
    match waited {
        Ok(Ok(signal)) => match &signal.failed {
            Some((failed, reason)) if *failed == token && signal.started != Some(token) => Err(Attempt::Failed(reason.clone())),
            _ => Ok(()),
        },
        Ok(Err(_)) => Err(Attempt::Failed("the page's messages stopped".into())),
        Err(_) => Err(Attempt::Failed(format!("it didn't start in {} s", limit.as_secs()))),
    }
}

/// The player's buttons. None: the backup player is in use (youtube_music.rs answers).
pub(crate) async fn change(app: &AppHandle, change: Option<Value>) -> Option<Result<Option<Value>, &'static str>> {
    if backup_in_use() { return None; }
    let Some(change) = change else {
        let now = lock().now.clone();
        return Some(Ok((!now.is_null()).then_some(now)));
    };
    let mut state = lock();
    if state.now.is_null() { return Some(Ok(None)); }
    if let Some(volume) = change["volume"].as_f64().filter(|value| value.is_finite()) {
        run(app, "control", json!({ "action": "volume", "value": (volume.clamp(0., 1.) * 100.).round() }));
    }
    if let Some(on) = change["shuffle"].as_bool() { run(app, "control", json!({ "action": "shuffle", "value": on })); }
    if let Some(mode) = change["repeat"].as_str() {
        if !matches!(mode, "off" | "all" | "one") { return Some(Err("youtube-music-content")); }
        run(app, "control", json!({ "action": "repeat", "value": mode }));
    }
    if let Some(at) = change["position"].as_f64() {
        if !at.is_finite() || at < 0. { return Some(Err("youtube-music-content")); }
        run(app, "control", json!({ "action": "seek", "value": at }));
    }
    if let Some(action) = change["action"].as_str() {
        if !matches!(action, "play" | "pause" | "toggle" | "next" | "previous") { return Some(Err("youtube-music-content")); }
        let from = state.now["videoId"].as_str().map(str::to_owned);
        // Previous more than 3 s into a song starts it again: no new song to time.
        let restart = action == "previous" && state.now["elapsed"].as_f64().unwrap_or(0.) > 3.;
        if action == "next" || (action == "previous" && !restart) {
            let target = if action == "next" && state.now["repeat"].as_str() != Some("one") {
                state.queue["next"][0]["uri"].as_str().and_then(video_in)
            } else { None };
            state.press = Some(Press { at: Instant::now(), from, target, what: if action == "next" { "Next" } else { "Previous" }, by_start: false });
        }
        if !run(app, "control", json!({ "action": action })) { return Some(Err("youtube-music-content")); }
    }
    let now = optimistic_now(&state.now, &state.queue, &change);
    state.now = now.clone();
    emit(app, &state, None);
    Some(Ok(Some(now)))
}

/// Up next's changes (Play next, Add to queue, Remove, Move, play one now). None: the backup player is in use.
pub(crate) async fn queue(app: &AppHandle, change: Option<Value>) -> Option<Result<Option<Value>, &'static str>> {
    if backup_in_use() { return None; }
    let mut state = lock();
    let Some(change) = change else {
        return Some(Ok((!state.now.is_null() && !state.queue.is_null()).then(|| state.queue.clone())));
    };
    let action = change["action"].as_str().unwrap_or_default();
    match action {
        "next" | "add" => {
            let Some(video) = change["uri"].as_str().and_then(video_in) else { return Some(Err("youtube-music-content")) };
            if state.now.is_null() { return Some(Err("youtube-music-content")); }
            run(app, "queue", json!({ "action": action, "video": video, "upload": change["entry"]["upload"].as_bool().unwrap_or(false) }));
        }
        "remove" | "move" | "jump" => {
            let id = change["id"].as_str().unwrap_or_default();
            if action == "jump" {
                let from = state.now["videoId"].as_str().map(str::to_owned);
                let target = id.split('#').next().filter(|id| good_video(id)).map(str::to_owned);
                state.press = Some(Press { at: Instant::now(), from, target, what: "Up next", by_start: false });
            }
            run(app, "queue", json!({ "action": action, "id": id, "to": change["to"].as_u64() }));
        }
        _ => return Some(Err("youtube-music-content")),
    }
    let queue = optimistic_queue(&state.queue, &change);
    state.queue = queue.clone();
    emit(app, &state, Some(&queue));
    Some(Ok((!queue.is_null()).then_some(queue)))
}

/// Pauses the page's song (another of Core's players started, or Core is closing).
pub(crate) fn pause(app: &AppHandle) {
    let playing = lock().playing;
    if playing { run(app, "control", json!({ "action": "pause" })); }
}

/// Ready on highlight: the page and its player up, so the press only starts the song (one look; nothing is asked of
/// YouTube beyond loading the page once).
pub(crate) async fn warm(app: &AppHandle) -> bool {
    if app.get_webview_window(crate::eternal::ytm_page::LABEL).is_some() { return true; }
    crate::eternal::ytm_page::call(app, "ready", json!({}), Duration::from_secs(30)).await.is_ok()
}

// ---- The self-check (music_check.rs) ----

/// What played before the check, put back (paused) after it.
pub(crate) struct Saved { songs: Vec<Value>, start: f64 }

/// Starts a check: the screens keep showing what they showed, and the page plays silently.
pub(crate) fn check_begin(app: &AppHandle) -> Option<Saved> {
    let saved = {
        let mut state = lock();
        state.checking = true;
        let current = state.now["videoId"].as_str().filter(|id| good_video(id)).map(str::to_owned);
        let saved = current.map(|id| {
            let mut songs = vec![json!({ "id": id, "title": state.now["title"], "artist": state.now["artist"], "art": state.now["cover"], "upload": state.now["upload"] })];
            songs.extend(state.queue["next"].as_array().into_iter().flatten().filter_map(|entry| {
                let id = entry["uri"].as_str().and_then(video_in)?;
                Some(json!({ "id": id, "title": entry["title"], "artist": entry["artist"], "art": entry["art"], "upload": entry["upload"] }))
            }));
            Saved { songs, start: state.now["elapsed"].as_f64().unwrap_or(0.) }
        });
        saved
    };
    awake(app, true);
    run(app, "control", json!({ "action": "silent", "value": true }));
    saved
}

/// Plays `songs[index]` silently; ms from asking to the page reporting playback.
pub(crate) async fn check_play(app: &AppHandle, songs: &[Value], index: usize) -> Result<u128, String> {
    let began = Instant::now();
    crate::eternal::ytm_page::call(app, "ready", json!({}), Duration::from_secs(30)).await.map_err(|error| format!("the page didn't start ({error})"))?;
    run(app, "control", json!({ "action": "silent", "value": true }));
    let token = TOKEN.fetch_add(1, Ordering::AcqRel) + 1;
    match play_in_page(app, songs, index, 0., token, false, UPLOAD_START_LIMIT).await {
        Ok(()) => Ok(began.elapsed().as_millis()),
        Err(Attempt::Failed(reason)) => Err(reason),
        Err(Attempt::Superseded) => Err("another song was asked for meanwhile".into()),
    }
}

/// Presses Next; ms until another song plays.
pub(crate) async fn check_next(app: &AppHandle) -> Result<u128, String> {
    let mut signal = SIGNAL.subscribe();
    let from = signal.borrow().playing.clone();
    let began = Instant::now();
    if !run(app, "control", json!({ "action": "next" })) { return Err("the page couldn't be asked".into()); }
    let played = tokio::time::timeout(Duration::from_secs(12), signal.wait_for(|signal| signal.playing.is_some() && signal.playing != from)).await
        .is_ok_and(|answer| answer.is_ok());
    if played { Ok(began.elapsed().as_millis()) } else { Err("no other song played within 12 s".into()) }
}

/// Lets the song playing run into the next from 4 s before its end; the gap between them (ms).
pub(crate) async fn check_gap(app: &AppHandle) -> Result<u64, String> {
    let duration = lock().now["duration"].as_f64().unwrap_or(0.);
    if duration < 10. { return Err("the song's length isn't known yet".into()); }
    let mut signal = SIGNAL.subscribe();
    let before = signal.borrow().gaps;
    // A seek is not a press: the song running out into the next is measured as it would be in use.
    tokio::time::sleep(Duration::from_millis(3200)).await;
    run(app, "control", json!({ "action": "seek", "value": duration - 4. }));
    let followed = tokio::time::timeout(Duration::from_secs(15), signal.wait_for(|signal| signal.gaps > before)).await
        .is_ok_and(|answer| answer.is_ok());
    if !followed { return Err("the next song didn't follow within 15 s".into()); }
    let gap = lock().gaps.back().copied();
    gap.ok_or_else(|| "no gap was measured".into())
}

/// How far the song moved in `seconds` while Core's page stays hidden, and whether the page said it was hidden.
pub(crate) async fn check_hidden(seconds: u64) -> (f64, bool) {
    let first = lock().now["elapsed"].as_f64().unwrap_or(0.);
    tokio::time::sleep(Duration::from_secs(seconds)).await;
    let state = lock();
    (state.now["elapsed"].as_f64().unwrap_or(0.) - first, state.hidden)
}

/// Ends a check: the page's volume back, what played before put back (paused) or nothing loaded, the screens told.
pub(crate) async fn check_end(app: &AppHandle, saved: Option<Saved>) {
    run(app, "control", json!({ "action": "stop" }));
    // Put back while still silent (the page starts a song before it can pause it), then the volume as it was.
    let restored = match saved {
        Some(saved) => {
            let token = TOKEN.fetch_add(1, Ordering::AcqRel) + 1;
            play_in_page(app, &saved.songs, 0, saved.start, token, true, START_LIMIT).await.is_ok()
        }
        None => false,
    };
    run(app, "control", json!({ "action": "silent", "value": false }));
    let mut state = lock();
    state.checking = false;
    if !restored { state.now = Value::Null; state.queue = Value::Null; state.playing = false; }
    let queue = state.queue.clone();
    emit(app, &state, Some(&queue));
    drop(state);
    if restored { run(app, "publish", json!({})); } else { awake(app, false); }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_page_plays_unless_it_just_failed_and_uploads_always_try_it() {
        let now = Instant::now();
        assert_eq!(route(false, &Mode::Page, now), Route::Page);
        assert_eq!(route(true, &Mode::Page, now), Route::Page);
        let failed = Mode::Backup { since: now, reason: "x".into() };
        assert_eq!(route(false, &failed, now + Duration::from_secs(30)), Route::Backup);
        assert_eq!(route(true, &failed, now + Duration::from_secs(30)), Route::Page);
        assert_eq!(route(false, &failed, now + PAGE_AGAIN_AFTER), Route::Page);
    }

    #[test]
    fn two_failed_starts_switch_ordinary_songs_to_the_backup_and_uploads_have_none() {
        assert_eq!(after_failure(1, false), AfterFailure::TryAgain);
        assert_eq!(after_failure(1, true), AfterFailure::TryAgain);
        assert_eq!(after_failure(2, false), AfterFailure::Backup);
        assert_eq!(after_failure(2, true), AfterFailure::NoBackup);
        assert_eq!(backup_line("it didn't start in 12 s"),
            "[core:music] page player failed: it didn't start in 12 s; using the backup player for ordinary songs");
    }

    #[test]
    fn the_timing_line_runs_from_the_press_to_the_page_playing() {
        assert_eq!(press_line(420, "song", "abcdefghijk", way_name("queue")),
            "[core:music] press to sound: 420 ms, page player (song abcdefghijk, through YouTube Music's own queue)");
        assert_eq!(press_line(95, "Next", "abcdefghijk", ""), "[core:music] press to sound: 95 ms, page player (Next abcdefghijk)");
    }

    #[test]
    fn lists_become_the_pages_songs_with_the_chosen_one_in_them() {
        assert_eq!(video_in("/watch?v=abcdefghijk").as_deref(), Some("abcdefghijk"));
        assert_eq!(video_in("/watch?v=abc"), None);
        assert_eq!(video_in("/browse/MPREb_x"), None);
        let list = json!([
            { "kind": "track", "path": "/watch?v=aaaaaaaaaaa", "id": "aaaaaaaaaaa", "title": "A", "subtitle": "Someone" },
            { "kind": "album", "path": "/browse/MPREb_x", "id": "MPREb_x", "title": "An album" },
            { "kind": "track", "path": "/watch?v=bbbbbbbbbbb", "id": "bbbbbbbbbbb", "title": "B", "upload": true },
        ]);
        let (songs, index) = songs_from(&list, "bbbbbbbbbbb");
        assert_eq!(songs.len(), 2);
        assert_eq!(index, 1);
        assert_eq!(songs[0]["artist"], "Someone");
        assert_eq!(songs[1]["upload"], true);
        let (alone, index) = songs_from(&Value::Null, "ccccccccccc");
        assert_eq!((alone.len(), index), (1, 0));
    }

    #[test]
    fn buttons_show_at_once() {
        let now = json!({ "videoId": "aaaaaaaaaaa", "title": "A", "playing": true, "volume": 0.5, "repeat": "off", "elapsed": 30. });
        let queue = json!({ "current": { "id": "aaaaaaaaaaa#0" }, "next": [{ "id": "bbbbbbbbbbb#0", "uri": "/watch?v=bbbbbbbbbbb", "title": "B", "art": "https://x", "seconds": 200. }] });
        assert_eq!(optimistic_now(&now, &queue, &json!({ "action": "toggle" }))["playing"], false);
        assert_eq!(optimistic_now(&now, &queue, &json!({ "volume": 0.8 }))["volume"], 0.8);
        let next = optimistic_now(&now, &queue, &json!({ "action": "next" }));
        assert_eq!((next["title"].as_str(), next["videoId"].as_str(), next["loading"].as_bool(), next["elapsed"].as_f64()), (Some("B"), Some("bbbbbbbbbbb"), Some(true), Some(0.)));
        let mut one = now.clone();
        one["repeat"] = json!("one");
        assert_eq!(optimistic_now(&one, &queue, &json!({ "action": "next" }))["title"], "A");
        let away = json!({ "videoId": "aaaaaaaaaaa", "playing": false, "elsewhere": true, "notice": "elsewhere" });
        let back = optimistic_now(&away, &queue, &json!({ "action": "toggle" }));
        assert_eq!((back["playing"].as_bool(), back["elsewhere"].as_bool(), back["notice"].is_null()), (Some(true), Some(false), true));
    }

    #[test]
    fn up_next_changes_show_at_once() {
        let queue = json!({ "current": { "id": "a#0" }, "next": [{ "id": "b#0" }, { "id": "c#0" }, { "id": "d#0" }] });
        let ids = |queue: &Value| queue["next"].as_array().unwrap().iter().map(|entry| entry["id"].as_str().unwrap().to_owned()).collect::<Vec<_>>();
        assert_eq!(ids(&optimistic_queue(&queue, &json!({ "action": "remove", "id": "c#0" }))), ["b#0", "d#0"]);
        assert_eq!(ids(&optimistic_queue(&queue, &json!({ "action": "move", "id": "b#0", "to": 2 }))), ["c#0", "d#0", "b#0"]);
        let jumped = optimistic_queue(&queue, &json!({ "action": "jump", "id": "c#0" }));
        assert_eq!((jumped["current"]["id"].as_str(), ids(&jumped)), (Some("c#0"), vec!["d#0".to_owned()]));
        let added = optimistic_queue(&queue, &json!({ "action": "next", "uri": "/watch?v=eeeeeeeeeee", "entry": { "title": "E" } }));
        assert_eq!(ids(&added)[0], "eeeeeeeeeee#new");
        assert!(optimistic_queue(&Value::Null, &json!({ "action": "remove", "id": "b#0" })).is_null());
    }
}
