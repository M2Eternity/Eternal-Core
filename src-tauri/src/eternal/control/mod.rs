//! Core Control (Core 2.0.0, Mark II): Core reads your real controllers through SDL3, hides them from every other
//! program while a game runs, and gives the game one virtual Xbox pad per player, mapped through each player's
//! profile. Spec: Mark II spec › Core Control; boards M2ControlWidget, M2ControlRemap, M2ControlTester.
//!
//! How it is wired, with the smallest hooks in Aster's files:
//! - guide.rs's controller loop hands every real pad's state to `tick` and plays back what it returns (the game's
//!   rumble, DualSense trigger resistance).
//! - launcher.rs asks `prepare` before a game starts; dualsense_xbox.rs's session calls (`confirm`, `keep`, `end`,
//!   `cancel`) are forwarded here, so a Core Control session lives exactly as long as Aster's own game session.
//! - The engine runs only while a Core Control game session is on, or while the tester or the remap page reads the
//!   pads (2.1.0, tour review: "shouldn't always be in testing mode"). The widget and Settings see only a slow list
//!   of what is connected (`roster`), with no buttons in it.
//! - Core's own menus read the pads directly; since 2.1.0 the frontend applies each pad's default profile to the
//!   menu controls there (src/eternal/control/uiRemap.ts). The Home button, the capture button and View + Menu
//!   always stay Core's (tour review, 20 Dec).
//! - Steam's Xbox configuration support is off only during a Core Control game session, then put back (steam.rs).
//!
//! Modes per game (Core's settings, `eternal.controlGames[gameId]`): "core" (the default), "steam" (Steam Input:
//! nothing hidden, no virtual pad) and "direct" ("Game sees your controller": the same, for games that need the
//! real pad, such as Dolphin with the Wii Remote or DualSense adaptive-trigger games).

pub mod engine;
pub mod screens; // Core 3.3.0: each controller on one screen, the TV or the monitor (Home twice moves it)
pub mod hidhide;
pub mod inject;
pub mod model;
pub mod shown; // Core 4.1.0: what a game sees, and the real controller for emulators where it brings more
pub mod hears; // Core 4.1.0: what the game gets, for the check of each console's emulator
mod hears_read;
pub mod passed; // after Core 4.1.0: the emulator in front, and the presses that really reached a game
pub mod held; // after Core 4.1.0: a controller on the monitor stays there, Steam's own pad for it too
pub mod double; // Core 4.1.0: presses that would count twice, looked for just before a game starts
pub mod steam;
pub mod store;
pub mod vpad;
// Core 3.0.0 (boards M3Gyro to M3Jarvis): gyro, trackpads, kinds of press, button sets, layouts, and the windows over a game.
pub mod advanced;
pub mod gyro;
pub mod hud;
pub mod layouts;
pub mod motion;
pub mod press;
pub mod sets;
pub mod trackpad;

use crate::audio_devices::GameProcess;
use model::Profile;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex, OnceLock, Weak};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

static APP: OnceLock<AppHandle> = OnceLock::new();
static ACTIVE: AtomicBool = AtomicBool::new(false);
/// A session ended with DualSense trigger effects still set: the next loop puts them back.
static CLEANUP: AtomicBool = AtomicBool::new(false);
/// Bumped whenever a profile or a choice changes, so players pick up the new profile at once.
static PROFILES: AtomicU64 = AtomicU64::new(0);
static RUNTIME: LazyLock<Mutex<Runtime>> = LazyLock::new(|| Mutex::new(Runtime::default()));
static LIVE: Mutex<Live> = Mutex::new(Live { pads: Vec::new(), lease: None, updated: None, roster: None });
/// Core 2.5.0 (his 2.4.0 tour log: one Home press arrived twice, 17 ms apart): the SDL ids of Core Control's own virtual pads,
/// for guide.rs, which leaves them out of Home and of Core's own buttons (they mirror the real pad while a game runs).
static OWN: Mutex<Vec<u32>> = Mutex::new(Vec::new());
/// Core 2.5.0: Core Control's own virtual pads, as SDL ids (empty when none are plugged in).
pub fn own_pads() -> Vec<u32> { OWN.lock().map(|own| own.clone()).unwrap_or_default() }

/// Core 3.0.0 (M3Jarvis): the game in front keeps a held Select for itself (its page said so), so Jarvis is Home + Select there.
static SELECT_TO_GAME: AtomicBool = AtomicBool::new(false);
/// guide.rs's question before it lets a held Select call Jarvis over a game.
pub fn select_for_game() -> bool { SELECT_TO_GAME.load(Ordering::Acquire) }

/// Most players Core Control gives virtual pads to.
const PLAYERS: usize = 4;
/// A new Xbox pad seen this soon after Core plugged in a virtual one is Core's own.
const CLAIM: Duration = Duration::from_secs(5);
/// How long the UI keeps reading after its last ask (tester, remap page, action mode).
const LEASE: Duration = Duration::from_secs(3);
/// How often the list of connected pads is refreshed outside the engine (the widget, Settings).
const ROSTER_EVERY: Duration = Duration::from_millis(500);
/// A session whose game process has been gone this long, with no launch still running, is over.
const GONE: Duration = Duration::from_secs(30);
/// A hide that failed is tried again this much later, at most this many times a session (2.5.0).
const HIDE_RETRY: Duration = Duration::from_secs(10);
const HIDE_TRIES: u8 = 3;
/// How far a stick or trigger must move (of 32767) to count as picking the pad up.
const IN_USE: u16 = 12_000;

/// One real pad as the controller loop reads it this time round.
#[derive(Clone, Debug)]
pub struct PadSample {
    pub id: u32,
    pub guid: Option<[u8; 16]>,
    pub vendor: u16,
    pub product: u16,
    pub name: String,
    pub buttons: u64,
    pub axes: [i16; 6],
    /// Core 3.0.0: the gyro and the trackpads (motion.rs), as SDL reads them.
    pub motion: motion::Motion,
}

/// What the loop should do to a real pad.
pub struct PadOutput {
    pub id: u32,
    /// The game's rumble after the profile's strength (low, high).
    pub rumble: Option<(u16, u16)>,
    /// DualSense trigger effect state (47 bytes, SDL_SendGamepadEffect).
    pub effect: Option<[u8; 47]>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LivePad {
    pub key: String,
    pub id: u32,
    /// 1 to 4; 0 for a fifth pad and later.
    pub player: u8,
    pub kind: &'static str,
    pub name: String,
    pub vendor: u16,
    pub product: u16,
    pub buttons: u64,
    pub axes: [i16; 6],
    /// Core 3.0.0: the gyro and the trackpads, for the page's live readouts (empty in the slow list).
    pub motion: motion::Motion,
}

/// `lease`: the tester or remap page asked for live pads (runs the engine's loop); `roster`: something on screen
/// shows the list of pads (a slow refresh, no live buttons).
struct Live { pads: Vec<LivePad>, lease: Option<Instant>, updated: Option<Instant>, roster: Option<Instant> }

struct Session {
    requested_at: Instant,
    renderer: Option<GameProcess>,
    kept: bool,
    launch: Option<Weak<()>>,
    name: String,
    /// When the game's process was first seen gone (the 20-second check in `init`).
    gone_since: Option<Instant>,
    /// Core 4.1.0 (M41Sees; 3.4.0 took only the Steam Controller there): which controllers this game's session takes through Core.
    scope: shown::Scope,
    /// Core 3.4.0: the game is an emulated one (whatever he chose for it).
    emulated: bool,
    /// Core 4.1.0: Steam started it, so Steam's own pad for a Steam Controller reaches it.
    steam_game: bool,
    /// Core 4.1.0: made before the emulator's settings were written; the launch itself takes it over (`prepare`).
    early: bool,
    /// Core 4.1.0 (review): the key of the controller pinned to player 1 in this game, while it plays through Core.
    pin: Option<String>,
    /// After Core 4.1.0 (passed.rs): the emulator's process, seen in front before its window was confirmed; the console's id.
    seen: Option<GameProcess>,
    console: Option<String>,
}
impl Session {
    /// This process shows the session's game.
    fn shows(&self, process: GameProcess) -> bool { self.renderer == Some(process) || self.renderer.is_none() && self.seen == Some(process) }
}

#[derive(Default)]
struct Player {
    key: String,
    sdl_id: Option<u32>,
    kind: &'static str,
    pad: Option<vpad::Pad>,
    state: engine::State,
    profile: Option<(u64, Option<String>, Profile)>,
    /// The DualSense effect last sent to this pad.
    effect: Option<[u8; 47]>,
    /// The game's rumble as last played on the real pad, renewed while it lasts.
    rumble: (u16, u16),
    rumble_at: Option<Instant>,
    /// Core 3.0.0: the game's own rumble (after the profile's strength), how it feels (M3Press), and a trackpad tick playing.
    game_rumble: (u16, u16),
    feel: press::Feel,
    tick_until: Option<Instant>,
    /// After Core 4.1.0: this player's presses in the game running now (passed.rs).
    count: passed::Count,
}

#[derive(Default)]
struct Runtime {
    /// Core 3.4.0 (code check 41): a game without Core Control started while a Core Control game is suspended: its pads
    /// are shown again for it, and hidden again once a Core Control game is back in front.
    paused: bool,
    sessions: HashMap<String, Session>,
    players: Vec<Player>,
    /// USB ids hidden by HidHide this session (2.5.0: only those HidHide really hid).
    hidden: HashSet<(u16, u16)>,
    /// Core 3.4.0 (N0043, N1170): the pads (SDL ids) a hide covered. HidHide hides each device, not a model, so a second pad of a
    /// hidden model (or the same one back over another connection) is hidden too when it joins.
    covered: HashSet<u32>,
    /// USB ids HidHide doesn't list this session: the game sees them as they are, and Core stops asking.
    unlisted: HashSet<(u16, u16)>,
    hiding: bool,
    hide_failed: Option<String>,
    /// Failed hides this session, and when the next may be tried (2.5.0: no more than three, ten seconds apart).
    hide_tries: u8,
    hide_retry_at: Option<Instant>,
    /// Core actions a remapped button holds now (2.5.0), so each fires once per press.
    core_held: std::collections::BTreeSet<String>,
    driver: Option<vpad::Driver>,
    retry_after: Option<Instant>,
    ours: HashSet<u32>,
    plugged_at: Option<Instant>,
    /// Core 3.4.0 (N0041, N1166): virtual pads plugged in that haven't shown up yet: no more new Xbox pads than this are taken
    /// for Core's own, so a real one switched on just after a game starts is still a controller.
    unclaimed: u32,
    /// Core 4.1.0 (review): the USB ids Windows gave Core's own pads so far, and whether the PC just woke: a real Xbox pad comes
    /// back in the same seconds as Core's own then, and would have been taken for one of them (`may_be_ours`).
    own_ids: HashSet<(u16, u16)>,
    woke: bool,
    seen: HashSet<u32>,
    injector: inject::Injector,
    owner: Option<GameProcess>,
    /// Buttons held when the game came to the front, muted until let go (per SDL id).
    gate: HashMap<u32, (u64, [bool; 3])>,
    order: Vec<String>,
    show_all: bool,
    settings_at: Option<Instant>,
    notice: Option<String>,
    /// Core 3.0.0: game ids whose held Select goes to the game (M3Jarvis), and what the windows over the game last showed.
    select_games: Vec<String>,
    hud: hud::PadHud,
    /// Core 3.1.0: the session's game reads the guitar itself (Guitar Hero II, Clone Hero, YARG), so the guitar isn't hidden.
    guitar_game: bool,
    /// Core 4.1.0: what the running sessions take through Core together (`Session::scope`), and the controller pinned to player 1
    /// in this game (its key), while it is connected and plays through Core.
    scope: shown::Scope,
    pin: Option<String>,
    /// Core 4.1.0: the controller in his hands plays this game through a stand-in, so one must be there as it starts.
    lead: bool,
}

fn hex(guid: &[u8; 16]) -> String { guid.iter().map(|byte| format!("{byte:02x}")).collect() }

/// A stable name for a pad across restarts: its SDL GUID (two of the same model get #2, #3).
fn keys(samples: &[PadSample]) -> Vec<String> {
    let mut count: HashMap<String, u32> = HashMap::new();
    let mut sorted: Vec<&PadSample> = samples.iter().collect();
    sorted.sort_by_key(|pad| pad.id);
    let mut by_id = HashMap::new();
    for pad in sorted {
        let base = pad.guid.as_ref().map(hex).unwrap_or_else(|| format!("{:04x}{:04x}", pad.vendor, pad.product));
        let n = count.entry(base.clone()).or_insert(0);
        *n += 1;
        by_id.insert(pad.id, if *n == 1 { base } else { format!("{base}#{n}") });
    }
    samples.iter().map(|pad| by_id.remove(&pad.id).unwrap_or_default()).collect()
}

/// Settings Core Control reads from Core's settings (written by the frontend).
fn eternal_setting(key: &str) -> Option<serde_json::Value> {
    let app = APP.get()?;
    let state = app.try_state::<crate::store::AppState>()?;
    let user = state.user.lock().unwrap_or_else(|error| error.into_inner());
    user.settings.aster.as_ref()?.get("eternal")?.get(key).cloned()
}

fn refresh_settings(runtime: &mut Runtime, now: Instant) {
    if runtime.settings_at.is_some_and(|at| now.duration_since(at) < Duration::from_secs(2)) { return; }
    runtime.settings_at = Some(now);
    runtime.order = eternal_setting("controlPlayers").and_then(|value| serde_json::from_value(value).ok()).unwrap_or_default();
    // Core 3.0.0 (M3Jarvis): games that keep a held Select for themselves (Jarvis is then Home + Select there).
    runtime.select_games = eternal_setting("selectForGame").and_then(|value| serde_json::from_value(value).ok()).unwrap_or_default();
    let show_all = eternal_setting("controlShowAll").and_then(|value| value.as_bool()).unwrap_or(false);
    // Core 3.0.0: which controller a shared id is, as he said (Core Control's "Which controller is this?").
    crate::eternal::pads::set_learned(eternal_setting("padIdentities").as_ref());
    if show_all && !runtime.show_all { release_hiding(runtime); }
    runtime.show_all = show_all;
}

/// Called once from the eternal plugin's setup (main process): clears anything a previous run left hidden, then
/// every 20 seconds ends sessions whose game is gone and keeps Steam's Xbox support in step: off while a Core
/// Control game runs, back as it was otherwise (each change only while Steam is closed).
pub fn init(app: &AppHandle) {
    let _ = APP.set(app.clone());
    crate::eternal::guitar::init(app); // Core 3.1.0: the guitar typing keys (dial on 9) is noticed and told
    std::thread::Builder::new().name("Core Control start".into()).spawn(|| {
        // Never stuck hidden: Core clears its hide list each time it starts.
        hidhide::restore();
        // 2.0.0 left Steam's Xbox support off for good: put it back now if Steam is closed (else at a later check).
        if steam::owes_restore() { steam::restore_xbox_support(); }
        held::start();
        loop {
            std::thread::sleep(Duration::from_secs(20));
            held::look(); // a game came or went, or the other controller was put down, while one is on the monitor
            end_gone_sessions(Instant::now());
            // Core 3.3.0 (review): HidHide was busy when a controller should have been shown again: once more.
            if !ACTIVE.load(Ordering::Acquire) && hidhide::owes_restore() { hidhide::restore(); screens::after_restore(); }
            if ACTIVE.load(Ordering::Acquire) { double::look_in_game(); } // Core 4.1.0: never a card mid game, one line in Activities
            if ACTIVE.load(Ordering::Acquire) {
                let show_all = eternal_setting("controlShowAll").and_then(|value| value.as_bool()).unwrap_or(false);
                if !show_all && hidhide::installed() && vpad::driver().is_some() { steam::ensure_xbox_support_off(); }
            } else if steam::owes_restore() {
                steam::restore_xbox_support();
            }
        }
    }).ok();
}

#[cfg(windows)]
fn process_alive(pid: u32) -> bool {
    use windows_sys::Win32::{Foundation::{CloseHandle, GetLastError, ERROR_ACCESS_DENIED, WAIT_TIMEOUT}, System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE}};
    unsafe {
        let process = OpenProcess(PROCESS_SYNCHRONIZE, 0, pid);
        // Core 3.4.0 (code check 17): only "access denied" means it may still run; any other failure (no such
        // process) means it has gone, so the pads come back for Steam and other programs.
        if process.is_null() { return GetLastError() == ERROR_ACCESS_DENIED; }
        let running = WaitForSingleObject(process, 0) == WAIT_TIMEOUT;
        CloseHandle(process);
        running
    }
}
#[cfg(not(windows))]
fn process_alive(_pid: u32) -> bool { true }

