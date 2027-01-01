// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! The open games rest from right before the PC sleeps or hibernates until the player is back at it.
//!
//! Around a sleep the graphics card, the sound and the pads leave and come back one after the other, and the PC can
//! be awake for a while on its lock screen or with nobody there. A game that ran meanwhile would lose its pad, or go
//! on being played by no one. So it stops as Windows says it is about to sleep, and goes on once the screen is lit
//! and unlocked, with the pad, the sound and the screen it had, and it is in front again.
//!
//! - It rests as it does under the Control Center (panel_hold.rs): on Windows 11 it goes on by itself if Aster ends,
//!   on Windows 10 the next Aster wakes it.
//! - Awake for long on the lock screen, it breathes as it does there: some engines end a game stopped for too long.
//! - A game with an anti-cheat, one played online, and one Aster is told to leave alone are never touched.
//! - A sleep Windows announced and never made does not leave a game still.
//! - A PC that wakes by itself with nobody there goes back to rest: many games ask Windows to keep it awake, and it
//!   would stay on until the player is back.

use std::{sync::{atomic::{AtomicU64, Ordering}, mpsc, Mutex}, time::{Duration, Instant}};
use tauri::AppHandle;
use crate::{audio_devices::GameProcess, launch_audio::Hush, panel_hold::Still};

/// Windows waits up to two seconds for a program here, and Aster has more to do in them.
const BEFORE_SLEEP: Duration = Duration::from_millis(600);
const LOOK: Duration = Duration::from_millis(100);
/// How long the screen is lit and unlocked before the game goes on, and how long the pad is waited for.
const SETTLED: Duration = Duration::from_millis(1500);
const PAD_BACK: Duration = Duration::from_secs(4);
/// The same for the sound and the screen: a television gives them back seconds after the PC.
const ALL_BACK: Duration = Duration::from_secs(6);
/// Awake for this long with nobody there, the PC goes back to rest.
const ALONE: Duration = Duration::from_secs(300);
/// How long the game that was in front is given to be there again.
const IN_FRONT: Duration = Duration::from_secs(5);
/// Looks made with the sleep announced and the PC still awake: a minute of them.
const NEVER_SLEPT: u32 = 600;
const REST: Duration = Duration::from_secs(12);
const BREATH: Duration = Duration::from_millis(150);

/// A game kept here is at rest, but for the moment of a breath.
struct Resting { game: GameProcess, still: Option<Still>, emulated: bool }
static HELD: Mutex<Vec<Resting>> = Mutex::new(Vec::new());
/// Counts the rests: what an earlier one was still waiting to do is dropped.
static TURN: AtomicU64 = AtomicU64::new(0);
/// The game that was in front at the sleep, until it is there again. Kept over the sleeps nobody interrupted.
static FRONT: Mutex<Option<(isize, GameProcess)>> = Mutex::new(None);

/// What the game had before the sleep and counts on finding.
struct Before { pad: bool, sound: Option<String>, screen: Option<[i32; 4]> }
impl Before {
    fn sound_back(&self) -> bool { self.sound.as_deref().is_none_or(crate::audio_devices::output_is) }
    fn screen_back(&self) -> bool { self.screen.is_none_or(crate::display_modes::has_screen) }
}

pub(crate) fn active() -> bool { !HELD.lock().unwrap_or_else(|e| e.into_inner()).is_empty() }
pub(crate) fn holds(pid: u32) -> bool { HELD.lock().unwrap_or_else(|e| e.into_inner()).iter().any(|held| held.game.pid == pid) }
fn current(turn: u64) -> bool { TURN.load(Ordering::Acquire) == turn }

/// Lets every game go. Whoever asks for it takes care of what is in front.
pub(crate) fn release(why: &str) {
    FRONT.lock().unwrap_or_else(|e| e.into_inner()).take();
    let games = {
        let mut held = HELD.lock().unwrap_or_else(|e| e.into_inner());
        TURN.fetch_add(1, Ordering::AcqRel);
        // However the rest ends, it was not time played.
        if !held.is_empty() { crate::system::rested_since_wake(); }
        std::mem::take(&mut *held)
    };
    for Resting { game, still, .. } in games {
        drop(still);
        crate::log::info(&format!("power: game pid={} goes on ({why})", game.pid));
    }
}

/// Called while Windows waits to put the PC to sleep: what takes too long is left behind.
pub(crate) fn before_sleep(app: &AppHandle) {
    // Back to sleep with nobody having come: the games are still at rest.
    if active() { return; }
    let turn = TURN.fetch_add(1, Ordering::AcqRel) + 1;
    let (app, (done, ready)) = (app.clone(), mpsc::channel());
    let started = std::thread::Builder::new().name("sleep-rest".into()).spawn(move || {
        let front = {
            let mut kept = FRONT.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(now) = crate::launcher::game_in_front() { *kept = Some(now); }
            *kept
        };
        let before = Before { pad: crate::guide::gamepad_connected(), sound: crate::audio_devices::output_in_use(),
            screen: front.and_then(|(window, _)| crate::display_modes::screen_of(window)) };
        rest_games(&app, turn);
        let _ = done.send(());
        if active() { watch(turn, &before); }
        // Left as it was for the sleep, it can still have lost its place.
        else if front.is_some() { wait_for_the_player(turn); }
    });
    if started.is_ok() { let _ = ready.recv_timeout(BEFORE_SLEEP); }
}

