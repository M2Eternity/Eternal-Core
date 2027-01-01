// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! The game stays still while the Control Center is over it.
//!
//! Andrea, 23 Dec: «noi dobbiamo trovare delle soluzioni che vadano bene per tutti i giochi in generale».
//! Many games read the pad without looking at which window is in front, and Windows has no way to take a pad
//! away from one program only. So the game itself rests while the panel is over it, as on a console, whatever
//! it uses to read the pad, and goes on as the panel leaves.
//!
//! - Windows 11 ties the rest to a handle: if Aster ends in any way, the game goes on by itself. On Windows 10
//!   a note on disk lets the next Aster wake a game left behind.
//! - A game with an anti-cheat is never touched.
//! - Every game breathes for a moment now and then, with the pad at rest and its sound held down: one with an
//!   open network session so that the other side does not take it for gone, the others because some engines end
//!   the game when one of its threads waited too long for another (Unreal, from thirty seconds on). An emulator
//!   needs neither and stays still.
//! - If Aster's own interface stops answering, the game goes on at once.

use std::{path::PathBuf, sync::{atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering}, Mutex}, time::{Duration, Instant}};
use tauri::{AppHandle, Manager};
use windows_sys::Win32::{
    Foundation::{CloseHandle, HANDLE, HWND},
    System::{LibraryLoader::{GetModuleHandleW, GetProcAddress}, Threading::OpenProcess},
};

const PROCESS_SUSPEND_RESUME: u32 = 0x0800;
const PROCESS_SET_INFORMATION: u32 = 0x0200;
const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
/// How long a game rests at a time, and how long it breathes: longer with a network session.
const REST: Duration = Duration::from_secs(12);
const BREATH: Duration = Duration::from_millis(350);
const SHORT_BREATH: Duration = Duration::from_millis(150);
/// The interface did not answer for this long: something waits for the game.
const STUCK: Duration = Duration::from_millis(1500);

#[link(name = "ntdll")]
unsafe extern "system" {
    fn NtSuspendProcess(process: HANDLE) -> i32;
    fn NtResumeProcess(process: HANDLE) -> i32;
}
type CreateChange = unsafe extern "system" fn(*mut HANDLE, u32, *const std::ffi::c_void, HANDLE, u64) -> i32;
type Change = unsafe extern "system" fn(HANDLE, HANDLE, i32, *const std::ffi::c_void, usize, u64) -> i32;

/// Windows 11's calls. They are missing on Windows 10.
fn state_change() -> Option<(CreateChange, Change)> {
    unsafe {
        let ntdll = GetModuleHandleW(windows_sys::w!("ntdll.dll"));
        if ntdll.is_null() { return None; }
        let create = GetProcAddress(ntdll, c"NtCreateProcessStateChange".as_ptr().cast())?;
        let change = GetProcAddress(ntdll, c"NtChangeProcessState".as_ptr().cast())?;
        Some((std::mem::transmute::<unsafe extern "system" fn() -> isize, CreateChange>(create),
            std::mem::transmute::<unsafe extern "system" fn() -> isize, Change>(change)))
    }
}

/// A process at rest. Dropping it lets the process go on.
pub(crate) struct Still { process: HANDLE, state: HANDLE }
unsafe impl Send for Still {}