/// A session Aster never ended (the game's process went away some other way) stops hiding the pads: otherwise
/// Steam and every other program would be left with a silent virtual pad.
fn end_gone_sessions(now: Instant) {
    let mut runtime = RUNTIME.lock().unwrap_or_else(|error| error.into_inner());
    if runtime.sessions.is_empty() { return; }
    let mut ended = Vec::new();
    for (id, session) in runtime.sessions.iter_mut() {
        let launching = session.launch.as_ref().is_some_and(|launch| launch.strong_count() != 0);
        let gone = !launching && session.renderer.is_some_and(|renderer| !process_alive(renderer.pid));
        if !gone { session.gone_since = None; continue; }
        let since = *session.gone_since.get_or_insert(now);
        if now.duration_since(since) >= GONE { ended.push(id.clone()); }
    }
    for id in ended {
        crate::log::info(&format!("[core] control: {id}'s game has gone, so its session ends"));
        passed::ended(&mut runtime, &id);
        runtime.sessions.remove(&id);
    }
    rescope(&mut runtime); // Core 4.1.0 (review)
    if runtime.sessions.is_empty() && ACTIVE.load(Ordering::Acquire) { teardown(&mut runtime); }
}

/// True while the controller loop should hand its pads to `tick`: a Core Control game session, the trigger effects
/// to put back after one, or the tester and remap page reading live.
pub fn wanted() -> bool {
    ACTIVE.load(Ordering::Acquire) || CLEANUP.load(Ordering::Acquire)
        || LIVE.lock().ok().and_then(|live| live.lease).is_some_and(|at| at.elapsed() < LEASE)
}

/// True when the slow list of connected pads is due (the widget or Settings shows it, and `tick` isn't running).
pub fn roster_wanted() -> bool {
    LIVE.lock().ok().is_some_and(|live| live.roster.is_some_and(|at| at.elapsed() < LEASE)
        && live.updated.is_none_or(|at| at.elapsed() >= ROSTER_EVERY))
}

/// The controller loop's call while only the list is wanted: who is connected, as which player, with no buttons.
pub fn roster(now: Instant, samples: &[PadSample]) {
    let mut runtime = RUNTIME.lock().unwrap_or_else(|error| error.into_inner());
    refresh_settings(&mut runtime, now);
    let mut live = pad_list(&mut runtime, now, samples);
    for pad in &mut live { pad.buttons = 0; pad.axes = [0; 6]; pad.motion = motion::Motion::default(); }
    if let Ok(mut slot) = LIVE.lock() { slot.pads = live; slot.updated = Some(Instant::now()); }
}

/// Pure (Core 4.1.0, review): whether a new Xbox pad can be one Core just plugged in. After a sleep only one with the ids Core's
/// own pads had before it.
fn may_be_ours(ids: (u16, u16), woke: bool, own: &HashSet<(u16, u16)>) -> bool { !woke || own.is_empty() || own.contains(&ids) }

/// The pads as players: the saved order first (Settings › Controllers), then the order they connected; Core's own
/// virtual pads (new Xbox pads right after Core plugged one in) left out.
fn pad_list(runtime: &mut Runtime, now: Instant, samples: &[PadSample]) -> Vec<LivePad> {
    let present: HashSet<u32> = samples.iter().map(|pad| pad.id).collect();
    let recent = runtime.plugged_at.is_some_and(|at| now.duration_since(at) < CLAIM);
    if !recent { runtime.unclaimed = 0; runtime.woke = false; }
    for pad in samples {
        if !runtime.seen.contains(&pad.id) && recent && pad.vendor == 0x045e {
            if runtime.unclaimed > 0 && may_be_ours((pad.vendor, pad.product), runtime.woke, &runtime.own_ids) { runtime.own_ids.insert((pad.vendor, pad.product)); runtime.ours.insert(pad.id); runtime.unclaimed -= 1; }
            else { crate::log::info("[core] control: a new Xbox pad beside Core's own ones: taken as a real controller"); }
        }
    }
    runtime.seen = present.clone();
    runtime.ours.retain(|id| present.contains(id));
    if let Ok(mut own) = OWN.lock() { *own = runtime.ours.iter().copied().collect(); own.sort_unstable(); } // Core 2.5.0: guide.rs
    let owned: Vec<PadSample> = samples.iter().filter(|pad| !runtime.ours.contains(&pad.id)).cloned().collect();
    let names = keys(&owned);
    let mut order: Vec<(usize, &PadSample, String)> = owned.iter().zip(names).enumerate()
        .map(|(n, (pad, key))| (runtime.order.iter().position(|saved| *saved == key).unwrap_or(1000 + n), pad, key)).collect();
    order.sort_by_key(|(rank, pad, _)| (*rank, pad.id));
    order.iter().enumerate().map(|(n, (_, pad, key))| LivePad {
        key: key.clone(), id: pad.id, player: if n < PLAYERS { n as u8 + 1 } else { 0 },
        kind: model::kind_of(pad.vendor, pad.product, &pad.name), name: pad.name.clone(),
        vendor: pad.vendor, product: pad.product,
        // Core 3.0.0 (review B8): a Steam Controller's "…" is its own button (bit 26), not the capture button.
        buttons: crate::eternal::pads::report_buttons_wide(crate::eternal::pads::is_steam_controller(pad.vendor, pad.product), pad.buttons),
        axes: pad.axes, motion: pad.motion,
    }).collect()
}

