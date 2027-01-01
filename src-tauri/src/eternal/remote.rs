//! Core 4.1.0 (drawing 113): his Sofabaton X2 remote and its small WB1 button.
//!
//! The hub sends one plain web request on the home network for each press. This listens for them, and does as little as it can:
//! - Nothing listens until he pairs the remote (Core Control › Your remote), and nothing after "Forget this remote".
//! - Only on this PC's own home network address (phone_send.rs `pick`), one fixed port, and only from the same network.
//! - The path carries a random 128-bit part, kept in Windows' Credential Manager and never logged. The rest must be one of a
//!   fixed list of button names: never a command, a text or an address. GET only, no body, 2 KB of head at most.
//! - The first OK pressed while Core waits for it gives the hub's address; after that only that address is heard. The phone
//!   that opened the list can't pair itself by following an address.
//! - Twenty-five presses a second at most.
//! What a button does is the page's choice (src/eternal/remote): it gets the button's name and what is in front, and during a game
//! only volume, music and his two button shortcuts do anything. Core never comes forward for a press, and no press is ever
//! turned into a key, so none can reach a game. Locks, the garage and the alarm: home_assistant.rs refuses them for every caller.
//!
//! The hub repeats a held button about four times a second and never says when it is let go (the community's notes on it;
//! not seen on his yet): `Runs` makes a press, its repeats and an end out of that. Log: `[core:remote]`, names only.

use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

pub mod rules {
    use std::time::{Duration, Instant};

    /// Every button there is. Anything else in the path is answered with nothing.
    pub const BUTTONS: [&str; 24] = ["ok", "up", "down", "left", "right", "back", "home", "menu", "volup", "voldown", "mute", "chup", "chdown",
        "previous", "play", "next", "touch1", "touch2", "touch3", "touch4", "touch5", "touch6", "one", "two"];
    /// Those with an address of their own for a long press.
    pub const LONG: [&str; 7] = ["ok", "back", "home", "menu", "play", "previous", "next"];

    /// A list name back to the button: (name, long press).
    pub fn button(name: &str) -> Option<(&'static str, bool)> {
        if let Some(found) = BUTTONS.iter().find(|known| **known == name) { return Some((found, false)); }
        let short = name.strip_suffix("-long")?;
        LONG.iter().find(|known| **known == short).map(|found| (*found, true))
    }

    /// What an address asks for.
    #[derive(Debug, PartialEq)]
    pub enum Route { Press(&'static str, bool), List, Nothing }

    /// `/<secret>/<button>` is a press; `/<list>/` the list of addresses while he pairs. All else is nothing.
    pub fn route(path: &str, secret: &str, list: Option<&str>) -> Route {
        if path.len() > 120 || path.contains(['?', '#', '%', '\\']) { return Route::Nothing; }
        let Some((first, rest)) = path.strip_prefix('/').and_then(|path| path.split_once('/')) else { return Route::Nothing };
        if secret.len() == 32 && same(first, secret) { return button(rest).map_or(Route::Nothing, |(name, long)| Route::Press(name, long)); }
        if list.is_some_and(|list| list.len() == 32 && same(first, list)) && rest.is_empty() { return Route::List; }
        Route::Nothing
    }

    /// Without stopping at the first different letter.
    fn same(given: &str, real: &str) -> bool {
        let (a, b) = (given.as_bytes(), real.as_bytes());
        a.len() == b.len() && a.iter().zip(b).fold(0u8, |sum, (x, y)| sum | (x ^ y)) == 0
    }

    /// The path of a request's head, or why it isn't taken.
    pub fn path(head: &str) -> Result<&str, &'static str> {
        let mut lines = head.split("\r\n");
        let mut first = lines.next().unwrap_or("").split(' ');
        let (method, target, version) = (first.next().unwrap_or(""), first.next().unwrap_or(""), first.next().unwrap_or(""));
        if method != "GET" { return Err("405 Method Not Allowed"); }
        if !version.starts_with("HTTP/1.") || first.next().is_some() { return Err("400 Bad Request"); }
        for line in lines {
            let Some((name, value)) = line.split_once(':') else { continue };
            let name = name.trim();
            if name.eq_ignore_ascii_case("transfer-encoding") || (name.eq_ignore_ascii_case("content-length") && value.trim() != "0") { return Err("413 Content Too Large"); }
        }
        Ok(target)
    }