impl Still {
    pub(crate) fn new(pid: u32, birth: u64) -> Result<Self, i32> {
        unsafe {
            let process = OpenProcess(PROCESS_SUSPEND_RESUME | PROCESS_SET_INFORMATION | PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if process.is_null() { return Err(windows_sys::Win32::Foundation::GetLastError() as i32); }
            let still = Self { process, state: std::ptr::null_mut() };
            // The handle keeps the id from being used again: what it opened is the game itself, or nothing.
            if crate::launch_curtain::live_process_creation(pid) != Some(birth) { return Err(0); }
            still.rest(pid, birth)
        }
    }

    unsafe fn rest(mut self, pid: u32, birth: u64) -> Result<Self, i32> {
        if let Some((create, change)) = state_change() {
            let mut state = std::ptr::null_mut();
            if create(&mut state, 1, std::ptr::null(), self.process, 0) >= 0 {
                let answer = change(state, self.process, 0, std::ptr::null(), 0, 0);
                if answer >= 0 {
                    self.state = state;
                    return Ok(self);
                }
                CloseHandle(state);
            }
        }
        // Core: never stopped in a way only Core could undo (eternal/aster_guards.rs). Dropping `self` closes the handle.
        if !crate::eternal::aster_guards::may_stop_for_good(crate::launcher::exe_of(pid).as_deref()) { return Err(0); }
        note(Some((pid, birth)));
        let answer = NtSuspendProcess(self.process);
        if answer < 0 {
            note(None);
            CloseHandle(self.process);
            self.process = std::ptr::null_mut();
            return Err(answer);
        }
        Ok(self)
    }
}

impl Drop for Still {
    fn drop(&mut self) {
        unsafe {
            if !self.state.is_null() {
                if let Some((_, change)) = state_change() { change(self.state, self.process, 1, std::ptr::null(), 0, 0); }
                CloseHandle(self.state);
            } else if RESTED.swap(false, Ordering::AcqRel) {
                NtResumeProcess(self.process);
                note(None);
            }
            if !self.process.is_null() { CloseHandle(self.process); }
        }
    }
}

/// Windows 10: a game is at rest and only Aster can wake it.
static RESTED: AtomicBool = AtomicBool::new(false);
static NOTE: Mutex<Option<PathBuf>> = Mutex::new(None);

/// Whether one more game can rest: on Windows 10 the note on disk speaks of a single one.
pub(crate) fn room(resting: usize) -> bool { state_change().is_some() || resting == 0 && !RESTED.load(Ordering::Acquire) }

fn note(game: Option<(u32, u64)>) {
    RESTED.store(game.is_some(), Ordering::Release);
    let Some(path) = NOTE.lock().unwrap_or_else(|e| e.into_inner()).clone() else { return };
    let _ = match game {
        Some((pid, birth)) => std::fs::write(path, format!("{pid} {birth}")),
        None => std::fs::remove_file(path),
    };
}

fn left_behind(text: &str) -> Option<(u32, u64)> {
    let (pid, birth) = text.trim().split_once(' ')?;
    Some((pid.parse().ok()?, birth.parse().ok()?))
}

/// At the start: a game left at rest by an Aster that ended with the panel open goes on.
pub(crate) fn start(app: &AppHandle) {
    let Ok(folder) = app.path().app_local_data_dir() else { return };
    let path = folder.join("held-game");
    let game = std::fs::read_to_string(&path).ok().and_then(|text| left_behind(&text));
    let _ = std::fs::remove_file(&path);
    *NOTE.lock().unwrap_or_else(|e| e.into_inner()) = Some(path);
    let Some((pid, birth)) = game else { return };
    unsafe {
        let process = OpenProcess(PROCESS_SUSPEND_RESUME | PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() { return; }
        if crate::launch_curtain::live_process_creation(pid) == Some(birth) {
            NtResumeProcess(process);
            crate::log::info("Control Center: a game left at rest by the previous Aster goes on");
        }
        CloseHandle(process);
    }
}

/// Counts the requests: one made for a panel that has left never stops the game.
static TURN: AtomicU64 = AtomicU64::new(0);
static WANTED: AtomicU32 = AtomicU32::new(0);
static HELD: Mutex<Option<(Still, Instant)>> = Mutex::new(None);
static PAD_AT_REST: AtomicBool = AtomicBool::new(true);
static ANSWERED: AtomicU64 = AtomicU64::new(0);

/// The game rests for the voice assistant and stays the window in front: the assistant never takes the front. Why, and
/// until when.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Voice {
    /// Home is down in the game. If A follows, the game must not see it: it rests from now, and goes on at once when
    /// the press turns out to be something else.
    Home(Instant),
    /// Home + A, or the circle: until the interface has answered and the buttons are up.
    Chord(Instant),
    /// Aster is listening or answering.
    Talk,
    /// It has finished: the game goes on once this moment has passed and the buttons are up.
    Leaving(Instant),
}
static VOICE: Mutex<Option<Voice>> = Mutex::new(None);
/// Whether the player wants the game still for the whole conversation.
static VOICE_STOPS: AtomicBool = AtomicBool::new(true);
/// The game in front, as studied once: its process, and why it must go on, if it must.
static STUDIED: Mutex<Option<(u32, u64, Option<String>)>> = Mutex::new(None);
/// The last moment a button of the assistant (Home, A, B) was down.
static VOICE_BUTTON: Mutex<Option<Instant>> = Mutex::new(None);
/// What a pad has sent is read late by the game that was at rest: after this long the presses are gone from its queue.
const SETTLED: Duration = Duration::from_millis(300);
const STUBBORN: Duration = Duration::from_secs(3);
/// Windows takes a window in front that has not answered for five seconds for a crashed one, and covers it with one of
/// its own: the game breathes before that.
const VOICE_REST: Duration = Duration::from_secs(4);
const VOICE_BREATH: Duration = Duration::from_millis(90);
const VOICE_LONGEST: Duration = Duration::from_secs(300);

fn voice() -> std::sync::MutexGuard<'static, Option<Voice>> { VOICE.lock().unwrap_or_else(|e| e.into_inner()) }
/// The game rests for the assistant, not for a panel.
pub(crate) fn for_voice() -> bool { voice().is_some() && active() }
pub(crate) fn voice_stops(on: bool) { VOICE_STOPS.store(on, Ordering::Release); }
pub(crate) fn note_voice_button() { *VOICE_BUTTON.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now()); }
fn button_quiet() -> Duration { VOICE_BUTTON.lock().unwrap_or_else(|e| e.into_inner()).map_or(Duration::MAX, |at| at.elapsed()) }