/// The mode a game runs in, before drivers and fallbacks: the player's choice, else "core".
fn chosen_mode(game_id: &str) -> Option<String> {
    eternal_setting("controlGames")?.get(game_id)?.as_str().map(str::to_owned).filter(|mode| matches!(mode.as_str(), "core" | "steam" | "direct"))
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct GameRef {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub source_id: String,
    #[serde(default)]
    pub emulation_platform: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct GameMode {
    /// What the game will get: core, steam or direct.
    pub mode: String,
    /// The player's own pick, if any (else automatic).
    pub chosen: Option<String>,
    /// Why, in a few words, when the mode isn't the player's pick.
    pub reason: Option<String>,
}

/// What a game gets, and why (also used by the game page's Controller tile).
pub fn effective_mode(game: &GameRef) -> GameMode {
    let chosen = chosen_mode(&game.id);
    let steam_game = game.source == "steam";
    let (mut mode, mut reason) = match chosen.as_deref() {
        Some(mode) => (mode.to_owned(), None),
        None => {
            let appid = steam_game.then(|| game.source_id.parse::<u32>().ok()).flatten();
            // Core 3.1.0 (Mark III plan, his guitar): Guitar Hero II, Clone Hero and YARG read the guitar themselves, so with a
            // guitar connected Core Control wraps nothing (no virtual pad in its place, nothing hidden).
            let guitar = crate::eternal::guitar::guitar_game(&game.name, game.emulation_platform.as_deref())
                .filter(|_| crate::eternal::guitar::any_connected());
            if let Some(guitar) = guitar { ("direct".into(), Some(guitar.reason().into())) }
            else if appid.and_then(steam::known) == Some(true) { ("steam".into(), Some("It uses Steam Input's own actions".into())) }
            // Core 2.4.0: the leftover "until 2.1.0" rule that sent every Steam game to Steam Input while a Valve receiver was
            // plugged in is gone. Core Control is the default for Steam games too (his 20 Dec rule); Steam Input is a fallback
            // only for games that use Steam Input's own actions (above) or that he sets to it.
            // Core 4.1.0 (review of 4.0.1, item 3): only while a remote is on. With none, a controller plays, and the Steam
            // Controller needs Core's stand-in there as in every other emulated game.
            else if game.emulation_platform.as_deref().is_some_and(|platform| platform.to_ascii_lowercase().contains("wii") && !platform.to_ascii_lowercase().contains("wiiu"))
                && eternal_setting("wiimote").and_then(|value| value.as_bool()).unwrap_or(true)
                && eternal_setting("wiiRealRemote").and_then(|value| value.as_bool()).unwrap_or(true) && !crate::eternal::wiimote::remotes_now().is_empty() {
                ("direct".into(), Some("Dolphin takes the Wii Remote itself".into()))
            } else { ("core".into(), None) }
        }
    };
    if mode == "core" {
        if eternal_setting("controlShowAll").and_then(|value| value.as_bool()).unwrap_or(false) {
            mode = "direct".into(); reason = Some("Your controllers are shown to every program".into());
        } else if !hidhide::installed() || vpad::driver().is_none() {
            mode = "direct".into(); reason = Some(NO_DRIVERS.into());
        } else if game.emulation_platform.is_none() && APP.get().is_some_and(|app| crate::eternal::anticheat::check_id(app, &game.id).no()) {
            // Core 4.1.0 (M41Sees): nothing of Core's hides, hooks or stands in where there is anti-cheat.
            mode = "direct".into(); reason = Some(shown::ANTI_CHEAT.into());
        }
    }
    GameMode { mode, chosen, reason }
}

/// Why a game meant for Core Control gets its controllers as they are: its drivers aren't there.
const NO_DRIVERS: &str = "Core Control's drivers aren't installed yet";

/// Pure: whether Aster may plug in its own Xbox pad by itself for a game Core Control didn't take. Only where the drivers
/// are missing: every other reason is a choice that the game sees the real controller (his Direct or Steam Input, "Show my
/// controllers to every program", the guitar, the Wii Remote, Steam Input's own actions).
fn stands_in_alone(mode: &GameMode) -> bool { mode.mode == "direct" && mode.reason.as_deref() == Some(NO_DRIVERS) }

/// launcher.rs's question before Aster's automatic Xbox pad. What he turned on in the game's Properties isn't asked here.
pub fn automatic_pad_allowed(game: &crate::model::Game) -> bool { stands_in_alone(&effective_mode(&reference(game))) }

/// Whether Core Control has this game's controllers now: no second virtual pad is plugged in beside its own.
pub fn has_session(game_id: &str) -> bool {
    RUNTIME.lock().unwrap_or_else(|error| error.into_inner()).sessions.contains_key(game_id)
}

/// After Core 4.1.0: the game as its launch needs it. The library Core remembers holds an emulated game without its console
/// (Aster's own achievement_events.rs says so), so at his PC everything 4.1.0 does before an emulator's settings are written
/// (emu_players.rs `before`) took each of his games for a PC game and did nothing: his 4.1.0 log has no "players" line.
#[cfg(windows)]
pub fn with_console(game: &crate::model::Game) -> crate::model::Game {
    let mut game = game.clone();
    if game.emulation_platform.is_some() || game.source != "custom" || !game.source_id.starts_with("emu-") { return game; }
    let Some(state) = APP.get().and_then(|app| app.try_state::<crate::store::AppState>()) else { return game };
    let user = state.user.lock().unwrap_or_else(|error| error.into_inner());
    if let Some(entry) = user.custom.iter().find(|entry| entry.id == game.source_id) {
        game.emulation_platform = crate::emulators::game_emulation_platform(entry, &user.settings).map(str::to_owned);
    }
    drop(user);
    game
}
/// The emulator an emulated game plays with (Aster's preset name).
#[cfg(windows)]
fn emulator_preset(source_id: &str) -> Option<String> {
    let game = crate::model::Game::new("custom", source_id, "", crate::model::Launch::Uri { uri: String::new() });
    crate::emulators::steam_controller_in(APP.get()?, &game).map(|(preset, _)| preset)
}

fn reference(game: &crate::model::Game) -> GameRef {
    GameRef { id: game.id.clone(), name: game.name.clone(), source: game.source.clone(),
        source_id: game.source_id.clone(), emulation_platform: game.emulation_platform.clone() }
}

/// The controllers connected now, asked afresh: the controller loop reads them only while asked, so this waits a moment.
fn listed_now() -> Vec<LivePad> {
    let asked = Instant::now();
    if let Ok(mut live) = LIVE.lock() { live.lease = Some(asked); }
    while asked.elapsed() < Duration::from_millis(400) {
        if LIVE.lock().ok().and_then(|live| live.updated).is_some_and(|at| at >= asked) { break; }
        std::thread::sleep(Duration::from_millis(20));
    }
    LIVE.lock().map(|live| live.pads.clone()).unwrap_or_default()
}

/// The controller he plays this game with: the one pinned to it, else the one he used last, else player 1.
fn in_his_hands<'a>(pads: &'a [LivePad], game: &str) -> Option<&'a LivePad> {
    #[cfg(windows)]
    let last = crate::guide::active_pad_guid();
    #[cfg(not(windows))]
    let last = None;
    hands_of(pads, pinned(game).as_ref(), last)
}
fn hands_of<'a>(pads: &'a [LivePad], pin: Option<&Pin>, last: Option<[u8; 16]>) -> Option<&'a LivePad> {
    let named = |key: &str| pads.iter().find(|pad| pad.key == key);
    pin.and_then(|pin| pin.pad(pads)).or_else(|| last.and_then(|guid| named(&hex(&guid)))).or_else(|| pads.iter().find(|pad| pad.player == 1)).or(pads.first())
}

/// Core 4.1.0 (M41Double, "A controller pinned to a game"): Core's settings keep it (`eternal.controlPins[gameId]`).
#[derive(Deserialize, Clone, Debug)]
struct Pin { key: String, #[serde(default)] name: String, #[serde(default)] kind: String }
impl Pin {
    /// The pinned controller among these: by its key, else the only one of its kind (over a cable and over Bluetooth one
    /// controller has two keys).
    fn pad<'a>(&self, pads: &'a [LivePad]) -> Option<&'a LivePad> {
        pads.iter().find(|pad| pad.key == self.key).or_else(|| {
            let mut same = pads.iter().filter(|pad| !self.kind.is_empty() && self.kind != "generic" && pad.kind == self.kind);
            same.next().filter(|_| same.next().is_none())
        })
    }
}
fn pinned(game: &str) -> Option<Pin> {
    eternal_setting("controlPins")?.get(game).cloned().and_then(|pin| serde_json::from_value(pin).ok()).filter(|pin: &Pin| !pin.key.is_empty())
}

/// Core 4.1.0: the same as `prepare`, before an emulator's settings are written (eternal/emu_players.rs). The launch takes the
/// session over when it reaches `prepare`; until then it ends with `launch`.
pub fn prepare_early(game: &crate::model::Game, at: Instant, launch: Weak<()>) -> bool {
    let taken = prepare(game, at, Some(launch));
    if taken { if let Some(session) = RUNTIME.lock().unwrap_or_else(|error| error.into_inner()).sessions.get_mut(&game.id) { session.early = true; } }
    taken
}
/// Core 4.1.0: whether the launch being set up needs a stand-in for the controller in his hands, and whether one is plugged in.
pub fn stand_in() -> (bool, bool) {
    let runtime = RUNTIME.lock().unwrap_or_else(|error| error.into_inner());
    (runtime.lead, runtime.players.iter().any(|player| player.pad.is_some()))
}
/// Core 4.1.0 (review): the launch being set up gets this real controller after all (emu_players.rs `gets_his_own`). False, and
/// nothing changed: he asked for Core's (Core Control, "Xbox controller only" or a layout of his own), or another game waits.
pub fn give_real(ids: (u16, u16)) -> bool {
    let kind = LIVE.lock().ok().and_then(|live| live.pads.iter().find(|pad| (pad.vendor, pad.product) == ids).map(|pad| pad.kind));
    let mut runtime = RUNTIME.lock().unwrap_or_else(|error| error.into_inner());
    if runtime.sessions.len() != 1 { return false; }
    let Some((id, session)) = runtime.sessions.iter_mut().next() else { return false };
    if !session.early || !matches!(session.scope, shown::Scope::Emulated { real: None, .. }) || kind.is_none_or(|kind| store::own_layout(id, kind)) { return false; }
    session.scope = shown::Scope::Emulated { real: Some(ids), xbox: matches!(session.scope, shown::Scope::Emulated { xbox: true, .. }) };
    session.pin = None;
    runtime.players.clear();
    (runtime.unclaimed, runtime.lead) = (0, false);
    rescope(&mut runtime);
    true
}
/// Core 4.1.0: a real controller the emulator doesn't get (hidden, or Core's stand-in plays for it).
pub fn kept_from_emulator(pad: &crate::guide::ConnectedPad) -> bool {
    let ids = crate::eternal::emu_players::ids_of(pad);
    let runtime = RUNTIME.lock().unwrap_or_else(|error| error.into_inner());
    runtime.hidden.contains(&ids) || crate::eternal::pads::is_steam_controller(ids.0, ids.1)
}
/// Core 4.1.0: the SDL id of the controller the launch being set up is played with, when the emulator gets the real one.
pub fn hands_guid() -> Option<[u8; 16]> {
    let (game, pads) = (RUNTIME.lock().ok()?.sessions.iter().max_by_key(|(_, session)| session.requested_at).map(|(id, _)| id.clone())?,
        LIVE.lock().ok()?.pads.clone());
    let key = in_his_hands(&pads, &game)?.key.clone();
    let text = key.split('#').next()?;
    let mut guid = [0u8; 16];
    if text.len() != 32 { return None; }
    for (at, byte) in guid.iter_mut().enumerate() { *byte = u8::from_str_radix(text.get(at * 2..at * 2 + 2)?, 16).ok()?; }
    Some(guid)
}
/// Core 4.1.0: an emulated game on a console with motion is played with a Steam Controller through Core: its motion is read for
/// the emulator (steam_motion.rs). Decided at the start, so a game never loses it half way.
static STEAM_MOTION: AtomicBool = AtomicBool::new(false);
pub fn steam_motion_wanted() -> bool { ACTIVE.load(Ordering::Acquire) && STEAM_MOTION.load(Ordering::Acquire) }
#[cfg(windows)]
fn publish_motion(pad: &LivePad, now: Instant) {
    static LAST: Mutex<Option<Instant>> = Mutex::new(None);
    let (Some(gyro), Some(accel)) = (pad.motion.gyro, pad.motion.accel) else { return };
    let before = LAST.lock().ok().and_then(|mut last| last.replace(now));
    let step = before.map_or(4000, |at| now.saturating_duration_since(at).as_micros() as u64);
    crate::steam_motion::publish(&crate::steam_motion::Sample::from_sdl(gyro, accel, step));
}

/// One calm notice for the page (src/eternal/control/notices.ts words it).
fn notice(kind: &str, name: &str) {
    if let Some(app) = APP.get() { let _ = app.emit_to("main", "core-control-notice", serde_json::json!({ "kind": kind, "name": name })); }
}
/// Core 4.1.0: Windows never listed the stand-in in time.
pub fn tell_missing(game: &str) { notice("missing", game); }