/// Asked for from Aster, the sleep can wait a moment: what tells which games may rest is read now, and Windows has it
/// at hand when there is no time left.
pub(crate) fn look_ahead(app: &AppHandle) {
    // At rest already: nothing is left to read.
    if active() { return; }
    let (app, (done, ready)) = (app.clone(), mpsc::channel());
    let started = std::thread::Builder::new().name("sleep-look".into()).spawn(move || {
        for game in crate::launcher::open_game_processes() {
            if let Some(exe) = crate::launcher::exe_of(game.pid) { crate::setup_pad::anti_cheat(std::path::Path::new(&exe)); }
            crate::panel_hold::left_running(&app, game.pid);
            crate::panel_hold::emulated(&app, game.pid);
        }
        let _ = done.send(());
    });
    if started.is_ok() { let _ = ready.recv_timeout(Duration::from_secs(2)); }
}

fn wait_for_the_player(turn: u64) {
    let (mut announced, mut lit) = (0, None::<Instant>);
    loop {
        std::thread::sleep(LOOK);
        if !current(turn) { return; }
        if crate::system::going_to_sleep() {
            (lit, announced) = (None, announced + 1);
            if announced >= NEVER_SLEPT && crate::system::screen_lit() { return forget_front(turn); }
            continue;
        }
        announced = 0;
        if !crate::system::attended() { lit = None; continue; }
        if lit.get_or_insert_with(Instant::now).elapsed() < SETTLED { continue; }
        return put_in_front(turn);
    }
}

fn forget_front(turn: u64) {
    let mut front = FRONT.lock().unwrap_or_else(|e| e.into_inner());
    if current(turn) { front.take(); }
}

/// After a wake Windows can leave the desktop, or nothing, in front of the game. Another program, or the player gone
/// elsewhere, stays where it is. Interrupted by another sleep, it is still to be done.
fn put_in_front(turn: u64) {
    let Some((window, game)) = *FRONT.lock().unwrap_or_else(|e| e.into_inner()) else { return };
    let since = Instant::now();
    while since.elapsed() < IN_FRONT {
        std::thread::sleep(LOOK);
        if !current(turn) || crate::system::going_to_sleep() { return; }
        match crate::launcher::give_front_back(window, game) {
            None => return forget_front(turn),
            Some(true) => {
                crate::log::info(&format!("power: game pid={} is in front again", game.pid));
                return forget_front(turn);
            }
            Some(false) => {}
        }
    }
    crate::log::info(&format!("power: game pid={} did not come back in front", game.pid));
    forget_front(turn);
}

/// Stopped while it owns the screen, a game would keep it, and the lock screen would never be seen.
fn screen_owned() -> bool {
    use windows_sys::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN};
    let mut screen = 0;
    unsafe { SHQueryUserNotificationState(&mut screen) >= 0 && screen == QUNS_RUNNING_D3D_FULL_SCREEN }
}

fn rest_games(app: &AppHandle, turn: u64) {
    for game in crate::launcher::open_game_processes() {
        if crate::panel_hold::holds(game.pid) { continue; }
        if !crate::eternal::aster_guards::may_rest_for_sleep(game.pid) { continue; } // Core 4.1.0: Quick Resume holds it
        let left = |reason: &str| crate::log::info(&format!("power: game pid={} is left as it is, {reason}", game.pid));
        let Some(exe) = crate::launcher::exe_of(game.pid) else { left("its program cannot be read"); continue };
        if let Some(name) = crate::setup_pad::anti_cheat(std::path::Path::new(&exe)) { left(&format!("anti-cheat ({name})")); continue; }
        if let Some(reason) = crate::panel_hold::left_running(app, game.pid) { left(reason); continue; }
        if crate::in_game::settling(game.pid) { left("it is leaving the screen"); continue; }
        let emulated = crate::panel_hold::emulated(app, game.pid);
        let mut held = HELD.lock().unwrap_or_else(|e| e.into_inner());
        // Reading its folder can take longer than Windows waits: once awake again there is nothing left to do.
        if !current(turn) || !crate::system::going_to_sleep() { return; }
        if !crate::panel_hold::room(held.len()) { left("another one rests already"); continue; }
        // Asked last: one that has just come back from the Control Center may be taking the screen now.
        if screen_owned() { left("the screen is a game's own"); continue; }
        match Still::new(game.pid, game.created) {
            Ok(still) => {
                held.push(Resting { game, still: Some(still), emulated });
                crate::log::info(&format!("power: game pid={} at rest for the sleep", game.pid));
            }
            Err(code) => left(&format!("Windows refused (0x{code:X})")),
        }
    }
}