/// Whether the game goes on now. `quiet`: for how long no button of the assistant has been down.
fn voice_over(voice: Voice, now: Instant, quiet: Duration) -> bool {
    match voice {
        Voice::Home(until) => now >= until,
        Voice::Talk => false,
        Voice::Chord(until) | Voice::Leaving(until) => now >= until && (quiet >= SETTLED || now.duration_since(until) >= STUBBORN),
    }
}

/// Looks once at the game in front, away from the pads: later there is no time for it.
pub(crate) fn study(app: &AppHandle, game: crate::audio_devices::GameProcess) {
    let app = app.clone();
    let _ = std::thread::Builder::new().name("voice-hold-study".into()).spawn(move || {
        let known = STUDIED.lock().unwrap_or_else(|e| e.into_inner()).clone().filter(|(pid, birth, _)| (*pid, *birth) == (game.pid, game.created));
        let guarded = |why: &Option<String>| why.as_ref().is_some_and(|why| why.starts_with("anti-cheat") || why.starts_with("Windows"));
        // What is next to its program does not change while it runs; what the player and the store say may.
        let why = match &known {
            Some((_, _, why)) if guarded(why) => why.clone(),
            _ => {
                let of_itself = if known.is_some() { None } else {
                    if crate::app_controller::process_elevated(game.pid) { Some("Windows keeps it out of reach".to_owned()) }
                    else { crate::launcher::exe_of(game.pid).map_or(Some("its program cannot be read".to_owned()),
                        |exe| crate::setup_pad::anti_cheat(std::path::Path::new(&exe)).map(|name| format!("anti-cheat ({name})"))) }
                };
                of_itself.or_else(|| left_running(&app, game.pid).map(str::to_owned))
            }
        };
        if known.is_none_or(|(_, _, before)| before != why) {
            crate::log::info(&format!("assistant: under it the game pid={} {}", game.pid, why.as_ref().map_or("rests".to_owned(), |why| format!("goes on, {why}"))));
        }
        *STUDIED.lock().unwrap_or_else(|e| e.into_inner()) = Some((game.pid, game.created, why));
    });
}

fn may_rest(game: crate::audio_devices::GameProcess) -> bool {
    game.pid != 0 && game.pid != std::process::id() && !crate::sleep_rest::active()
        && matches!(&*STUDIED.lock().unwrap_or_else(|e| e.into_inner()), Some((pid, birth, None)) if (*pid, *birth) == (game.pid, game.created))
        && !crate::launcher::window_game_id(game.pid).is_some_and(|id| crate::launch_curtain::watching(&id))
        && !crate::in_game::settling(game.pid)
}