/// Before a game starts (launcher.rs): true when Core Control takes the game's controllers, so Aster's own
/// DualSense-as-Xbox pad stays out of the way. Hides the pads and plugs in the virtual ones now, because many
/// games look for controllers only as they start.
pub fn prepare(game: &crate::model::Game, requested_at: Instant, launch: Option<Weak<()>>) -> bool {
    {
        // Core 4.1.0: made a moment ago, before the emulator's settings: the launch has it from here.
        let mut runtime = RUNTIME.lock().unwrap_or_else(|error| error.into_inner());
        if let Some(session) = runtime.sessions.get_mut(&game.id).filter(|session| session.early && session.requested_at <= requested_at) {
            (session.requested_at, session.launch, session.early) = (requested_at, launch, false);
            return true;
        }
    }
    let mode = effective_mode(&reference(game));
    crate::log::info(&format!("[core] control: {} runs with {}{}", game.id, mode.mode,
        mode.reason.as_ref().map(|why| format!(" ({why})")).unwrap_or_default()));
    if mode.mode != "core" {
        // Core 3.4.0 (code check 41): a Core Control game is suspended (its session lives on): this game needs the real pads.
        let mut runtime = RUNTIME.lock().unwrap_or_else(|error| error.into_inner());
        if !runtime.sessions.is_empty() && !runtime.paused {
            runtime.paused = true;
            release_hiding(&mut runtime);
            crate::log::info(&format!("[core] control: {} runs without Core Control while a Core Control game waits; controllers shown for it", game.id));
        }
        return false;
    }
    // Core 4.1.0 (M41Sees): an emulated game on automatic gets the real controller where that brings more, and Core's Xbox pad
    // for the rest. With no controller for Core to stand in for, nothing changes.
    let emulated = game.emulation_platform.is_some();
    let sources = listed_now();
    let hands = in_his_hands(&sources, &game.id).cloned();
    let platform = game.emulation_platform.as_deref().unwrap_or_default().to_ascii_lowercase();
    let scope = shown::scope(!emulated || mode.chosen.as_deref() == Some("core") || shown::xbox_only(&game.id), &platform,
        hands.as_ref().map(shown::Hand::of), hands.as_ref().is_some_and(|pad| store::own_layout(&game.id, pad.kind)),
        emulated && shown::locks(super::two_screens::present(), emulator_preset(&game.source_id).as_deref()));
    // Core 4.1.0 (review): a game that waits suspended keeps its controllers hidden, so this one is set up for what really reaches
    // it, and stays so when the other one ends.
    let scope = shown::beside(scope, RUNTIME.lock().unwrap_or_else(|error| error.into_inner()).sessions.iter().filter(|(id, _)| **id != game.id).map(|(_, session)| &session.scope));
    let pin = hands.as_ref().filter(|pad| scope.takes(pad) && pinned(&game.id).and_then(|pin| pin.pad(&sources).map(|found| found.id)) == Some(pad.id)).map(|pad| pad.key.clone());
    if let shown::Scope::Emulated { real, xbox } = &scope {
        if !sources.iter().any(|pad| plays(pad) && scope.takes(pad)) {
            crate::log::info(&format!("[core] control: {} is emulated and its controllers reach it as they are", game.id));
            return false;
        }
        crate::log::info(&format!("[core] control: {} is emulated ({platform}): {}", game.id, match (real, &hands) {
            (Some(_), Some(pad)) => format!("it gets the real {}, the others go through Core Control", pad.kind),
            _ if *xbox => "its controllers go through Core Control, Xbox pads too: the monitor is there".into(),
            _ => "its controllers go through Core Control, but for Xbox pads".into(),
        }));
    }
    {
        let mut runtime = RUNTIME.lock().unwrap_or_else(|error| error.into_inner());
        if runtime.sessions.get(&game.id).is_some_and(|old| old.requested_at >= requested_at) { return true; }
        let fresh = runtime.sessions.is_empty();
        runtime.sessions.insert(game.id.clone(), Session { requested_at, renderer: None, kept: false, launch, name: game.name.clone(), gone_since: None,
            scope, emulated, steam_game: through_steam(game), early: false, pin,
            seen: None, console: game.emulation_platform.as_deref().map(str::to_ascii_lowercase) });
        rescope(&mut runtime);
        runtime.owner = None; // Core 4.1.0 (review): the game that starts decides, not the one it covers (`played`)
        SLEEPING.store(false, Ordering::Release); // nothing starts asleep: a sleep that was never undone ends here
        if let Some(pad) = hands.as_ref().filter(|_| runtime.pin.is_some()) { crate::log::info(&format!("[core] control: {} is pinned to player 1 here", pad.kind)); }
        ACTIVE.store(true, Ordering::Release);
        runtime.paused = false;
        runtime.notice = None;
        runtime.hide_failed = None;
        // Core 3.1.0: in a guitar game the guitar is never hidden, even with Core Control chosen for it.
        runtime.guitar_game = crate::eternal::guitar::guitar_game(&game.name, game.emulation_platform.as_deref()).is_some();
        if fresh {
            // A new session: players are given out again from the first press (2.5.0), and HidHide is asked afresh.
            runtime.players.clear();
            runtime.unlisted.clear();
            runtime.covered.clear();
            runtime.hide_tries = 0;
            runtime.hide_retry_at = None;
            runtime.retry_after = None; // 3.4.0 (N0039)
            runtime.core_held.clear();
        }
        // 2.5.0 (2.4.0 tour log): the controller loop's late hide waits for this one, so two HidHide clients never meet.
        runtime.hiding = true;
    }
    STEAM_MOTION.store(emulated && matches!(platform.as_str(), "switch" | "wiiu" | "3ds" | "wii") && hands.as_ref().is_some_and(|pad| steam_kind(pad.kind)), Ordering::Release);
    double::starting(); // Core 4.1.0: what reads his controller beside Core now isn't told again in the game
    steam::new_session();
    // Steam's Xbox support goes off for this session only (when Steam is closed; else the 20-second check tries again).
    steam::ensure_xbox_support_off();
    let (hidden, guitar_game, scope) = RUNTIME.lock().map(|runtime| (runtime.hidden.clone(), runtime.guitar_game, runtime.scope.clone())).unwrap_or_default();
    // Hide what is connected now (outside the lock: HidHide's client takes a moment), then plug in a virtual pad
    // for each player before the game starts.
    let ids: Vec<(u16, u16)> = sources.iter().filter(|pad| hides(pad, guitar_game) && scope.takes(pad)).map(|pad| (pad.vendor, pad.product))
        .filter(|ids| !hidden.contains(ids)).collect::<HashSet<_>>().into_iter().collect();
    let result = if ids.is_empty() { Ok(hidhide::Hidden::default()) } else { hidhide::hide(&ids) };
    let mut runtime = RUNTIME.lock().unwrap_or_else(|error| error.into_inner());
    runtime.hiding = false;
    let now = Instant::now();
    took_hide(&mut runtime, &ids, result, now);
    let present: Vec<(u32, (u16, u16))> = sources.iter().map(|pad| (pad.id, (pad.vendor, pad.product))).collect();
    cover(&mut runtime, &present);
    // Core 3.4.0 (code check 40): the launch was cancelled (or every session ended) while HidHide worked: show the
    // pads again rather than leave them hidden from Steam and every other program.
    if runtime.sessions.is_empty() {
        crate::log::info("[core] control: the session ended while the pads were being hidden; shown again");
        release_hiding(&mut runtime);
        return false;
    }
    // 2.5.0 (2.4.0 tour: "virtual Xbox pad for P1" and "for P2" with one player): one virtual pad now, for whichever pad is
    // picked up first, so a game that looks for pads only as it starts finds one. Another pad becomes P2 at its first press.
    // Core 4.1.0: in an emulated game only when the controller in his hands is one Core stands in for: with the real one playing,
    // an idle stand-in could take player 1 from it, so the others get theirs when they are picked up.
    let any = sources.iter().any(|pad| plays(pad) && stands_in(&runtime, pad))
        && (runtime.scope == shown::Scope::All || hands.as_ref().is_none_or(|pad| stands_in(&runtime, pad)));
    runtime.lead = any;
    if any {
        ensure_driver(&mut runtime, now);
        if runtime.players.is_empty() { runtime.players.push(Player::default()); }
        plug(&mut runtime, 0, now);
    }
    true
}

/// What a hide (at the game's start or later) leaves behind: the ids really hidden, the ones HidHide doesn't list, and a
/// failure the page's chip and Activities can say (2.5.0: the chip never says "hidden" after a refusal).
fn took_hide(runtime: &mut Runtime, asked: &[(u16, u16)], result: Result<hidhide::Hidden, String>, now: Instant) {
    match result {
        Ok(hidden) => {
            let missing: Vec<(u16, u16)> = asked.iter().copied().filter(|ids| !hidden.ids.contains(ids) && !runtime.hidden.contains(ids)).collect();
            if !missing.is_empty() {
                let named: Vec<String> = missing.iter().map(|(vendor, product)| format!("{vendor:04x}:{product:04x}")).collect();
                crate::log::info(&format!("[core] control: HidHide doesn't list {}, so the game sees it as it is", named.join(", ")));
                runtime.unlisted.extend(missing);
            }
            if !hidden.ids.is_empty() { runtime.hidden.extend(hidden.ids); hidhide::start_watchdog(); }
            if runtime.hide_failed.take().is_some() { runtime.notice = None; }
        }
        Err(error) if error.contains("doesn't list") => {
            crate::log::info(&format!("[core] control: {error}, so the game sees it as it is"));
            runtime.unlisted.extend(asked.iter().copied());
        }
        Err(error) => {
            runtime.hide_tries = runtime.hide_tries.saturating_add(1);
            runtime.hide_retry_at = Some(now + HIDE_RETRY);
            let left = if runtime.hide_tries < HIDE_TRIES { format!("; trying again in {} s", HIDE_RETRY.as_secs()) } else { "; Core stops trying for this game".into() };
            crate::log::warn(&format!("[core] control: a controller couldn't be hidden (try {} of {HIDE_TRIES}): {error}{left}", runtime.hide_tries));
            runtime.notice = Some("Couldn't hide your controller, so this game sees it as it is".into());
            runtime.hide_failed = Some(error);
        }
    }
}

/// Gives each pad picked up this time round a player's slot: the first empty one (P1's, plugged as the game started), else a
/// new one up to four. Returns the slots given, for the log.
/// Core 4.1.0: `pin` is the controller that is always player 1 in this game: P1's slot waits for it, and it never takes another.
fn take_players<'a>(players: &mut Vec<Player>, eligible: &[&'a LivePad], pin: Option<&str>) -> Vec<(usize, &'a LivePad)> {
    let mut given = Vec::new();
    for pad in eligible.iter().copied() {
        // Core 3.4.0 (N0038, N1168, N1165): a pad a player has (by SDL id) stays that player's, whatever its key reads now (two
        // of one model: the second's key becomes the first's when the first goes). A pad whose key a player without its pad
        // holds comes back to it (tick).
        if players.iter().any(|player| player.sdl_id == Some(pad.id)) { continue; }
        if players.iter().any(|player| !player.key.is_empty() && !has_pad(player, eligible) && player.key == pad.key) { continue; }
        if !in_use(pad) { continue; }
        // Picked up: the slot of a player of the same kind whose pad is gone (the same controller back over USB instead of
        // Bluetooth, or the other one of a pair), else a free slot, else a new one.
        let may = |slot: usize| pin.is_none_or(|pin| (slot == 0) == (pad.key == pin));
        if pin.is_some() && players.is_empty() { players.push(Player::default()); }
        let gone_same = players.iter().enumerate().position(|(slot, player)| may(slot) && !player.key.is_empty() && !has_pad(player, eligible) && player.kind == pad.kind);
        let slot = match gone_same.or_else(|| players.iter().enumerate().position(|(slot, player)| may(slot) && player.key.is_empty())) {
            Some(slot) => slot,
            None if players.len() < PLAYERS => { players.push(Player::default()); players.len() - 1 }
            None => continue,
        };
        let player = &mut players[slot];
        player.key = pad.key.clone();
        player.sdl_id = Some(pad.id);
        player.kind = pad.kind;
        player.state = engine::State::default();
        player.profile = None;
        given.push((slot, pad));
    }
    given
}

/// The player's pad is connected now (SDL never gives a returning pad its old id).
fn has_pad(player: &Player, eligible: &[&LivePad]) -> bool { player.sdl_id.is_some_and(|id| eligible.iter().any(|pad| pad.id == id)) }

/// Pure: the pad a player reads this loop: the one it has by SDL id, else the one with its key that no other player has.
fn source_of<'a>(players: &[Player], index: usize, eligible: &[&'a LivePad]) -> Option<&'a LivePad> {
    let me = &players[index];
    me.sdl_id.and_then(|id| eligible.iter().copied().find(|pad| pad.id == id)).or_else(|| {
        if me.key.is_empty() { return None; }
        eligible.iter().copied().find(|pad| pad.key == me.key
            && !players.iter().enumerate().any(|(other, player)| other != index && player.sdl_id == Some(pad.id)))
    })
}

/// A pad counts as picked up at a press, or a stick or trigger well past its rest (never a resting stick's noise).
/// Core 3.0.0: a guitar's whammy (resting full left) and tilt don't count, so a guitar on its stand never takes player 1.
fn in_use(pad: &LivePad) -> bool {
    let mut axes = pad.axes;
    if crate::eternal::pads::is_guitar(pad.vendor, pad.product, &pad.name) { crate::eternal::pads::rest_guitar_axes(&mut axes); }
    pad.buttons != 0 || axes.iter().any(|axis| axis.unsigned_abs() > IN_USE)
}

/// Pads Core Control maps: not the Wii Remote (Core's own reader and Dolphin own it). Core 2.4.0: the Steam Controller is
/// mapped like any other pad now that SDL reads it; Steam's stand-in pad never reaches this list (guide.rs leaves it closed
/// and virtual pads are left out of the samples).
fn usable(kind: &str, _vendor: u16) -> bool { kind != "wiimote" }

/// Core 3.1.0 (his guitar): pads Core Control hides from the game. The guitar too, so another game never sees it, except in a
/// game that reads the guitar itself (Guitar Hero II, Clone Hero, YARG).
fn hides(pad: &LivePad, guitar_game: bool) -> bool { usable(pad.kind, pad.vendor) && !(guitar_game && pad.kind == "guitar") }

/// Core 3.1.0: pads that can become a player. Never the guitar: in other games it never becomes a player, and the guitar games
/// read it themselves.
fn plays(pad: &LivePad) -> bool { usable(pad.kind, pad.vendor) && pad.kind != "guitar" }

/// Core 3.4.0: Steam Controllers (the 2015 one and the 2026 one) by their kind.
fn steam_kind(kind: &str) -> bool { matches!(kind, "steam" | "steam2026") }