    /// What the page hears about a button.
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    pub enum Kind { Press, Again, Release, Twice, Long }

    impl Kind {
        pub fn word(self) -> &'static str { match self { Kind::Press => "press", Kind::Again => "again", Kind::Release => "release", Kind::Twice => "twice", Kind::Long => "long" } }
    }

    /// Buttons whose held repeats step on (the gap to the next may be a little late).
    fn steps(name: &str) -> bool { matches!(name, "up" | "down" | "left" | "right" | "volup" | "voldown" | "chup" | "chdown") }
    /// The hub repeats about every 250 ms: a longer silence is a let-go. A shorter one for the buttons that only press, so a
    /// second press soon after the first still counts as one.
    pub fn gap(name: &str) -> Duration { Duration::from_millis(if steps(name) || name == "home" { 450 } else { 340 }) }

    struct Run { name: &'static str, count: u32, last: Instant }

    /// Turns single arrivals into a press, its repeats and an end. One button at a time: a remote has one thumb.
    #[derive(Default)]
    pub struct Runs { run: Option<Run> }

    impl Runs {
        pub fn busy(&self) -> bool { self.run.is_some() }

        pub fn hear(&mut self, name: &'static str, long: bool, now: Instant) -> Vec<(&'static str, Kind, u32)> {
            let mut out = Vec::new();
            if long { out.extend(self.end()); out.push((name, Kind::Long, 1)); return out; }
            if let Some(run) = self.run.as_mut().filter(|run| run.name == name && now.saturating_duration_since(run.last) <= gap(name)) {
                run.count += 1;
                run.last = now;
                // Home waits to be told apart: twice is the other screen, three or more is a hold.
                if name == "home" { if run.count == 3 { out.push((name, Kind::Long, 3)); } } else { out.push((name, Kind::Again, run.count)); }
                return out;
            }
            out.extend(self.end());
            self.run = Some(Run { name, count: 1, last: now });
            if name != "home" { out.push((name, Kind::Press, 1)); }
            out
        }

        /// Called about ten times a second while a button is down.
        pub fn tick(&mut self, now: Instant) -> Vec<(&'static str, Kind, u32)> {
            if self.run.as_ref().is_some_and(|run| now.saturating_duration_since(run.last) > gap(run.name)) { self.end() } else { Vec::new() }
        }

        fn end(&mut self) -> Vec<(&'static str, Kind, u32)> {
            let Some(run) = self.run.take() else { return Vec::new() };
            match (run.name, run.count) {
                ("home", 1) => vec![("home", Kind::Press, 1)],
                ("home", 2) => vec![("home", Kind::Twice, 2)],
                (_, 1) => Vec::new(),
                (name, count) => vec![(name, Kind::Release, count)],
            }
        }
    }

    /// At most twenty-five presses a second, forty in a burst.
    pub struct Rate { left: f32, at: Option<Instant> }
    impl Default for Rate { fn default() -> Self { Self { left: 40.0, at: None } } }
    impl Rate {
        pub fn allow(&mut self, now: Instant) -> bool {
            let passed = self.at.map_or(0.0, |at| now.saturating_duration_since(at).as_secs_f32());
            self.at = Some(now);
            self.left = (self.left + passed * 25.0).min(40.0);
            if self.left < 1.0 { return false; }
            self.left -= 1.0;
            true
        }
    }

    /// What one press does to the pairing.
    #[derive(Debug, PartialEq)]
    pub enum Heard { Take, Pair, NotTheRemote, NotYet }