/// Stops the game for `reason`, at once. One already at rest for the assistant only changes its reason.
fn voice_rest(app: &AppHandle, game: Option<crate::audio_devices::GameProcess>, reason: Voice) -> bool {
    {
        let mut now = voice();
        if now.is_some() && active() { *now = Some(reason); return true; }
    }
    let Some(game) = game.filter(|&game| may_rest(game)) else { return false };
    if WANTED.compare_exchange(0, game.pid, Ordering::AcqRel, Ordering::Acquire).is_err() { return false; }
    let turn = TURN.fetch_add(1, Ordering::AcqRel) + 1;
    *voice() = Some(reason);
    if !matches!(rest(game.pid, game.created, turn), Ok(true)) {
        *voice() = None;
        let _ = WANTED.compare_exchange(game.pid, 0, Ordering::AcqRel, Ordering::Acquire);
        return false;
    }
    let app = app.clone();
    let started = std::thread::Builder::new().name("voice-hold".into()).spawn(move || watch_voice(app, game, turn));
    if started.is_err() { release("no watcher"); }
    true
}

/// Home has gone down in the game.
pub(crate) fn voice_home(app: &AppHandle, game: crate::audio_devices::GameProcess) {
    if !for_voice() { voice_rest(app, Some(game), Voice::Home(Instant::now() + Duration::from_millis(600))); }
    study(app, game);
}
/// Home was let go, or something else than A followed it.
pub(crate) fn voice_home_over() {
    if matches!(*voice(), Some(Voice::Home(_))) { release("Home for something else"); }
}
/// Home opens the panel or the window manager: the game answers Windows again while they come.
pub(crate) fn voice_yields() { if for_voice() { release("a panel opens"); } }
/// Home + A, or the circle, in a game.
pub(crate) fn voice_chord(app: &AppHandle, game: Option<crate::audio_devices::GameProcess>) {
    if matches!(*voice(), Some(Voice::Talk | Voice::Leaving(_))) && active() { return; }
    voice_rest(app, game, Voice::Chord(Instant::now() + Duration::from_millis(900)));
}
/// Aster is there and listens.
pub(crate) fn voice_talks(app: &AppHandle) {
    if !VOICE_STOPS.load(Ordering::Acquire) { return voice_leaves(Duration::ZERO); }
    voice_rest(app, crate::launcher::game_in_front().map(|(_, game)| game), Voice::Talk);
}
/// It goes away in `after`.
pub(crate) fn voice_leaves(after: Duration) {
    let mut now = voice();
    if now.is_some() { *now = Some(Voice::Leaving(Instant::now() + after)); }
}
/// What was asked needs the game awake, or takes its place on the screen.
pub(crate) fn voice_free() {
    voice_leaves(Duration::ZERO);
    let asked = Instant::now();
    while for_voice() && asked.elapsed() < Duration::from_secs(1) { std::thread::sleep(Duration::from_millis(10)); }
    if for_voice() { release("asked by voice"); }
}

fn watch_voice(app: AppHandle, game: crate::audio_devices::GameProcess, turn: u64) {
    let since = Instant::now();
    let (mut rested, mut said, mut hush, mut answering) = (Instant::now(), false, None, Answering::default());
    while current(turn) {
        let Some(why) = *voice() else { return };
        std::thread::sleep(Duration::from_millis(if why == Voice::Talk { 40 } else { 8 }));
        let over = voice_over(why, Instant::now(), button_quiet()) || since.elapsed() > VOICE_LONGEST;
        if over || crate::launch_curtain::live_process_creation(game.pid) != Some(game.created) {
            // Unless something was asked of it meanwhile.
            if current(turn) && (!over || *voice() == Some(why)) { release("the assistant is done"); return; }
            continue;
        }
        if why == Voice::Talk && !said {
            said = true;
            crate::log::info(&format!("assistant: game pid={} at rest", game.pid));
        }
        if answering.stuck(&app) {
            if current(turn) { release("Aster's window was waiting for it"); }
            return;
        }
        if rested.elapsed() >= VOICE_REST && PAD_AT_REST.load(Ordering::Relaxed) {
            match breathe(game.pid, game.created, turn, VOICE_BREATH, &mut hush) {
                Ok(true) => rested = Instant::now(),
                Ok(false) => return,
                Err(_) => { if current(turn) { release("Windows refused to stop it again"); } return; }
            }
        }
    }
}