/// Core 4.1.0: what the running sessions take together: a PC game's (or his own Core Control choice's) everything, else the
/// newest emulated game's own rule.
/// Core 4.1.0 (review): called each time a session comes or goes. A controller that was hidden for a game now over, and that the one
/// still there gets as it is, is shown again; and player 1 waits for the controller pinned to the game that goes on.
fn rescope(runtime: &mut Runtime) {
    let all = runtime.sessions.values().any(|session| session.scope == shown::Scope::All);
    let newest = runtime.sessions.values().max_by_key(|session| session.requested_at);
    let pin = newest.and_then(|session| session.pin.clone());
    runtime.scope = if all { shown::Scope::All } else { newest.map(|session| session.scope.clone()).unwrap_or_default() };
    if runtime.sessions.is_empty() { return; } // teardown shows everything
    if pin != runtime.pin {
        // The pads stay plugged in; who plays as whom is given out again from the next press.
        for player in &mut runtime.players { (player.key, player.sdl_id, player.profile, player.effect, player.state) = (String::new(), None, None, None, engine::State::default()); }
        runtime.pin = pin;
    }
    let live = LIVE.lock().map(|live| live.pads.clone()).unwrap_or_default();
    let show = no_longer_taken(&runtime.scope, &runtime.hidden, &live);
    if show.is_empty() { return; }
    runtime.hidden.retain(|ids| !show.contains(ids));
    for pad in live.iter().filter(|pad| show.contains(&(pad.vendor, pad.product))) { runtime.covered.remove(&pad.id); }
    std::thread::Builder::new().name("Core Control show".into()).spawn(move || { hidhide::show_ids(&show); screens::after_restore(); }).ok();
}
/// Pure: the hidden ids whose controller the scope leaves to the game as it is.
fn no_longer_taken(scope: &shown::Scope, hidden: &HashSet<(u16, u16)>, live: &[LivePad]) -> Vec<(u16, u16)> {
    let shown::Scope::Emulated { real, .. } = scope else { return Vec::new() };
    hidden.iter().copied().filter(|ids| *real == Some(*ids) || live.iter().any(|pad| (pad.vendor, pad.product) == *ids && !scope.takes(pad))).collect()
}
/// Core 4.1.0 (review): the game being played: the one in front, else the newest.
fn played(runtime: &Runtime) -> Option<&Session> {
    runtime.owner.and_then(|owner| runtime.sessions.values().find(|session| session.shows(owner)))
        .or_else(|| runtime.sessions.values().max_by_key(|session| session.requested_at))
}
/// Core 4.1.0 (review): Steam starts it, one he added to Steam himself too (launcher.rs has the same rule for Aster's pad).
fn through_steam(game: &crate::model::Game) -> bool {
    game.source.eq_ignore_ascii_case("steam") || matches!(&game.launch, crate::model::Launch::Uri { uri } if uri.to_ascii_lowercase().starts_with("steam://"))
}
/// Pure (Core 4.1.0): a Steam Controller plays this game through Steam's own layout, not through Core.
fn steams_layout(session: &Session) -> bool { session.steam_game && !session.emulated }

/// Core 3.4.0 (his 26 Dec log): whether a pad gets a virtual Xbox pad. A pad HidHide hid, as before; and a Steam Controller
/// HidHide didn't hide (it never lists 28de:1304): in an emulated game, because most emulators' SDL can't read it (and the ones
/// that can are told to leave it alone, emu_players.rs). Core 4.1.0: in a PC game too, which can't read it either, but never in
/// one Steam started: there Steam's own pad for it plays, and Core's beside it would be every press twice.
fn stands_in(runtime: &Runtime, pad: &LivePad) -> bool {
    let ids = (pad.vendor, pad.product);
    runtime.scope.takes(pad)
        && (runtime.hidden.contains(&ids) || steam_kind(pad.kind) && played(runtime).is_some_and(|session| !steams_layout(session)))
}

fn ensure_driver(runtime: &mut Runtime, now: Instant) {
    if runtime.driver.is_none() && runtime.retry_after.is_none_or(|at| now >= at) {
        runtime.driver = vpad::driver();
        if runtime.driver.is_none() { runtime.retry_after = Some(now + Duration::from_secs(10)); }
    }
}

fn plug(runtime: &mut Runtime, index: usize, now: Instant) {
    let Some(driver) = runtime.driver else { return };
    if runtime.players[index].pad.is_some() { return; }
    // Core 3.4.0 (N0039): after a refused open, the next try waits its turn (it ran on every controller loop).
    if runtime.retry_after.is_some_and(|at| now < at) { return; }
    match vpad::Pad::open(driver) {
        Ok(pad) => {
            runtime.retry_after = None;
            runtime.players[index].pad = Some(pad);
            runtime.plugged_at = Some(now);
            runtime.unclaimed += 1;
            crate::log::info(&format!("[core] control: virtual Xbox pad for P{} ({driver:?})", index + 1));
        }
        Err(error) => {
            crate::log::warn(&format!("[core] control: no virtual pad for P{}: {error}", index + 1));
            runtime.retry_after = Some(now + Duration::from_secs(3));
        }
    }
}

pub fn confirm(id: &str, requested_at: Instant, renderer: GameProcess) {
    let mut runtime = RUNTIME.lock().unwrap_or_else(|error| error.into_inner());
    if let Some(session) = runtime.sessions.get_mut(id).filter(|session| session.requested_at == requested_at) { session.renderer = Some(renderer); }
}

pub fn keep(id: &str, requested_at: Instant) {
    let mut runtime = RUNTIME.lock().unwrap_or_else(|error| error.into_inner());
    if let Some(session) = runtime.sessions.get_mut(id).filter(|session| session.requested_at == requested_at) { session.kept = true; }
}

/// The game's session ended (or, with `waiting_only`, a launch that never showed a window was given up).
pub fn finish(id: &str, requested_at: Instant, waiting_only: bool) {
    let mut runtime = RUNTIME.lock().unwrap_or_else(|error| error.into_inner());
    let Some(session) = runtime.sessions.get(id) else { return };
    if session.requested_at != requested_at || waiting_only && (session.renderer.is_some() || session.kept) { return; }
    passed::ended(&mut runtime, id);
    runtime.sessions.remove(id);
    rescope(&mut runtime);
    if runtime.sessions.is_empty() { teardown(&mut runtime); }
}

/// Puts back everything a session changed (except the pads' trigger effects, which the next tick resets).
fn teardown(runtime: &mut Runtime) {
    if runtime.players.iter().any(|player| player.effect.is_some()) { CLEANUP.store(true, Ordering::Release); }
    runtime.injector.release();
    for player in &mut runtime.players { player.pad = None; }
    runtime.owner = None;
    runtime.paused = false;
    runtime.pin = None;
    runtime.gate.clear();
    // Core 3.0.0: nothing of Core Control's stays over the desktop once the game has gone.
    if let Some(app) = APP.get() { runtime.hud.show(app, hud::Frame::default(), Instant::now()); }
    release_hiding(runtime);
    ACTIVE.store(false, Ordering::Release);
    // Steam's Xbox support back as it was (off the caller's thread: it reads and writes Steam's settings file).
    std::thread::Builder::new().name("Core Control Steam".into()).spawn(|| { steam::restore_xbox_support(); }).ok();
    crate::log::info("[core] control: session over, controllers shown again");
}

// ——— Core 4.1.0: sleep and hibernation ———
//
// Over a sleep the virtual pad's driver and the controllers go and come back one after the other. A pad that stayed plugged in
// came back dead, or twice. So every virtual pad lets go as Windows says it is about to sleep, and is plugged in again once
// it is awake (system.rs's power notice, and Core's own Sleep and Hibernate just before they ask Windows).

static SLEEPING: AtomicBool = AtomicBool::new(false);
/// When the controller loop first ran with the pads let go: a sleep Windows announced and never made ends by itself.
static SLEEPING_SINCE: Mutex<Option<Instant>> = Mutex::new(None);
const NEVER_SLEPT: Duration = Duration::from_secs(20);

/// Every virtual pad lets go. Quick: Windows waits two seconds for all of Core here.
pub fn before_sleep() {
    if !ACTIVE.load(Ordering::Acquire) || SLEEPING.swap(true, Ordering::AcqRel) { return; }
    if let Ok(mut since) = SLEEPING_SINCE.lock() { *since = None; }
    let mut runtime = RUNTIME.lock().unwrap_or_else(|error| error.into_inner());
    runtime.injector.release();
    let had = runtime.players.iter_mut().filter_map(|player| player.pad.take()).count();
    crate::log::info(&format!("[core] control: the PC is going to sleep, {had} virtual pad(s) let go"));
}

/// Awake again (or the sleep was refused): the same players get their pads back.
pub fn after_sleep() {
    if !SLEEPING.swap(false, Ordering::AcqRel) { return; }
    let mut runtime = RUNTIME.lock().unwrap_or_else(|error| error.into_inner());
    if runtime.sessions.is_empty() { return; }
    let now = Instant::now();
    runtime.retry_after = None;
    runtime.unclaimed = 0;
    runtime.woke = true;
    runtime.driver = None; // asked again: the driver came back with the PC
    ensure_driver(&mut runtime, now);
    for index in 0..runtime.players.len() { plug(&mut runtime, index, now); }
    let back = runtime.players.iter().filter(|player| player.pad.is_some()).count();
    crate::log::info(&format!("[core] control: awake, {back} virtual pad(s) plugged in again"));
}

/// Pure: whether the pads still wait, `since` the loop first ran with them let go.
fn still_waits(since: Instant, now: Instant) -> bool { now.saturating_duration_since(since) < NEVER_SLEPT }

fn asleep(now: Instant) -> bool {
    if !SLEEPING.load(Ordering::Acquire) { return false; }
    let since = SLEEPING_SINCE.lock().map(|mut since| *since.get_or_insert(now)).unwrap_or(now);
    if still_waits(since, now) { return true; }
    // `tick` holds the runtime: the pads come back from a thread of their own.
    std::thread::Builder::new().name("Core Control awake".into()).spawn(after_sleep).ok();
    true
}

/// The pads present at a hide whose model is hidden now.
fn cover(runtime: &mut Runtime, pads: &[(u32, (u16, u16))]) {
    let hidden: Vec<u32> = pads.iter().filter(|(_, ids)| runtime.hidden.contains(ids)).map(|(id, _)| *id).collect();
    runtime.covered.extend(hidden);
}

fn release_hiding(runtime: &mut Runtime) {
    runtime.covered.clear();
    if runtime.hidden.is_empty() && runtime.hide_failed.is_none() { return; }
    runtime.hidden.clear();
    runtime.hide_failed = None;
    // HidHide's client takes a moment; never in the controller loop. Core 3.3.0: a controller still on the monitor is hidden
    // again after (the game that comes next must not hear it either).
    std::thread::Builder::new().name("Core Control restore".into()).spawn(|| { hidhide::restore(); screens::after_restore(); }).ok();
}

/// Core 3.3.0 (second screen): the Core Control player a real pad plays as (0 = P1), while a Core Control game runs.
pub fn player_of(sdl_id: u32) -> Option<usize> {
    if !ACTIVE.load(Ordering::Acquire) { return None; }
    RUNTIME.lock().unwrap_or_else(|error| error.into_inner()).players.iter().position(|player| player.sdl_id == Some(sdl_id))
}
/// After Core 4.1.0 (screens.rs): this controller plays the game through one of Core Control's virtual pads.
pub fn stands_in_for(sdl_id: u32) -> bool {
    RUNTIME.lock().unwrap_or_else(|error| error.into_inner()).players.iter().any(|player| player.sdl_id == Some(sdl_id) && player.pad.is_some())
}
/// Core 3.3.0: a Core Control game runs (its real pads are hidden and its virtual pads rest for a controller on the monitor).
pub fn session_active() -> bool { ACTIVE.load(Ordering::Acquire) }
/// Core 4.1.0 (steam_echo.rs): the game in front is a Core Control game that gets its pad from Core: Steam's keys, clicks and
/// pointer for the same hands are kept from it. Not a game Steam started: there its layout is how the controller plays.
pub fn plays_in_front(front: Option<GameProcess>) -> bool {
    static LAST: AtomicBool = AtomicBool::new(false);
    if !ACTIVE.load(Ordering::Acquire) || front.is_none() { return false; }
    let Ok(runtime) = RUNTIME.try_lock() else { return LAST.load(Ordering::Acquire) };
    let plays = !runtime.show_all && !runtime.paused && runtime.sessions.values().any(|session| front.is_some_and(|front| session.shows(front)) && !steams_layout(session));
    LAST.store(plays, Ordering::Release);
    plays
}
/// Core 3.3.0 (join review): a Core Control game keeps every pad with these USB ids hidden for its own virtual pads.
pub fn session_hides(vendor: u16, product: u16) -> bool {
    ACTIVE.load(Ordering::Acquire) && RUNTIME.lock().map(|runtime| runtime.hidden.contains(&(vendor, product))).unwrap_or(false)
}
/// Core 3.4.0: the virtual Xbox pad Core Control would give a Steam Controller in an emulated game now, by its USB product
/// id (045e:028e ViGEm's Xbox 360, 045e:02ea Vibeshine's Xbox One S), so emulator controller setups written before the
/// game starts name that pad and not the Steam Controller their SDL can't read. None when Core Control won't run.
pub fn steam_controller_stand_in() -> Option<u16> {
    if shows_all() || !hidhide::installed() { return None; }
    vpad::driver().map(|driver| match driver { vpad::Driver::Vigem => 0x028e, vpad::Driver::Vibeshine => 0x02ea })
}

/// Core 3.3.0: "Show my controllers to every program" is on: nothing is hidden, for the monitor either.
pub fn shows_all() -> bool {
    RUNTIME.lock().map(|runtime| runtime.show_all).unwrap_or(false)
        || eternal_setting("controlShowAll").and_then(|value| value.as_bool()).unwrap_or(false)
}