fn watch(turn: u64, before: &Before) {
    let (mut announced, mut lit, mut rested) = (0, None::<Instant>, None::<Instant>);
    // The wake the PC was already sent back to rest for.
    let mut asked = None::<Instant>;
    // The sound and the screen as last seen, and whether the game was in front again by itself.
    let (seen, mut there) = (std::cell::Cell::new((false, false)), false);
    let mut hushes = Vec::new();
    loop {
        std::thread::sleep(LOOK);
        if !current(turn) { return; }
        if screen_owned() { return release("it took the screen for itself"); }
        if crate::system::going_to_sleep() {
            (lit, rested, there) = (None, None, false);
            announced += 1;
            // With the screen off the PC may well be asleep in its own way, and this still going round.
            if announced < NEVER_SLEPT || !crate::system::screen_lit() { continue; }
            return release("the PC did not go to sleep");
        }
        announced = 0;
        if crate::system::attended() {
            let lit = lit.get_or_insert_with(Instant::now).elapsed();
            let pad = !before.pad || crate::guide::gamepad_connected();
            let front = *FRONT.lock().unwrap_or_else(|e| e.into_inner());
            // In front again on its own screen: gone from there after that, it was the player. Lost with the screen or
            // behind the lock, it was not.
            there = before.screen_back() && (there || front.is_some_and(|(_, game)| crate::launcher::game_in_front().is_some_and(|(_, now)| now == game)));
            if goes_on(lit, pad, || { seen.set((before.sound_back(), before.screen_back())); seen.get().0 && seen.get().1 }) {
                // Asleep again in the meantime: let go now, the game would run into it.
                if !current(turn) || crate::system::going_to_sleep() { continue; }
                release("the player is back");
                crate::log::info(&format!("power: the player is back, {} ms after the screen, pad={pad} sound={} screen={}",
                    lit.as_millis(), seen.get().0, seen.get().1));
                if there { return; }
                {
                    let mut kept = FRONT.lock().unwrap_or_else(|e| e.into_inner());
                    if !current(turn + 1) { return; }
                    *kept = front;
                }
                return put_in_front(turn + 1);
            }
        } else { (lit, there) = (None, false); }
        if let Some(woke) = crate::system::nobody_came().filter(|woke| woke.elapsed() >= ALONE && asked != Some(*woke)) {
            // A paused download waits for the player, and an emulator's update is a download too.
            if crate::install::active().iter().all(|row| row.state == "paused") && !crate::emulator_portable::updating() {
                asked = Some(woke);
                crate::system::rest_again();
            }
        }
        if rested.get_or_insert_with(Instant::now).elapsed() >= REST {
            breathe(turn, &mut hushes);
            rested = None;
        }
    }
}

/// A moment for the games of a PC that is awake, with nobody at it and their sound held down.
fn breathe(turn: u64, hushes: &mut Vec<(GameProcess, Hush)>) {
    let games: Vec<GameProcess> = HELD.lock().unwrap_or_else(|e| e.into_inner()).iter().filter(|held| !held.emulated).map(|held| held.game).collect();
    for game in games {
        hushes.retain(|(_, hush)| !hush.lost());
        if !hushes.iter().any(|(own, _)| *own == game) { hushes.extend(Hush::open(game.pid, game.created).map(|hush| (game, hush))); }
        let quiet = hushes.iter_mut().find(|(own, _)| *own == game).and_then(|(_, hush)| hush.down());
        let set = |rest: bool| {
            let mut all = HELD.lock().unwrap_or_else(|e| e.into_inner());
            if !current(turn) { return; }
            let Some(at) = all.iter().position(|held| held.game == game) else { return };
            all[at].still = None;
            if !rest { return; }
            match Still::new(game.pid, game.created) {
                Ok(still) => all[at].still = Some(still),
                Err(_) => {
                    // The last one: with nobody left at rest, its time would never be told.
                    if all.len() == 1 { crate::system::rested_since_wake(); }
                    all.remove(at);
                    crate::log::info(&format!("power: game pid={} is not at rest any more", game.pid));
                }
            }
        };
        set(false);
        std::thread::sleep(BREATH);
        set(true);
        drop(quiet);
    }
}

/// A pad that needs a press to come back does not keep the game still for long, nor do headphones left in a drawer.
fn goes_on(lit: Duration, pad: bool, all: impl Fn() -> bool) -> bool {
    lit >= ALL_BACK || (lit >= SETTLED && pad || lit >= PAD_BACK) && all()
}

#[test]
fn the_game_goes_on_with_its_pad_or_shortly_after() {
    assert!(!goes_on(Duration::from_millis(200), true, || true));
    assert!(goes_on(SETTLED, true, || true));
    assert!(!goes_on(SETTLED, false, || true));
    assert!(goes_on(PAD_BACK, false, || true));
    // The sound or the screen still away.
    assert!(!goes_on(PAD_BACK, true, || false));
    assert!(goes_on(ALL_BACK, false, || false));
}