/// Lets the game run for a moment, its sound held down, and stops it again.
fn breathe(pid: u32, birth: u64, turn: u64, breath: Duration, hush: &mut Option<crate::launch_audio::Hush>) -> Result<bool, i32> {
    if hush.as_ref().is_none_or(crate::launch_audio::Hush::lost) { *hush = crate::launch_audio::Hush::open(pid, birth); }
    if !current(turn) { return Ok(false); }
    let quiet = hush.as_mut().and_then(crate::launch_audio::Hush::down);
    {
        let mut held = HELD.lock().unwrap_or_else(|e| e.into_inner());
        if !current(turn) { return Ok(false); }
        *held = None;
    }
    // A press made now would reach the game too: the breath ends there.
    let since = Instant::now();
    while since.elapsed() < breath && PAD_AT_REST.load(Ordering::Relaxed) && current(turn) {
        std::thread::sleep(Duration::from_millis(10));
    }
    let again = rest(pid, birth, turn);
    drop(quiet);
    again
}

/// Asks Aster's own window now and then whether it still answers: something of it could be waiting for the game.
#[derive(Default)]
struct Answering { asked: Option<(u64, Instant)> }

impl Answering {
    fn stuck(&mut self, app: &AppHandle) -> bool {
        match self.asked {
            Some((ask, at)) if ANSWERED.load(Ordering::Acquire) < ask => {
                // The hours the PC slept are not hours Aster's window was stuck.
                // Aster itself needs a moment more right after.
                let patience = if crate::system::woke_lately() { STUCK * 4 } else { STUCK };
                at.elapsed().saturating_sub(crate::system::asleep(at, Instant::now())) >= patience
            }
            Some((_, at)) if at.elapsed() < Duration::from_millis(500) => false,
            _ => {
                static ASKED: AtomicU64 = AtomicU64::new(0);
                let ask = ASKED.fetch_add(1, Ordering::AcqRel) + 1;
                self.asked = Some((ask, Instant::now()));
                let _ = app.run_on_main_thread(move || { ANSWERED.fetch_max(ask, Ordering::AcqRel); });
                false
            }
        }
    }
}

pub(crate) fn note_pad(held: bool) { PAD_AT_REST.store(!held, Ordering::Relaxed); }
pub(crate) fn active() -> bool { WANTED.load(Ordering::Acquire) != 0 }
pub(crate) fn holds(pid: u32) -> bool { pid != 0 && WANTED.load(Ordering::Acquire) == pid }

/// Lets the game go. `Some(how long)` when one was at rest.
pub(crate) fn release(why: &str) -> Option<Duration> {
    // Whoever takes the game over, or closes it, finds it awake.
    crate::sleep_rest::release(why);
    TURN.fetch_add(1, Ordering::AcqRel);
    // A press of Home that was only that is not worth a line.
    let brief = matches!(voice().take(), Some(Voice::Home(_)));
    let pid = WANTED.swap(0, Ordering::AcqRel);
    let (still, since) = HELD.lock().unwrap_or_else(|e| e.into_inner()).take()?;
    drop(still);
    if !brief { crate::log::info(&format!("Control Center: game pid={pid} goes on after {} ms ({why})", since.elapsed().as_millis())); }
    Some(since.elapsed())
}

/// The game goes on before the front goes back to it: what it had queued up meanwhile is read while it still
/// knows it is behind, so a press made in the panel is not taken for one of its own.
pub(crate) fn release_before_return(window: HWND) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{SendMessageTimeoutW, SMTO_NORMAL, WM_NULL};
    if release("the panel closed").is_none_or(|held| held < Duration::from_millis(300)) || window.is_null() { return; }
    let mut answer = 0;
    // After more than five seconds at rest Windows takes the window for hung, and the other flag would not wait.
    unsafe { SendMessageTimeoutW(window, WM_NULL, 0, 0, SMTO_NORMAL, 250, &mut answer) };
    std::thread::sleep(Duration::from_millis(40));
}