/// The controller loop's call (guide.rs), every time round while `wanted()`.
pub fn tick(now: Instant, foreground: Option<GameProcess>, panel_open: bool, samples: &[PadSample]) -> Vec<PadOutput> {
    let mut runtime = RUNTIME.lock().unwrap_or_else(|error| error.into_inner());
    refresh_settings(&mut runtime, now);

    // Core's own virtual pads show up as new Xbox pads right after they're plugged in: never read them back.
    let live = pad_list(&mut runtime, now, samples);
    if let Ok(mut slot) = LIVE.lock() { slot.pads = live.clone(); slot.updated = Some(Instant::now()); }
    #[cfg(windows)] // Core 4.1.0: the Steam Controller's motion for the emulator, while it isn't on the monitor
    if steam_motion_wanted() { if let Some(pad) = live.iter().find(|pad| steam_kind(pad.kind) && !screens::on_monitor(pad.id)) { publish_motion(pad, now); } }
    // Core 3.0.0: the gyro's live readout and a running calibration see every pad (the page, the tester and games).
    for pad in &live { gyro::observe(now, &pad.key, pad.motion.gyro); }

    let mut outputs = Vec::new();
    // Core 3.0.0: Check a controller's short rumble on the pad being checked (eternal/pad_check.rs).
    if let Some((id, low, high)) = crate::eternal::pad_check::take_rumble(now) { outputs.push(PadOutput { id, rumble: Some((low, high)), effect: None }); }
    // Sessions a launch gave up on expire after three minutes, as Aster's own do.
    let before = runtime.sessions.len();
    runtime.sessions.retain(|_, session| session.renderer.is_some() || session.kept
        || now.saturating_duration_since(session.requested_at) < Duration::from_secs(180)
        || session.launch.as_ref().is_some_and(|launch| launch.strong_count() != 0));
    if runtime.sessions.len() != before { rescope(&mut runtime); } // Core 4.1.0 (review)
    if runtime.sessions.is_empty() {
        SELECT_TO_GAME.store(false, Ordering::Release);
        if ACTIVE.load(Ordering::Acquire) { teardown(&mut runtime); }
        // Trigger resistance goes back to normal once no Core Control game runs.
        for player in &mut runtime.players {
            if let (Some(id), Some(_)) = (player.sdl_id, player.effect.take()) {
                outputs.push(PadOutput { id, rumble: Some((0, 0)), effect: Some(engine::dualsense_effect(&Profile::default_for("dualsense"))) });
            }
        }
        runtime.players.clear();
        CLEANUP.store(false, Ordering::Release);
        return outputs;
    }
    // Core 4.1.0: the PC is going to sleep, or just woke: the virtual pads wait.
    if asleep(now) { return outputs; }
    // 2.5.0: a failed hide no longer stops every pad: pads that are hidden still get their virtual pad (the 2.4.0 tour's second
    // session hid the pad later and then gave the game nothing), and the rest reach the game as they are.
    if runtime.show_all { return outputs; }

    // Pads that joined mid-game: hide them too (off the loop), then give them a virtual pad. One hide at a time, never while
    // the game's start is hiding, and after a failure only every ten seconds, three times a session.
    // Core 3.4.0 (N0043, N1170): by pad, not by model: a new pad of a hidden model is hidden too. (emu slice) In an emulated
    // game's Steam Controller-only session only a Steam Controller is in scope.
    let joined: Vec<(u32, (u16, u16))> = live.iter()
        .filter(|pad| pad.player > 0 && hides(pad, runtime.guitar_game) && runtime.scope.takes(pad) && !runtime.covered.contains(&pad.id))
        .map(|pad| (pad.id, (pad.vendor, pad.product))).filter(|(_, ids)| !runtime.unlisted.contains(ids)).collect();
    let unhidden: Vec<(u16, u16)> = joined.iter().map(|(_, ids)| *ids).collect::<HashSet<_>>().into_iter().collect();
    // A late Xbox 360 pad would look like ViGEm's own: leave it to the game rather than hide Core's pad.
    let unhidden: Vec<(u16, u16)> = unhidden.into_iter().filter(|ids| *ids != (0x045e, 0x028e) || runtime.driver != Some(vpad::Driver::Vigem)).collect();
    let may_try = runtime.hide_tries < HIDE_TRIES && runtime.hide_retry_at.is_none_or(|at| now >= at);
    // Core 3.4.0 (code check 41): shown for another game; hidden again once a Core Control game is in front.
    if runtime.paused && foreground.is_some_and(|front| runtime.sessions.values().any(|session| session.shows(front))) {
        runtime.paused = false;
        crate::log::info("[core] control: a Core Control game is in front again; its controllers are hidden again");
    }
    if !unhidden.is_empty() && !runtime.hiding && may_try && !runtime.paused {
        runtime.hiding = true;
        std::thread::Builder::new().name("Core Control hide".into()).spawn(move || {
            let result = hidhide::hide(&unhidden);
            let mut runtime = RUNTIME.lock().unwrap_or_else(|error| error.into_inner());
            runtime.hiding = false;
            took_hide(&mut runtime, &unhidden, result, Instant::now());
            cover(&mut runtime, &joined);
            // Core 3.4.0 (code check 40): every session ended meanwhile: the late hide is undone at once.
            if runtime.sessions.is_empty() { release_hiding(&mut runtime); }
        }).ok();
    }

    // Which game is in front decides the profile (auto-switch on focus); only that game gets input.
    // Core 2.1.0: picture in picture's big view takes the controller over the game too (pip.rs).
    let front = foreground.filter(|front| !panel_open && !super::pip::big() && runtime.sessions.values().any(|session| session.shows(*front)));
    let focus: Option<String> = foreground.and_then(|front| runtime.sessions.iter().find(|(_, session)| session.shows(front)).map(|(id, _)| id.clone()))
        .or_else(|| runtime.sessions.iter().max_by_key(|(_, session)| session.requested_at).map(|(id, _)| id.clone()));
    // Core 3.0.0 (M3Jarvis): the game in front keeps a held Select for itself when its page says so (guide.rs asks).
    SELECT_TO_GAME.store(front.is_some() && focus.as_ref().is_some_and(|id| runtime.select_games.contains(id)), Ordering::Release);
    if front != runtime.owner {
        runtime.injector.release();
        runtime.gate.clear();
        if front.is_some() {
            for pad in &live { runtime.gate.insert(pad.id, (pad.buttons, [true; 3])); }
        }
        runtime.owner = front;
        crate::log::info(&format!("[core] control: {} {}", focus.as_deref().unwrap_or("the game"),
            if front.is_some() { "is in front: its controllers reach it" } else { "isn't in front: its controllers rest" }));
    }
    ensure_driver(&mut runtime, now);
    let version = PROFILES.load(Ordering::Acquire);
    let eligible: Vec<&LivePad> = live.iter().filter(|pad| pad.player > 0 && plays(pad) && stands_in(&runtime, pad)).collect();
    // 2.5.0: a pad becomes a player at its first press, in the order they're picked up, so a pad left on the desk (or a second
    // one charging) never becomes a second virtual pad the game sees. Whichever pad is picked up first takes P1's slot.
    // Core 3.3.0 (review): never one that is on the monitor, or a press there would take P1 from the controller on the TV.
    let on_tv: Vec<&LivePad> = eligible.iter().copied().filter(|pad| !screens::on_monitor(pad.id)).collect();
    let pin = runtime.pin.clone();
    for (slot, pad) in take_players(&mut runtime.players, &on_tv, pin.as_deref()) {
        crate::log::info(&format!("[core] control: P{} is {} (picked up)", slot + 1, if pad.name.is_empty() { pad.kind } else { pad.name.as_str() }));
    }

    let mut keys_down = std::collections::BTreeSet::new();
    let mut core_down = std::collections::BTreeSet::new();
    let mut mouse_buttons = 0u8;
    let mut mouse = (0.0f32, 0.0f32);
    let mut wheel = 0;
    let owner = runtime.owner;
    let mut hud_frame = hud::Frame::default();
    for index in 0..runtime.players.len() {
        let source = source_of(&runtime.players, index, &eligible);
        if source.is_some() { plug(&mut runtime, index, now); }
        let gate = source.and_then(|pad| runtime.gate.get(&pad.id).copied());
        let runtime = &mut *runtime;
        let player = &mut runtime.players[index];
        let Some(source) = source else {
            // The player's pad is gone for now: its virtual pad stays, at rest, for when it comes back.
            if let Some(pad) = player.pad.as_mut() { let _ = pad.update(engine::Report::default()); }
            continue;
        };
        if player.sdl_id != Some(source.id) { player.state = engine::State::default(); player.profile = None; }
        player.sdl_id = Some(source.id);
        player.kind = source.kind;
        let stale = player.profile.as_ref().is_none_or(|(at, game, _)| *at != version || game.as_ref() != focus.as_ref());
        if stale { player.profile = Some((version, focus.clone(), store::resolve(focus.as_deref(), source.kind))); }
        let profile = &player.profile.as_ref().expect("just set").2;
        // Core 3.0.0: the gyro without the controller's resting drift, and the 2026 Steam Controller's grip sensors.
        let mut motion = source.motion;
        if let Some(raw) = motion.gyro { motion.gyro = Some(gyro::calibrated(raw, gyro::bias_of(&source.key))); }
        motion.grip = (source.kind == "steam2026").then_some(source.buttons & motion::GRIP_BITS != 0);
        let mut input = engine::Input { buttons: source.buttons, axes: source.axes, motion };
        if let Some((held, mut axes)) = gate {
            // Whatever was held as the game came to the front stays muted until let go.
            let still = held & input.buttons;
            input.buttons &= !still;
            for (slot, range) in [(0, 0..2), (1, 2..4), (2, 4..6)] {
                if axes[slot] {
                    axes[slot] = input.axes[range.clone()].iter().any(|axis| axis.unsigned_abs() > 4096);
                    for axis in range { input.axes[axis] = 0; }
                }
            }
            runtime.gate.insert(source.id, (still, axes));
        }
        let (report, mut extra) = if owner.is_some() { engine::map(profile, &input, &mut player.state, now) } else { (engine::Report::default(), engine::Extra::default()) };
        // Core 3.3.0 (S1): during a two-screen game, player 1 points at the lower screen (touchpad, or right stick and R3).
        let report = if owner.is_some() && index == 0 { crate::eternal::two_screen_games::pointer(focus.as_deref(), source.kind, &input, report, &mut extra) } else { report };
        // Core 3.3.0: a controller moved to the monitor rests the game's virtual pad (still plugged in: no disconnect).
        let resting = screens::on_monitor(source.id);
        let report = if resting { screens::rest(&mut extra); engine::Report::default() } else { report };
        // Core 3.0.0: flick stick's "Match your game" turn, once the game is in front again.
        extra.mouse.0 += gyro::test_turn(now, owner.is_some() && index == 0);
        // Core 3.4.0 (second screen 5): a pad on the monitor never draws the radial menu over the TV game.
        if !resting { hud_frame.take(&extra); }
        let mut sent = false;
        if let Some(pad) = player.pad.as_mut() {
            let taken = pad.update(report);
            sent = taken.is_ok() && report != engine::Report::default();
            if let Err(error) = taken {
                crate::log::warn(&format!("[core] control: P{} pad interrupted: {error}", index + 1));
                player.pad = None;
                runtime.retry_after = Some(now + Duration::from_secs(1));
            }
        }
        // After Core 4.1.0: what the game really got (passed.rs). Not sent: no game in front, or no stand-in to send it with.
        player.count.note(in_use(source), sent, !panel_open && !resting && passed::other_program_in_front() && (owner.is_none() || player.pad.is_none()));
        keys_down.extend(extra.keys);
        core_down.extend(extra.core);
        mouse_buttons |= extra.mouse_buttons;
        mouse.0 += extra.mouse.0;
        mouse.1 += extra.mouse.1;
        wheel += extra.wheel;
        let fresh = player.pad.as_mut().and_then(|pad| pad.feedback()).map(|(low, high)| if owner.is_some() { engine::rumble(profile, low, high) } else { (0, 0) });
        // Core 3.0.0 (M3Press): how the game's rumble feels, and the trackpads' small ticks when nothing else is playing.
        if let Some(value) = fresh { player.game_rumble = value; }
        // Core 3.4.0 (second screen 5): a pad on the monitor doesn't feel the TV game's rumble either.
        let rumble = if owner.is_none() || resting {
            player.game_rumble = (0, 0);
            player.tick_until = None;
            (player.rumble != (0, 0)).then_some((0, 0))
        } else {
            let mut want = player.feel.apply(&profile.rumble.feel, player.game_rumble, now);
            if extra.tick > 0 && want == (0, 0) && player.tick_until.is_none() { player.tick_until = Some(now + hud::TICK); }
            match player.tick_until {
                Some(until) if now < until && want == (0, 0) => want = hud::tick_strength(extra.tick.max(1)),
                _ => player.tick_until = None,
            }
            // A lasting vibration is played again every two seconds (SDL's rumble runs for three).
            let renew = want != (0, 0) && player.rumble_at.is_some_and(|at| now.duration_since(at) >= Duration::from_secs(2));
            (want != player.rumble || renew || fresh.is_some()).then_some(want)
        };
        if let Some(value) = rumble { player.rumble = value; player.rumble_at = Some(now); }
        let effect = (source.kind == "dualsense").then(|| engine::dualsense_effect(profile)).filter(|state| player.effect.as_ref() != Some(state));
        if let Some(state) = effect { player.effect = Some(state); }
        if rumble.is_some() || effect.is_some() { outputs.push(PadOutput { id: source.id, rumble, effect }); }
    }
    if owner.is_some() { runtime.injector.apply(&keys_down, mouse_buttons, mouse, wheel); }
    // Core 3.0.0: the radial menu, a pick's name and a button set's name over the game (hud.rs), only while it's in front.
    if let Some(app) = APP.get() { runtime.hud.show(app, if owner.is_some() { hud_frame } else { hud::Frame::default() }, now); }
    // 2.5.0: Core's own actions on a remapped button, once per press and only while the game is in front.
    if owner.is_none() { core_down.clear(); }
    let pressed: Vec<String> = core_down.difference(&runtime.core_held).cloned().collect();
    runtime.core_held = core_down;
    // Core 3.4.0 (N0044, N1171): Core's own actions run with the controller lock let go, so nothing they call can wait on it.
    drop(runtime);
    for action in pressed { core_action(&action); }
    outputs
}