    pub fn heard(waiting: bool, phones: &[std::net::IpAddr], hub: Option<std::net::IpAddr>, from: std::net::IpAddr, name: &str) -> Heard {
        if waiting {
            if phones.contains(&from) { return Heard::NotTheRemote; }
            return if name == "ok" { Heard::Pair } else { Heard::NotYet };
        }
        if hub == Some(from) { Heard::Take } else { Heard::NotTheRemote }
    }
}

use rules::{Heard, Kind, Rate, Route, Runs};

/// Always the same one, since he types it into the remote's app once.
pub const PORT: u16 = 41_610;
const SECRET: &str = "remote-path";
/// The list and the wait for the first press close by themselves.
const WAIT: Duration = Duration::from_secs(30 * 60);

#[derive(Default)]
struct State {
    secret: String,
    hub: Option<IpAddr>,
    /// While he pairs: the list's own random part, when it closes, and who opened it.
    list: Option<(String, Instant)>,
    phones: Vec<IpAddr>,
    address: Option<Ipv4Addr>,
    /// "network" (no home network address), "port" (taken), or nothing.
    trouble: Option<&'static str>,
    /// Something else on the network pressed with the right address: the hub may have a new one.
    stranger: bool,
    runs: Runs,
    rate: Rate,
}

static STATE: Mutex<Option<State>> = Mutex::new(None);
static GENERATION: AtomicU64 = AtomicU64::new(0);
static LISTENING: AtomicBool = AtomicBool::new(false);

fn with<T>(work: impl FnOnce(&mut State) -> T) -> T { work(STATE.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(State::default)) }
fn log(line: &str) { crate::log::info(&format!("[core:remote] {line}")); }

fn hub_file() -> std::path::PathBuf { crate::paths::get().data().join("remote-hub.txt") }

fn random() -> Option<String> {
    let mut bytes = [0u8; 16];
    getrandom::getrandom(&mut bytes).ok()?;
    Some(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct RemoteState {
    /// off | waiting | ready
    pub phase: &'static str,
    /// The list for the phone, while waiting. Only the page reads it, for its QR code.
    pub list: Option<String>,
    /// "192.168.1.20:41610", to keep the same in the router.
    pub address: Option<String>,
    pub trouble: Option<&'static str>,
    pub stranger: bool,
    /// Windows' firewall has a rule that keeps Core from being reached.
    pub blocked: bool,
}

fn state() -> RemoteState {
    let mut out = with(|state| {
        let waiting = state.list.as_ref().filter(|(_, until)| *until > Instant::now());
        RemoteState {
            phase: if waiting.is_some() { "waiting" } else if state.hub.is_some() { "ready" } else { "off" },
            list: waiting.zip(state.address).map(|((list, _), address)| format!("http://{address}:{PORT}/{list}/")),
            address: state.address.map(|address| format!("{address}:{PORT}")),
            trouble: state.trouble,
            stranger: state.stranger,
            blocked: false,
        }
    });
    if out.phase != "off" { out.blocked = super::lgtv::firewall_blocks(); }
    out
}

fn tell(app: &AppHandle) { let _ = app.emit_to("main", "core-remote-state", ()); }

/// Core's start: listens only when a remote was paired before.
pub fn start(app: &AppHandle) {
    let Some(hub) = std::fs::read_to_string(hub_file()).ok().and_then(|text| text.trim().parse::<IpAddr>().ok()) else { return };
    let Some(secret) = super::vault::get_held(SECRET).filter(|secret| secret.len() == 32) else { return };
    with(|state| { state.hub = Some(hub); state.secret = secret; });
    listen(app);
}

fn listen(app: &AppHandle) {
    if LISTENING.swap(true, Ordering::SeqCst) { return; }
    let (app, generation) = (app.clone(), GENERATION.fetch_add(1, Ordering::SeqCst) + 1);
    tauri::async_runtime::spawn(async move {
        loop {
            keep(&app, generation).await;
            with(|state| { state.address = None; state.runs = Runs::default(); });
            LISTENING.store(false, Ordering::SeqCst);
            // Paired again just as it stopped: that call saw it still listening.
            if !wanted(generation) || LISTENING.swap(true, Ordering::SeqCst) { break; }
        }
        log("stopped listening");
    });
}

/// Nobody is paired and nobody waits: the port is let go.
fn wanted(generation: u64) -> bool {
    GENERATION.load(Ordering::SeqCst) == generation && with(|state| {
        if state.list.as_ref().is_some_and(|(_, until)| *until <= Instant::now()) { state.list = None; state.phones.clear(); }
        state.hub.is_some() || state.list.is_some()
    })
}

async fn keep(app: &AppHandle, generation: u64) {
    let slots = Arc::new(tokio::sync::Semaphore::new(4));
    while wanted(generation) {
        let (nics, best) = tauri::async_runtime::spawn_blocking(super::phone_send::adapters).await.unwrap_or_default();
        let Some(nic) = super::phone_send::pick(&nics, best) else {
            if with(|state| state.trouble.replace("network") != Some("network")) { log("no home network address to listen on"); tell(app); }
            tokio::time::sleep(Duration::from_secs(5)).await;
            continue;
        };
        let listener = match tokio::net::TcpListener::bind(SocketAddr::new(IpAddr::V4(nic.address), PORT)).await {
            Ok(listener) => listener,
            Err(error) => {
                if with(|state| state.trouble.replace("port") != Some("port")) { log(&format!("port {PORT} couldn't be opened: {error}")); tell(app); }
                tokio::time::sleep(Duration::from_secs(5)).await;
                continue;
            }
        };
        with(|state| { state.trouble = None; state.address = Some(nic.address); });
        log(&format!("listening on port {PORT}, home network only"));
        tell(app);
        let mut looked = Instant::now();
        while wanted(generation) {
            // The PC's address can change (a new lease, Wi-Fi to cable): looked at twice a minute.
            if looked.elapsed() > Duration::from_secs(30) {
                looked = Instant::now();
                let (nics, best) = tauri::async_runtime::spawn_blocking(super::phone_send::adapters).await.unwrap_or_default();
                if super::phone_send::pick(&nics, best).map(|now| now.address) != Some(nic.address) { log("this PC's address changed: opening again"); break; }
            }
            let down = with(|state| state.runs.busy());
            let accepted = tokio::time::timeout(Duration::from_millis(if down { 90 } else { 400 }), listener.accept()).await;
            if down { let ended = with(|state| state.runs.tick(Instant::now())); send(app, ended); }
            let (stream, peer) = match accepted {
                Ok(Ok(found)) => found,
                // Never a busy loop on a port that keeps failing.
                Ok(Err(_)) => { tokio::time::sleep(Duration::from_millis(200)).await; continue; }
                Err(_) => continue,
            };
            if !super::phone_send::same_network(peer.ip(), &nic) { continue; }
            let Ok(permit) = slots.clone().try_acquire_owned() else { continue };
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let _permit = permit;
                let _ = tokio::time::timeout(Duration::from_secs(4), answer(&app, stream, peer.ip())).await;
            });
        }
    }
}

async fn answer(app: &AppHandle, mut stream: tokio::net::TcpStream, peer: IpAddr) {
    let peer = match peer { IpAddr::V6(v6) => v6.to_ipv4_mapped().map_or(IpAddr::V6(v6), IpAddr::V4), v4 => v4 };
    let (mut head, mut part) = (Vec::new(), [0u8; 512]);
    while !head.windows(4).any(|end| end == b"\r\n\r\n") {
        match stream.read(&mut part).await { Ok(0) | Err(_) => return, Ok(n) => head.extend_from_slice(&part[..n]) }
        if head.len() > 2048 { return reply(&mut stream, "431 Request Header Fields Too Large", "").await; }
    }
    let head = String::from_utf8_lossy(&head).into_owned();
    let path = match rules::path(&head) { Ok(path) => path, Err(status) => return reply(&mut stream, status, "").await };
    let (route, page) = with(|state| {
        let list = state.list.as_ref().filter(|(_, until)| *until > Instant::now()).map(|(list, _)| list.as_str());
        let route = rules::route(path, &state.secret, list);
        if route == Route::List && state.phones.len() < 8 && !state.phones.contains(&peer) { state.phones.push(peer); }
        let page = (route == Route::List).then(|| state.address.map(|address| list_page(&format!("http://{address}:{PORT}/{}", state.secret)))).flatten();
        (route, page)
    });
    match route {
        Route::Nothing => reply(&mut stream, "404 Not Found", "").await,
        Route::List => reply(&mut stream, "200 OK", page.as_deref().unwrap_or("")).await,
        Route::Press(name, long) => {
            let status = press(app, peer, name, long);
            reply(&mut stream, status, "").await;
        }
    }
}

fn press(app: &AppHandle, peer: IpAddr, name: &'static str, long: bool) -> &'static str {
    let now = Instant::now();
    let (what, allowed, new_stranger, out) = with(|state| {
        if !state.rate.allow(now) { return (Heard::Take, false, false, Vec::new()); }
        let what = rules::heard(state.list.as_ref().is_some_and(|(_, until)| *until > now), &state.phones, state.hub, peer, name);
        match what {
            Heard::Take => (what, true, false, state.runs.hear(name, long, now)),
            Heard::Pair => { state.hub = Some(peer); state.list = None; state.phones.clear(); state.stranger = false; (what, true, false, Vec::new()) }
            Heard::NotTheRemote if state.list.is_none() => { let new = !state.stranger; state.stranger = true; (what, true, new, Vec::new()) }
            _ => (what, true, false, Vec::new()),
        }
    });
    if !allowed { return "429 Too Many Requests"; }
    match what {
        Heard::Take => { send(app, out); "204 No Content" }
        Heard::Pair => {
            if let Err(error) = std::fs::write(hub_file(), peer.to_string()) { log(&format!("the remote's address couldn't be kept: {error}")); }
            log("paired: the first OK came");
            let _ = app.emit_to("main", "core-remote", Event { button: name, kind: "paired", count: 1, front: front() });
            tell(app);
            "204 No Content"
        }
        Heard::NotYet => "204 No Content",
        Heard::NotTheRemote => {
            if new_stranger { log("a press came from another address on the home network: not taken"); tell(app); }
            "403 Forbidden"
        }
    }
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct Event { button: &'static str, kind: &'static str, count: u32, front: &'static str }

/// What is in front: Core, a game, or something else (the desktop, an app). Only Core's own pages take the arrows.
fn front() -> &'static str {
    if super::hold::game_in_front().is_some() { "game" } else if super::procs::core_in_front() { "core" } else { "other" }
}

fn send(app: &AppHandle, heard: Vec<(&'static str, Kind, u32)>) {
    if heard.is_empty() { return; }
    let front = front();
    for (button, kind, count) in heard {
        if kind != Kind::Again { crate::log::info(&format!("[core:remote] {button} {} ({front})", kind.word())); }
        let _ = app.emit_to("main", "core-remote", Event { button, kind: kind.word(), count, front });
    }
}

async fn reply(stream: &mut tokio::net::TcpStream, status: &str, page: &str) {
    let head = format!("HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n", page.len());
    let _ = stream.write_all(head.as_bytes()).await;
    let _ = stream.write_all(page.as_bytes()).await;
    let _ = stream.flush().await;
}

/// The names as the list shows them, in the order he fills them in.
const NAMED: [(&str, &str); 31] = [("ok", "OK"), ("up", "Up"), ("down", "Down"), ("left", "Left"), ("right", "Right"), ("back", "Back"), ("home", "Home"),
    ("menu", "Menu"), ("volup", "Volume up"), ("voldown", "Volume down"), ("mute", "Mute"), ("chup", "Channel up"), ("chdown", "Channel down"),
    ("previous", "Previous"), ("play", "Play and pause"), ("next", "Next"), ("touch1", "Touch shortcut 1"), ("touch2", "Touch shortcut 2"),
    ("touch3", "Touch shortcut 3"), ("touch4", "Touch shortcut 4"), ("touch5", "Touch shortcut 5"), ("touch6", "Touch shortcut 6"),
    ("one", "Small button, once"), ("two", "Small button, twice"),
    ("ok-long", "OK, long press"), ("back-long", "Back, long press"), ("home-long", "Home, long press"), ("menu-long", "Menu, long press"),
    ("play-long", "Play, long press"), ("previous-long", "Previous, long press"), ("next-long", "Next, long press")];

fn list_page(base: &str) -> String {
    let rows: String = NAMED.iter().map(|(id, name)| format!(
        r#"<div class="r"><b>{name}</b><input readonly value="{base}/{id}"><button onclick="var i=this.previousElementSibling;i.select();i.setSelectionRange(0,999);document.execCommand('copy');this.textContent='Copied'">Copy</button></div>"#)).collect();
    format!(r#"<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Your remote in Core</title>
<style>body{{margin:0;padding:28px 18px 40px;background:#000;color:#f4f4f1;font:17px/1.4 system-ui,sans-serif}}h1{{font-size:24px;margin:0 0 6px}}p{{margin:0 0 20px;color:rgb(244 244 241/.66)}}
.r{{display:grid;grid-template-columns:1fr auto;gap:6px 12px;align-items:center;padding:14px 16px;margin:0 0 10px;border-radius:14px;box-shadow:inset 0 0 0 1px rgb(244 244 241/.16)}}.r b{{grid-column:1/-1}}
input{{min-width:0;background:#111;color:#f4f4f1;border:0;border-radius:8px;padding:10px;font:14px ui-monospace,monospace}}button{{padding:10px 16px;border:0;border-radius:10px;background:#E0314A;color:#fff;font:650 15px system-ui}}</style></head>
<body><h1>Your remote in Core</h1><p>In the remote's app, add a Wi-Fi device with one GET command for each button, and give it the address here. Skip the ones you don't need. Then press OK on the remote. What each button does is set in Core, so you do this once.</p>{rows}</body></html>"#)
}

#[tauri::command(async)]
pub fn remote_state() -> RemoteState { state() }

/// Starts (or starts again) the wait for the first press. The addresses stay the ones he typed before.
#[tauri::command(async)]
pub fn remote_pair(app: AppHandle) -> Result<RemoteState, String> {
    let kept = super::vault::get_held(SECRET).filter(|secret| secret.len() == 32);
    let (Some(list), Some(secret)) = (random(), kept.clone().or_else(random)) else { return Err("random".into()) };
    if kept.is_none() { super::vault::set_held(SECRET, &secret)?; }
    with(|state| { state.secret = secret; state.list = Some((list, Instant::now() + WAIT)); state.phones.clear(); state.stranger = false; });
    log("waiting for the remote's first OK");
    listen(&app);
    // The address is there a moment after the port opens.
    for _ in 0..40 {
        if with(|state| state.address.is_some() || state.trouble.is_some()) { break; }
        std::thread::sleep(Duration::from_millis(50));
    }
    Ok(state())
}

#[tauri::command(async)]
pub fn remote_pair_stop(app: AppHandle) { with(|state| { state.list = None; state.phones.clear(); }); tell(&app); }

/// Forgets the remote: nothing listens, and the addresses in the remote's app stop working for good.
#[tauri::command(async)]
pub fn remote_forget(app: AppHandle) -> Result<(), String> {
    super::vault::set_held(SECRET, "")?;
    let _ = std::fs::remove_file(hub_file());
    with(|state| { state.hub = None; state.list = None; state.phones.clear(); state.secret.clear(); state.stranger = false; });
    log("forgotten");
    tell(&app);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::rules::*;
    use std::time::{Duration, Instant};

    const SECRET: &str = "0123456789abcdef0123456789abcdef";
    const LIST: &str = "fedcba9876543210fedcba9876543210";

    #[test]
    fn only_the_fixed_list_of_buttons_answers() {
        let press = |name: &str| route(&format!("/{SECRET}/{name}"), SECRET, None);
        assert_eq!(press("ok"), Route::Press("ok", false));
        assert_eq!(press("ok-long"), Route::Press("ok", true));
        for other in ["", "OK", "unlock", "garage", "volup-long", "ok/", "ok/up", "../ok", "ok?x=1", "ok%20", "say hello"] { assert_eq!(press(other), Route::Nothing, "{other}"); }
        assert_eq!(route("/ok", SECRET, None), Route::Nothing);
        assert_eq!(route(&format!("/{LIST}/ok"), SECRET, None), Route::Nothing);
        assert_eq!(route("//ok", "", None), Route::Nothing); // never paired: an empty secret opens nothing
        assert_eq!(route(&format!("/{LIST}/"), SECRET, None), Route::Nothing);
        assert_eq!(route(&format!("/{LIST}/"), SECRET, Some(LIST)), Route::List);
        assert_eq!(route(&format!("/{LIST}/ok"), SECRET, Some(LIST)), Route::Nothing);
    }

    #[test]
    fn every_listed_address_is_a_button() {
        for (id, _) in super::NAMED { assert!(button(id).is_some(), "{id}"); }
        assert_eq!(super::NAMED.len(), BUTTONS.len() + LONG.len());
        let page = super::list_page("http://192.168.1.2:41610/x");
        assert!(page.contains("http://192.168.1.2:41610/x/two\"") && page.contains("Small button, twice"));
    }

    #[test]
    fn a_request_is_a_get_with_nothing_in_it() {
        assert_eq!(path("GET /a/ok HTTP/1.1\r\nHost: x\r\n\r\n"), Ok("/a/ok"));
        assert_eq!(path("GET /a/ok HTTP/1.1\r\nContent-Length: 0\r\n\r\n"), Ok("/a/ok"));
        for bad in ["POST /a/ok HTTP/1.1\r\n\r\n", "GET /a/ok\r\n\r\n", "GET /a/ok HTTP/1.1\r\ncontent-length: 5\r\n\r\n", "GET /a/ok HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n",
            "GET /a /b HTTP/1.1\r\n\r\n", ""] { assert!(path(bad).is_err(), "{bad}"); }
    }

    #[test]
    fn steady_repeats_are_one_hold_that_ends_when_they_stop() {
        let (start, mut runs) = (Instant::now(), Runs::default());
        let at = |ms: u64| start + Duration::from_millis(ms);
        assert_eq!(runs.hear("down", false, at(0)), [("down", Kind::Press, 1)]);
        assert_eq!(runs.hear("down", false, at(250)), [("down", Kind::Again, 2)]);
        assert_eq!(runs.hear("down", false, at(520)), [("down", Kind::Again, 3)]);
        assert!(runs.tick(at(900)).is_empty());
        assert_eq!(runs.tick(at(980)), [("down", Kind::Release, 3)]);
        assert!(!runs.busy() && runs.tick(at(2000)).is_empty());
        // A single press has no end to tell, and a new button ends the one before.
        assert_eq!(runs.hear("ok", false, at(3000)), [("ok", Kind::Press, 1)]);
        assert!(runs.tick(at(3400)).is_empty() && !runs.busy());
        runs.hear("volup", false, at(4000)); runs.hear("volup", false, at(4250));
        assert_eq!(runs.hear("mute", false, at(4300)), [("volup", Kind::Release, 2), ("mute", Kind::Press, 1)]);
    }

    #[test]
    fn two_quick_presses_of_ok_are_two() {
        let (start, mut runs) = (Instant::now(), Runs::default());
        runs.hear("ok", false, start);
        assert_eq!(runs.hear("ok", false, start + Duration::from_millis(360)), [("ok", Kind::Press, 1)]);
    }

    #[test]
    fn home_once_twice_and_held() {
        let start = Instant::now();
        let at = |ms: u64| start + Duration::from_millis(ms);
        let mut runs = Runs::default();
        assert!(runs.hear("home", false, at(0)).is_empty());
        assert_eq!(runs.tick(at(460)), [("home", Kind::Press, 1)]);
        runs.hear("home", false, at(1000));
        assert!(runs.hear("home", false, at(1300)).is_empty());
        assert_eq!(runs.tick(at(1760)), [("home", Kind::Twice, 2)]);
        runs.hear("home", false, at(3000)); runs.hear("home", false, at(3250));
        assert_eq!(runs.hear("home", false, at(3500)), [("home", Kind::Long, 3)]);
        assert_eq!(runs.tick(at(4000)), [("home", Kind::Release, 3)]);
        assert_eq!(runs.hear("home", true, at(5000)), [("home", Kind::Long, 1)]);
    }

    #[test]
    fn the_first_ok_pairs_and_only_that_address_is_heard_after() {
        let ip = |last: u8| std::net::IpAddr::from([192, 168, 1, last]);
        let phones = [ip(9)];
        assert_eq!(heard(true, &phones, None, ip(9), "ok"), Heard::NotTheRemote); // the phone following an address
        assert_eq!(heard(true, &phones, None, ip(5), "volup"), Heard::NotYet);
        assert_eq!(heard(true, &phones, None, ip(5), "ok"), Heard::Pair);
        assert_eq!(heard(false, &[], Some(ip(5)), ip(5), "volup"), Heard::Take);
        assert_eq!(heard(false, &[], Some(ip(5)), ip(6), "volup"), Heard::NotTheRemote);
        assert_eq!(heard(false, &[], None, ip(5), "ok"), Heard::NotTheRemote);
    }

    #[test]
    fn a_flood_is_cut_off_and_passes() {
        let (start, mut rate) = (Instant::now(), Rate::default());
        assert_eq!((0..100).filter(|_| rate.allow(start)).count(), 40);
        assert!(rate.allow(start + Duration::from_millis(100)));
    }
}