/// The Control Center is over this window: its game rests until `release`.
pub(crate) fn hold(app: &AppHandle, window: HWND, pid: u32, birth: u64) {
    if pid == 0 || pid == std::process::id() { return; }
    release("another panel");
    // Core 3.4.0: the turn is taken before the checks, so a panel closing meanwhile (its release moves the turn
    // on) isn't followed by a hold nobody will release.
    let turn = TURN.fetch_add(1, Ordering::AcqRel) + 1;
    // Core: a switch, off at first, but for Flycast; never a game Quick Resume holds (eternal/aster_guards.rs).
    if !crate::eternal::aster_guards::pauses_under_panel(pid, crate::launcher::exe_of(pid).as_deref()) { return; }
    if !current(turn) { return; }
    WANTED.store(pid, Ordering::Release);
    if !current(turn) {
        let _ = WANTED.compare_exchange(pid, 0, Ordering::AcqRel, Ordering::Acquire);
        return;
    }
    let (app, window) = (app.clone(), window as isize);
    let started = std::thread::Builder::new().name("panel-hold".into()).spawn(move ||
        watch(app, window, pid, birth, turn));
    if started.is_err() { WANTED.store(0, Ordering::Release); }
}

/// Why a game must go on under the panel. The player keeps Aster's hands off it, or it lives on a server that
/// does not wait: stopped, it would play back at once everything that happened meanwhile, or lose its session.
pub(crate) fn left_running(app: &AppHandle, pid: u32) -> Option<&'static str> {
    if crate::launcher::exe_of(pid).is_some_and(|exe| always_online(crate::launcher::file_name(&exe))) {
        return Some("it is always online");
    }
    let id = crate::launcher::window_game_id(pid)?;
    // An emulated game always rests under the panel: there the choice is only about drawing in it.
    if !id.starts_with("custom:emu-") && crate::launcher::compositor_off_now(app, &id) { return Some("Aster is told to leave its picture alone"); }
    online_game(app, &id).then_some("its store page says it is played online")
}

/// Whether the game's store page says that it is played on its server.
fn online_game(app: &AppHandle, id: &str) -> bool { said_by_pages(app, id, |page| page.get("online")?.as_bool()) == Some(true) }

/// The Steam pages that speak of a game. The library's own rows name one for Steam games only: for the other stores it
/// is the one matched by name with the artwork, or the one the player chose.
fn steam_pages(app: &AppHandle, id: &str) -> Vec<u32> {
    let state = app.state::<crate::store::AppState>();
    let own = crate::find_game(&state, id).and_then(|game| game.steam_app_id);
    let matched = state.cache.lock().unwrap_or_else(|error| error.into_inner()).art.get(id).and_then(|art| art.steam_app_id);
    let chosen = state.user.lock().unwrap_or_else(|error| error.into_inner()).meta.get(id)
        .and_then(|meta| meta.association.as_ref()).and_then(|entry| entry.steam_id());
    let mut pages: Vec<u32> = [own, chosen, matched].into_iter().flatten().collect();
    pages.dedup();
    pages
}

fn said_by_pages(app: &AppHandle, id: &str, said: impl Fn(&serde_json::Value) -> Option<bool>) -> Option<bool> {
    let steam = steam_pages(app, id);
    let state = app.state::<crate::store::AppState>();
    let cache = state.cache.lock().unwrap_or_else(|error| error.into_inner());
    let pages = steam.iter().filter_map(|appid| cache.details.get(appid)).chain(cache.local_meta.get(id).map(|entry| &entry.page));
    said_online(pages.map(said))
}

/// One page that says so is enough.
fn said_online(pages: impl Iterator<Item = Option<bool>>) -> Option<bool> {
    pages.flatten().reduce(|one, other| one || other)
}

/// Games that only exist on their server and come without an anti-cheat next to their program.
fn always_online(program: &str) -> bool {
    const ONLINE: [&str; 10] = ["diablo iv.exe", "wow.exe", "wowclassic.exe", "ffxiv_dx11.exe", "eso64.exe", "gw2-64.exe",
        "warframe.x64.exe", "genshinimpact.exe", "starrail.exe", "zenlesszonezero.exe"];
    let program = program.to_ascii_lowercase();
    program.starts_with("pathofexile") || ONLINE.contains(&program.as_str())
}

/// Whether this is an emulator with a game in it.
pub(crate) fn emulated(app: &AppHandle, pid: u32) -> bool {
    crate::launcher::window_game_id(pid)
        .and_then(|id| crate::find_game(&app.state::<crate::store::AppState>(), &id))
        .is_some_and(|game| game.emulation_platform.is_some())
}