/// A Core action a button was remapped to (bindings `core:<action>`, the remap list's Core actions).
fn core_action(action: &str) {
    let Some(app) = APP.get() else { return };
    crate::log::info(&format!("[core] control: {action} from a remapped button"));
    match action {
        #[cfg(windows)]
        "panel" | "switcher" => crate::guide::open_panel(app, action == "switcher"),
        "screenshot" => { let _ = crate::eternal::capture::now(app, "shot", 0); }
        "record" => { let _ = crate::eternal::capture::now(app, "clip", 0); }
        _ => {}
    }
}

// ——— What the frontend asks ———

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ControlState {
    pub driver: Option<vpad::Driver>,
    pub vibeshine: bool,
    pub vigem: bool,
    pub hidhide: bool,
    pub steam_xbox_off: Option<bool>,
    pub show_all: bool,
    pub game: Option<String>,
    pub game_name: Option<String>,
    pub hidden: bool,
    /// 2.5.0: HidHide refused (the chip says so instead of "hidden"), and the game in front of the list is suspended.
    pub hide_failed: bool,
    pub suspended: bool,
    pub notice: Option<String>,
    pub pads: Vec<LivePad>,
}

#[tauri::command]
pub async fn control_state() -> ControlState {
    tauri::async_runtime::spawn_blocking(|| {
        let (vibeshine, vigem) = vpad::installed();
        // Asking keeps the list of pads fresh while something on screen shows it; it never starts the engine (2.1.0).
        let pads = LIVE.lock().map(|mut live| { live.roster = Some(Instant::now()); live.pads.clone() }).unwrap_or_default();
        let (game, show_all, hidden, hide_failed, notice) = {
            let runtime = RUNTIME.lock().unwrap_or_else(|error| error.into_inner());
            let game = runtime.sessions.iter().max_by_key(|(_, session)| session.requested_at).map(|(id, session)| (id.clone(), session.name.clone()));
            (game, runtime.show_all, !runtime.hidden.is_empty(), runtime.hide_failed.is_some(), runtime.notice.clone())
        };
        let suspended = game.as_ref().is_some_and(|(id, _)| crate::eternal::resume::parked(id));
        ControlState {
            driver: vpad::driver(), vibeshine, vigem, hidhide: hidhide::installed(), steam_xbox_off: steam::xbox_support_off(),
            show_all, game: game.as_ref().map(|(id, _)| id.clone()), game_name: game.map(|(_, name)| name),
            hidden, hide_failed, suspended, notice, pads,
        }
    }).await.unwrap_or_else(|_| ControlState { driver: None, vibeshine: false, vigem: false, hidhide: false, steam_xbox_off: None,
        show_all: false, game: None, game_name: None, hidden: false, hide_failed: false, suspended: false, notice: None, pads: Vec::new() })
}

/// The pads' live state for the tester, the remap page and action mode; asking keeps the controller loop reading for a
/// few seconds. Nothing else asks for it (2.1.0).
#[tauri::command]
pub async fn control_live() -> Vec<LivePad> {
    let mut live = LIVE.lock().unwrap_or_else(|error| error.into_inner());
    live.lease = Some(Instant::now());
    live.pads.clone()
}

/// A profile or a game's choice changed: players pick it up at once, and every window's menu remap reloads.
fn profiles_changed() {
    PROFILES.fetch_add(1, Ordering::AcqRel);
    if let Some(app) = APP.get() { let _ = app.emit("core-control-profiles", ()); }
}

#[tauri::command]
pub async fn control_profiles(kind: Option<String>) -> Vec<Profile> { store::list(kind.as_deref()) }

/// The profile a game (or no game) uses for a kind of controller, built in when none is saved yet.
#[tauri::command]
pub async fn control_profile(game: Option<String>, kind: String) -> Profile { store::resolve(game.as_deref(), &kind) }

#[tauri::command]
pub async fn control_profile_save(profile: Profile) -> Result<Profile, String> {
    let saved = store::save(profile)?;
    profiles_changed();
    Ok(saved)
}

#[tauri::command]
pub async fn control_profile_new(kind: String, name: String, base: Option<String>) -> Result<Profile, String> {
    if !model::KINDS.contains(&kind.as_str()) { return Err("Unknown kind of controller".into()); }
    let base = base.and_then(|id| store::get(&id));
    let created = store::create(&kind, name.trim(), base.as_ref())?;
    profiles_changed();
    Ok(created)
}

/// A game's own profile for a kind, made from what it uses now (Changes apply to: this game only).
#[tauri::command]
pub async fn control_game_profile(game: String, game_name: String, kind: String) -> Result<Profile, String> {
    let id = store::game_profile_id(&game, &kind);
    if let Some(existing) = store::get(&id) { return Ok(existing); }
    let mut profile = store::resolve(Some(&game), &kind);
    profile.id = id;
    profile.name = game_name.chars().take(48).collect();
    profile.game = Some(game);
    profile.game_name = Some(game_name);
    let saved = store::save(profile)?;
    profiles_changed();
    Ok(saved)
}

#[tauri::command]
pub async fn control_profile_choose(game: String, kind: String, profile: Option<String>) -> Result<(), String> {
    store::choose(&game, &kind, profile.as_deref())?;
    profiles_changed();
    Ok(())
}

#[tauri::command]
pub async fn control_game(game: GameRef) -> GameMode {
    if game.source == "steam" {
        if let Ok(appid) = game.source_id.parse::<u32>() { let _ = steam::uses_steam_input(appid).await; }
    }
    tauri::async_runtime::spawn_blocking(move || effective_mode(&game)).await
        .unwrap_or(GameMode { mode: "core".into(), chosen: None, reason: None })
}

/// Settings › Controllers › "Show my controllers to every program": on shows everything again at once.
#[tauri::command]
pub async fn control_show_all(on: bool) {
    let mut runtime = RUNTIME.lock().unwrap_or_else(|error| error.into_inner());
    runtime.show_all = on;
    runtime.settings_at = Some(Instant::now());
    if on {
        for player in &mut runtime.players { player.pad = None; }
        runtime.injector.release();
        runtime.hidden.clear();
        runtime.covered.clear();
        std::thread::Builder::new().name("Core Control restore".into()).spawn(hidhide::restore).ok();
    } else {
        // Core 3.3.0: off again: a controller still on the monitor goes back to being hidden from games. The page saves its
        // settings a moment after this call (store.ts, 150 ms and more), and until then `shows_all` still reads "on".
        std::thread::Builder::new().name("Core Control restore".into()).spawn(|| {
            for _ in 0..50 { if !shows_all() { break; } std::thread::sleep(Duration::from_millis(100)); }
            screens::after_restore();
        }).ok();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pad(key: &str, buttons: u64, axes: [i16; 6]) -> LivePad {
        LivePad { key: key.into(), id: 0, player: 1, kind: "xbox", name: String::new(), vendor: 0x045e, product: 0x0b13, buttons, axes, motion: Default::default() }
    }

    #[test]
    fn the_guitar_is_never_a_player_and_hidden_only_outside_guitar_games() {
        let mut guitar = pad("guitar", 1, [0; 6]);
        guitar.vendor = 0x0351; guitar.product = 0x2000; guitar.kind = "guitar";
        let xbox = pad("xbox", 1, [0; 6]);
        // Another game: the guitar is hidden from it, but never becomes a player, even with a fret held.
        assert!(hides(&guitar, false) && !plays(&guitar));
        let mut players = Vec::new();
        assert!(take_players(&mut players, &[&xbox].into_iter().filter(|pad| plays(pad)).collect::<Vec<_>>(), None).len() == 1);
        assert!(take_players(&mut players, &[&guitar].into_iter().filter(|pad| plays(pad)).collect::<Vec<_>>(), None).is_empty());
        // Guitar Hero II, Clone Hero, YARG: the game reads the guitar, so it isn't hidden; other pads still are.
        assert!(!hides(&guitar, true) && hides(&xbox, true) && plays(&xbox));
    }

    fn session(scope: shown::Scope, emulated: bool, steam_game: bool) -> Session {
        Session { requested_at: Instant::now(), renderer: None, kept: false, launch: None, name: "Zelda".into(), gone_since: None, scope, emulated, steam_game, early: false, pin: None, seen: None, console: emulated.then(|| "nes".into()) }
    }

    /// After Core 4.1.0 (Vonn, 1 Jan 2027: "Steam controller still does not work in emulators"; "Controls also dont lock to the
    /// monitor when switching"): the whole loop, with an emulator in front that Core never confirmed as the game, then the same
    /// controller on the monitor and back.
    #[test]
    fn a_steam_controller_plays_an_emulator_rests_on_the_monitor_and_plays_again() {
        const ID: u32 = 90_210;
        let emulator = GameProcess { pid: 4316, created: 11 };
        {
            let mut runtime = RUNTIME.lock().unwrap();
            runtime.sessions.insert("rom".into(), session(shown::Scope::Emulated { real: None, xbox: false }, true, false));
            runtime.unlisted.insert((0x28de, 0x1304)); // HidHide doesn't list it, as on his PC
            runtime.settings_at = Some(Instant::now() + Duration::from_secs(600));
            rescope(&mut runtime);
        }
        let start = Instant::now();
        let mut at = 0;
        let mut press = |front: Option<GameProcess>| {
            for buttons in [0, 1, 1, 0] {
                at += 8;
                tick(start + Duration::from_millis(at), front, false, &[PadSample { id: ID, guid: None, vendor: 0x28de, product: 0x1304,
                    name: "Steam Controller".into(), buttons, axes: [0; 6], motion: Default::default() }]);
            }
            let mut runtime = RUNTIME.lock().unwrap();
            let player = &mut runtime.players[0];
            if player.pad.is_none() { player.pad = Some(vpad::Pad::None); }
            player.count.sent
        };
        assert_eq!(press(None), 0, "picked up");
        // 4.1.0 and before: guide.rs found no game in front, so nothing was ever sent.
        assert_eq!(press(None), 0);
        // The emulator is known by its process; the game gets the presses.
        assert!(RUNTIME.lock().unwrap().emulator(emulator, |id| id == "rom"));
        press(Some(emulator));
        let played = press(Some(emulator));
        assert!(played >= 1, "the emulator gets his presses");
        assert_eq!(press(Some(emulator)), played + 1);
        // On the monitor: nothing reaches the game, still plugged in.
        screens::put(ID, true);
        assert_eq!(press(Some(emulator)), played + 1, "the monitor's presses stay there");
        assert!(RUNTIME.lock().unwrap().players[0].pad.is_some());
        // Back on the TV: it plays again.
        screens::put(ID, false);
        assert_eq!(press(Some(emulator)), played + 2);
        // Another program in front of the emulator: at rest.
        assert_eq!(press(None), played + 2);
        *RUNTIME.lock().unwrap() = Runtime::default();
    }

    #[test]
    fn only_an_emulated_games_own_process_counts_as_it() {
        let (known, other) = (GameProcess { pid: 8, created: 8 }, GameProcess { pid: 9, created: 9 });
        let mut runtime = Runtime::default();
        runtime.sessions.insert("steam".into(), session(shown::Scope::All, false, true));
        assert!(!runtime.emulator(known, |_| true), "a PC game is confirmed by Core's own check only");
        runtime.sessions.insert("rom".into(), session(shown::Scope::All, true, false));
        assert!(!runtime.emulator(other, |_| false));
        assert!(runtime.emulator(known, |id| id == "rom"));
        assert!(runtime.emulator(known, |_| false), "kept from then on");
        // Its own window confirmed: that process, and no other.
        runtime.sessions.get_mut("rom").unwrap().renderer = Some(other);
        assert!(runtime.emulator(other, |_| false) && !runtime.emulator(known, |_| true));
    }

    #[test]
    fn a_game_left_waiting_never_decides_for_the_steam_controller() {
        let mut steam = pad("03000000de2800000413000000006800", 1, [0; 6]);
        steam.kind = "steam2026"; steam.vendor = 0x28de; steam.product = 0x1304;
        let mut runtime = Runtime::default();
        // An emulated game waits suspended; then a Steam game starts: Steam's own pad plays there, never Core's beside it.
        runtime.sessions.insert("rom".into(), session(shown::Scope::All, true, false));
        let mut game = session(shown::Scope::All, false, true);
        game.requested_at += Duration::from_secs(60);
        game.renderer = Some(GameProcess { pid: 7, created: 7 });
        runtime.sessions.insert("steam".into(), game);
        rescope(&mut runtime);
        assert!(!stands_in(&runtime, &steam));
        // Back in the emulated one: its stand-in.
        runtime.sessions.get_mut("rom").unwrap().renderer = Some(GameProcess { pid: 8, created: 8 });
        runtime.owner = Some(GameProcess { pid: 8, created: 8 });
        assert!(stands_in(&runtime, &steam));
        // Steam's layout on a Steam Controller sends keys and a pointer: they are the controls of a game Steam started.
        assert!(steams_layout(&runtime.sessions["steam"]) && !steams_layout(&runtime.sessions["rom"]));
    }

    #[test]
    fn a_controller_hidden_for_a_game_that_ended_is_shown_to_the_one_that_reads_it() {
        let mut dualsense = pad("050000004c050000e60c000000006800", 0, [0; 6]);
        dualsense.kind = "dualsense"; dualsense.vendor = 0x054c; dualsense.product = 0x0ce6;
        let hidden: HashSet<(u16, u16)> = [(0x054c, 0x0ce6), (0x28de, 0x1304)].into_iter().collect();
        let real = shown::Scope::Emulated { real: Some((0x054c, 0x0ce6)), xbox: false };
        assert_eq!(no_longer_taken(&real, &hidden, &[dualsense.clone()]), [(0x054c, 0x0ce6)]);
        assert_eq!(no_longer_taken(&real, &hidden, &[]), [(0x054c, 0x0ce6)], "off for the moment: it comes back shown");
        assert!(no_longer_taken(&shown::Scope::Emulated { real: None, xbox: false }, &hidden, &[dualsense.clone()]).is_empty());
        assert!(no_longer_taken(&shown::Scope::All, &hidden, &[dualsense]).is_empty());
    }

    #[test]
    fn a_game_added_to_steam_starts_through_it() {
        let game = |source: &str, uri: &str| crate::model::Game::new(source, "1", "Game", crate::model::Launch::Uri { uri: uri.into() });
        assert!(through_steam(&game("steam", "steam://rungameid/1")) && through_steam(&game("custom", "Steam://rungameid/1")));
        assert!(!through_steam(&game("epic", "com.epicgames.launcher://apps/1")));
    }

    #[test]
    fn a_pin_belongs_to_its_own_game() {
        let mut runtime = Runtime::default();
        let mut first = session(shown::Scope::All, false, false);
        first.pin = Some("arcade".into());
        runtime.sessions.insert("first".into(), first);
        rescope(&mut runtime);
        assert_eq!(runtime.pin.as_deref(), Some("arcade"));
        runtime.players.push(Player { key: "arcade".into(), sdl_id: Some(5), ..Default::default() });
        // A second game with no pin, over it: whoever presses first is player 1 there.
        let mut second = session(shown::Scope::All, false, false);
        second.requested_at += Duration::from_secs(60);
        runtime.sessions.insert("second".into(), second);
        rescope(&mut runtime);
        assert!(runtime.pin.is_none() && runtime.players[0].key.is_empty() && runtime.players.len() == 1);
        runtime.sessions.remove("second");
        rescope(&mut runtime);
        assert_eq!(runtime.pin.as_deref(), Some("arcade"));
    }

    #[test]
    fn a_real_xbox_pad_back_from_sleep_isnt_taken_for_cores_own() {
        let own: HashSet<(u16, u16)> = [(0x045e, 0x028e)].into_iter().collect();
        assert!(!may_be_ours((0x045e, 0x0b13), true, &own) && may_be_ours((0x045e, 0x028e), true, &own));
        // At a game's start, and with none of Core's seen yet: as before.
        assert!(may_be_ours((0x045e, 0x0b13), false, &own) && may_be_ours((0x045e, 0x0b13), true, &HashSet::new()));
    }

    #[test]
    fn a_steam_controller_hidhide_never_lists_still_gets_a_stand_in() {
        let mut steam = pad("03000000de2800000413000000006800", 1, [0; 6]);
        steam.kind = "steam2026"; steam.vendor = 0x28de; steam.product = 0x1304;
        let xbox = pad("030000005e040000130b000000007801", 1, [0; 6]);
        let mut runtime = Runtime::default();
        runtime.unlisted.insert((0x28de, 0x1304));
        runtime.hidden.insert((0x045e, 0x0b13));
        assert!(!stands_in(&runtime, &steam), "no session yet");
        // An emulated game on automatic: its stand-in, and the Xbox pad as it is.
        runtime.sessions.insert("rom".into(), session(shown::Scope::Emulated { real: None, xbox: false }, true, false));
        rescope(&mut runtime);
        assert!(stands_in(&runtime, &steam) && !stands_in(&runtime, &xbox));
        // A PC game Steam didn't start can't read it either.
        runtime.sessions.clear();
        runtime.sessions.insert("pc".into(), session(shown::Scope::All, false, false));
        rescope(&mut runtime);
        assert!(stands_in(&runtime, &steam) && stands_in(&runtime, &xbox));
        // One Steam started gets Steam's own pad for it: never both.
        runtime.sessions.clear();
        runtime.sessions.insert("steam".into(), session(shown::Scope::All, false, true));
        rescope(&mut runtime);
        assert!(!stands_in(&runtime, &steam) && stands_in(&runtime, &xbox));
    }

    #[test]
    fn a_pinned_controller_is_always_player_one() {
        let mut arcade = pad("arcade", 1, [0; 6]);
        arcade.id = 5;
        let mut other = pad("dualsense", 1, [0; 6]);
        other.id = 6;
        // The other one is pressed first, and P1's pad waits for the pinned one.
        let mut players = vec![Player::default()];
        assert_eq!(take_players(&mut players, &[&other], Some("arcade")).iter().map(|(slot, pad)| (*slot, pad.id)).collect::<Vec<_>>(), [(1, 6)]);
        assert_eq!(take_players(&mut players, &[&other, &arcade], Some("arcade")).iter().map(|(slot, pad)| (*slot, pad.id)).collect::<Vec<_>>(), [(0, 5)]);
        let mut players = Vec::new();
        assert_eq!(take_players(&mut players, &[&other, &arcade], Some("arcade")).len(), 2);
        assert_eq!(players.iter().map(|player| player.key.as_str()).collect::<Vec<_>>(), ["arcade", "dualsense"]);
        // In his hands: the pinned one, else the one used last, else player 1.
        let pads = [other.clone(), arcade.clone()];
        let pin = |key: &str, kind: &str| Pin { key: key.into(), name: String::new(), kind: kind.into() };
        assert_eq!(hands_of(&pads, Some(&pin("arcade", "arcade")), None).map(|pad| pad.id), Some(5));
        assert_eq!(hands_of(&pads, Some(&pin("gone", "arcade")), None).map(|pad| pad.id), Some(6));
        // The same controller over another connection: the only one of its kind.
        let mut stick = arcade.clone();
        stick.kind = "arcade";
        assert_eq!(hands_of(&[other.clone(), stick.clone()], Some(&pin("over-bluetooth", "arcade")), None).map(|pad| pad.id), Some(5));
        let mut twin = stick.clone();
        twin.id = 9;
        assert!(pin("over-bluetooth", "arcade").pad(&[stick, twin]).is_none(), "two of them: not a guess");
        assert!(hands_of(&[], None, None).is_none());
    }

    #[test]
    fn a_sleep_that_never_came_gives_the_pads_back() {
        let at = Instant::now();
        assert!(still_waits(at, at + Duration::from_secs(5)));
        assert!(!still_waits(at, at + NEVER_SLEPT));
    }

    #[test]
    fn asters_own_pad_stands_in_only_where_the_drivers_are_missing() {
        let mode = |mode: &str, chosen: Option<&str>, reason: Option<&str>| GameMode { mode: mode.into(), chosen: chosen.map(Into::into), reason: reason.map(Into::into) };
        assert!(stands_in_alone(&mode("direct", None, Some(NO_DRIVERS))));
        assert!(stands_in_alone(&mode("direct", Some("core"), Some(NO_DRIVERS))));
        assert!(!stands_in_alone(&mode("direct", Some("direct"), None)), "his own choice");
        assert!(!stands_in_alone(&mode("direct", None, Some("Your controllers are shown to every program"))));
        assert!(!stands_in_alone(&mode("direct", None, Some("Dolphin takes the Wii Remote itself"))));
        assert!(!stands_in_alone(&mode("steam", Some("steam"), None)));
        assert!(!stands_in_alone(&mode("core", None, None)));
    }

    #[test]
    fn a_resting_guitar_is_not_in_use() {
        let mut guitar = pad("guitar", 0, [0, 0, -32768, 14000, 0, 0]);
        guitar.vendor = 0x0351; guitar.product = 0x2000;
        assert!(!in_use(&guitar));
        guitar.buttons = 1;
        assert!(in_use(&guitar));
        // An ordinary pad's right stick still counts.
        assert!(in_use(&pad("xbox", 0, [0, 0, -32768, 0, 0, 0])));
    }

    #[test]
    fn only_a_pad_in_use_becomes_a_player() {
        // The 2.4.0 tour: an Xbox pad on the desk and the Steam Controller in hand gave the game P1 and P2.
        let idle = pad("xbox", 0, [900, -700, 0, 0, 0, 0]);
        let mut hand = pad("steam", 1, [0; 6]);
        hand.id = 1;
        let mut players = vec![Player::default()]; // P1's pad, plugged as the game started
        let given = take_players(&mut players, &[&idle, &hand], None);
        assert_eq!(given.iter().map(|(slot, pad)| (*slot, pad.key.as_str())).collect::<Vec<_>>(), vec![(0, "steam")]);
        assert_eq!(players.len(), 1);
        // Picked up later, the other pad becomes P2; already a player, a pad gets nothing new.
        let mut lifted = pad("xbox", 0, [0, 20_000, 0, 0, 0, 0]);
        lifted.id = 2;
        let given = take_players(&mut players, &[&lifted, &hand], None);
        assert_eq!(given.iter().map(|(slot, pad)| (*slot, pad.key.as_str())).collect::<Vec<_>>(), vec![(1, "xbox")]);
        assert_eq!(players.iter().map(|player| player.key.as_str()).collect::<Vec<_>>(), vec!["steam", "xbox"]);
    }

    #[test]
    fn two_of_one_model_keep_their_players_when_one_goes() {
        let mut first = pad("guid", 1, [0; 6]);
        first.id = 10;
        let mut second = pad("guid#2", 1, [0; 6]);
        second.id = 11;
        let mut players = Vec::new();
        assert_eq!(take_players(&mut players, &[&first, &second], None).len(), 2);
        // The first goes: the second's key now reads "guid", P1's key, but it stays P2's.
        let mut alone = second.clone();
        alone.key = "guid".into();
        assert!(take_players(&mut players, &[&alone], None).is_empty());
        assert!(source_of(&players, 0, &[&alone]).is_none());
        assert_eq!(source_of(&players, 1, &[&alone]).map(|pad| pad.id), Some(11));
        // The first comes back (a new SDL id, key "guid#2"): picked up, it takes P1's slot again.
        let mut back = pad("guid#2", 1, [0; 6]);
        back.id = 12;
        let given = take_players(&mut players, &[&alone, &back], None);
        assert_eq!(given.iter().map(|(slot, pad)| (*slot, pad.id)).collect::<Vec<_>>(), vec![(0, 12)]);
        assert_eq!(source_of(&players, 0, &[&alone, &back]).map(|pad| pad.id), Some(12));
    }

    #[test]
    fn a_resting_stick_or_trigger_is_not_in_use() {
        assert!(!in_use(&pad("a", 0, [3000, -3000, 1500, 0, 800, 0])));
        assert!(in_use(&pad("a", 0, [0, 0, 0, 0, 0, 20_000])));
        assert!(in_use(&pad("a", 1 << 4, [0; 6])));
    }
}