fn current(turn: u64) -> bool { TURN.load(Ordering::Acquire) == turn }

fn rest(pid: u32, birth: u64, turn: u64) -> Result<bool, i32> {
    let mut held = HELD.lock().unwrap_or_else(|e| e.into_inner());
    if !current(turn) { return Ok(false); }
    *held = Some((Still::new(pid, birth)?, Instant::now()));
    Ok(true)
}

fn watch(app: AppHandle, window: isize, pid: u32, birth: u64, turn: u64) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{SendMessageTimeoutW, SMTO_ABORTIFHUNG, WM_NULL};
    let give_up = |reason: &str| {
        crate::log::info(&format!("Control Center: game pid={pid} left running, {reason}"));
        let _ = WANTED.compare_exchange(pid, 0, Ordering::AcqRel, Ordering::Acquire);
    };
    let Some(exe) = crate::launcher::exe_of(pid) else { return give_up("its program cannot be read") };
    if let Some(name) = crate::setup_pad::anti_cheat(std::path::Path::new(&exe)) {
        return give_up(&format!("anti-cheat ({name})"));
    }
    let (udp, tcp) = sessions(pid);
    // An emulator keeps a socket open to look for other players: that is no session, and it stays still.
    let emulated = emulated(&app, pid);
    // The game first learns that it is behind: it pauses, stops its rumble and gives the screen back.
    let mut answer = 0;
    unsafe { SendMessageTimeoutW(window as HWND, WM_NULL, 0, 0, SMTO_ABORTIFHUNG, 250, &mut answer) };
    std::thread::sleep(Duration::from_millis(60));
    // A game that owns the screen gives it back from its own threads: it is stopped only once it has. Stopped before,
    // it would keep the screen, and the panel would never be seen.
    let waiting = Instant::now();
    let mut told = false;
    loop {
        use windows_sys::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN};
        let mut screen = 0;
        let known = unsafe { SHQueryUserNotificationState(&mut screen) } >= 0;
        if !current(turn) { return; }
        if !known || screen != QUNS_RUNNING_D3D_FULL_SCREEN { break; }
        if !told && waiting.elapsed() > Duration::from_millis(1500) {
            told = true;
            crate::log::info(&format!("Control Center: game pid={pid} still owns the screen, it rests as soon as it lets go"));
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    // The first time, the library in it has something to do before the game rests (in_game.rs).
    while current(turn) && crate::in_game::settling(pid) { std::thread::sleep(Duration::from_millis(50)); }
    if waiting.elapsed() > Duration::from_millis(300) { crate::log::info(&format!("Control Center: game pid={pid} let go of the screen after {} ms", waiting.elapsed().as_millis())); }
    let way = if state_change().is_some() { "handle" } else { "suspend" };
    match rest(pid, birth, turn) {
        Ok(true) => crate::log::info(&format!("Control Center: game pid={pid} at rest, way={way} udp={udp} tcp={tcp}")),
        Ok(false) => return,
        Err(code) => return give_up(&format!("Windows refused (0x{code:X})")),
    }
    let mut rested = Instant::now();
    let mut breaths = 0u32;
    let mut hush: Option<crate::launch_audio::Hush> = None;
    let mut answering = Answering::default();
    let mut in_front: Option<Instant> = None;
    while current(turn) {
        std::thread::sleep(Duration::from_millis(100));
        // The held game itself is what the player sees: Aster lost the front and did not get it back.
        if unsafe { windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow() } as isize == window {
            if in_front.get_or_insert_with(Instant::now).elapsed() >= STUCK {
                if current(turn) { release("it is in front again"); }
                return;
            }
        } else { in_front = None; }
        if answering.stuck(&app) {
            if current(turn) { release("Aster's window was waiting for it"); }
            return;
        }
        if !emulated && rested.elapsed() >= REST && PAD_AT_REST.load(Ordering::Relaxed) {
            let breath = if udp > 0 { BREATH } else { SHORT_BREATH };
            let again = breathe(pid, birth, turn, breath, &mut hush);
            breaths += 1;
            if breaths == 1 {
                crate::log::info(&format!("Control Center: the game breathes {} ms every 12 s, sound held down={}", breath.as_millis(), hush.is_some()));
            }
            match again {
                Ok(true) => rested = Instant::now(),
                Ok(false) => return,
                Err(code) => return give_up(&format!("Windows refused to stop it again (0x{code:X})")),
            }
        }
    }
}

/// Open UDP sockets and connections to other computers of a process.
fn sessions(pid: u32) -> (usize, usize) {
    use windows_sys::Win32::NetworkManagement::IpHelper::{GetExtendedTcpTable, GetExtendedUdpTable,
        MIB_TCPROW_OWNER_PID, MIB_UDPROW_OWNER_PID, TCP_TABLE_OWNER_PID_CONNECTIONS, UDP_TABLE_OWNER_PID};
    fn rows<T: Copy>(read: impl Fn(*mut std::ffi::c_void, &mut u32) -> u32) -> Vec<T> {
        let mut size = 0u32;
        read(std::ptr::null_mut(), &mut size);
        for _ in 0..3 {
            size = size.saturating_add(4096).min(8 << 20);
            let mut data = vec![0u32; size as usize / 4 + 1];
            if read(data.as_mut_ptr().cast(), &mut size) != 0 { continue; }
            let count = data[0] as usize;
            let room = (data.len() * 4 - 4) / std::mem::size_of::<T>();
            let first = unsafe { data.as_ptr().add(1) }.cast::<T>();
            return (0..count.min(room)).map(|index| unsafe { first.add(index).read_unaligned() }).collect();
        }
        Vec::new()
    }
    const IPV4: u32 = 2;
    let local = |address: u32| address.to_ne_bytes()[0] == 127;
    let udp = rows::<MIB_UDPROW_OWNER_PID>(|data, size| unsafe { GetExtendedUdpTable(data, size, 0, IPV4, UDP_TABLE_OWNER_PID, 0) });
    let tcp = rows::<MIB_TCPROW_OWNER_PID>(|data, size| unsafe { GetExtendedTcpTable(data, size, 0, IPV4, TCP_TABLE_OWNER_PID_CONNECTIONS, 0) });
    (udp.iter().filter(|row| row.dwOwningPid == pid && !local(row.dwLocalAddr)).count(),
        tcp.iter().filter(|row| row.dwOwningPid == pid && row.dwState == 5 && !local(row.dwRemoteAddr)).count())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_not_read_yet_is_not_an_offline_game() {
        assert_eq!(said_online([None, None].into_iter()), None);
        assert_eq!(said_online(std::iter::empty()), None);
        assert_eq!(said_online([None, Some(false)].into_iter()), Some(false));
        assert_eq!(said_online([Some(false), Some(true), None].into_iter()), Some(true));
    }

    #[test]
    fn a_game_under_the_assistant_goes_on_only_with_the_buttons_up() {
        let start = Instant::now();
        let at = |ms: u64| start + Duration::from_millis(ms);
        let (down, up) = (Duration::from_millis(5), Duration::from_millis(400));
        // Home alone never waits for the buttons: the panel is about to open.
        assert!(!voice_over(Voice::Home(at(600)), at(599), up));
        assert!(voice_over(Voice::Home(at(600)), at(600), down));
        assert!(!voice_over(Voice::Talk, at(60_000), up));
        for reason in [Voice::Chord(at(900)), Voice::Leaving(at(900))] {
            assert!(!voice_over(reason, at(899), up));
            assert!(!voice_over(reason, at(1000), down));
            assert!(voice_over(reason, at(1000), up));
            // A button that never comes up does not hold the game for ever.
            assert!(voice_over(reason, at(3900), down));
        }
    }

    #[test]
    fn a_note_left_behind_names_one_process_at_one_time() {
        assert_eq!(left_behind("4120 133790000000000000\n"), Some((4120, 133790000000000000)));
        assert_eq!(left_behind("4120"), None);
        assert_eq!(left_behind("x 1"), None);
    }

    #[test]
    fn a_request_for_a_panel_that_left_is_not_current() {
        let turn = TURN.fetch_add(1, Ordering::AcqRel) + 1;
        assert!(current(turn));
        assert!(release("test").is_none());
        assert!(!current(turn));
    }
}
