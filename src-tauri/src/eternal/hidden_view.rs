//! Core 4.1.0 (his 4.0.1 tour, item 27: Core stopped answering for 2 to 6.3 s, 13 times in 45 minutes, often 90 s apart).
//!
//! Windows makes a WebView2 page on the thread that owns Core's windows, and that thread waits until the browser answers.
//! It can't be made anywhere else, so what counts is how often and when. What made them was the friends list: the monitor asks
//! every 30 s for a list that is good for 60, so every 90 s Steam's community page and then its store page were each made in a
//! hidden window and thrown away again, and each time the browser of Steam's profile ended and started from nothing. Now:
//! - one hidden Steam page is made once and kept, and each read only sends it to another address ([`super::steam_reader`]);
//! - a hidden page is made one at a time ([`turn`]), and never while he's moving: it waits for a still moment first;
//! - while one is made the watch knows its name ([`making`]), so a hold in the log says which page it was.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

static START: OnceLock<Instant> = OnceLock::new();
fn now_ms() -> u64 { START.get_or_init(Instant::now).elapsed().as_millis() as u64 + 1 }

/// When a controller last did something in Core (0: not yet), from guide.rs's reading of the pads.
static PAD: AtomicU64 = AtomicU64::new(0);

/// A stick or trigger past this is being moved (its rest wanders well below).
const AXIS: u16 = 12_000;
/// guide.rs, each frame a pad is read for Core (never while a game has it): a button held or a stick pushed is moving.
pub(crate) fn pad_seen(buttons: u32, axes: &[i16]) {
    if buttons != 0 || axes.iter().any(|axis| axis.unsigned_abs() > AXIS) { PAD.store(now_ms(), Ordering::Release); }
}

/// How long the keyboard and the mouse have been still.
#[cfg(windows)]
fn desk_quiet_ms() -> Option<u64> {
    use windows_sys::Win32::System::SystemInformation::GetTickCount;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    let mut last = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    (unsafe { GetLastInputInfo(&mut last) } != 0).then(|| u64::from(unsafe { GetTickCount() }.wrapping_sub(last.dwTime)))
}
#[cfg(not(windows))]
fn desk_quiet_ms() -> Option<u64> { None }

/// He has let go for this long: a page may be made.
pub(crate) const STILL_MS: u64 = 1_200;
/// A page waits at most this long for a still moment; then it's made anyway, and the log says so.
pub(crate) const WAIT: Duration = Duration::from_secs(60);

/// Pure: whether he's still, from how long ago the pad and the desk last moved (None: never, or not known).
pub(crate) fn still(pad: Option<u64>, desk: Option<u64>) -> bool {
    pad.is_none_or(|ms| ms >= STILL_MS) && desk.is_none_or(|ms| ms >= STILL_MS)
}

fn still_now() -> bool {
    let pad = PAD.load(Ordering::Acquire);
    still((pad != 0).then(|| now_ms().saturating_sub(pad)), desk_quiet_ms())
}

static ONE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static MAKING: Mutex<Option<(&'static str, Instant)>> = Mutex::new(None);

/// What page is being made now, for the watch's line.
pub(crate) fn being_made() -> Option<&'static str> { MAKING.try_lock().ok().and_then(|made| made.map(|(name, _)| name)) }

/// A page is being made from here until this is dropped. Named in plain words: "Steam's hidden page".
pub(crate) struct Making(&'static str);
pub(crate) fn making(name: &'static str) -> Making {
    if let Ok(mut made) = MAKING.lock() { *made = Some((name, Instant::now())); }
    Making(name)
}
impl Drop for Making {
    fn drop(&mut self) {
        let Ok(mut made) = MAKING.lock() else { return };
        // Another page began meanwhile: its own guard clears it.
        let Some((name, began)) = *made else { return };
        if name != self.0 { return; }
        *made = None;
        drop(made);
        crate::log::info(&format!("[core:watch] {name} took {} ms to make", began.elapsed().as_millis()));
    }
}

/// One hidden page's turn: made alone, and (unless a page on screen waits for it) only once he's still.
pub(crate) struct Turn { _making: Making, _one: tokio::sync::MutexGuard<'static, ()> }
/// `urgent` is asked all along: a page on screen can come to wait while a background read holds out for a still moment. The
/// moment is waited for before the turn is taken, so nobody else stands behind it.
pub(crate) async fn turn(name: &'static str, urgent: impl Fn() -> bool) -> Turn {
    let began = Instant::now();
    loop {
        while !urgent() && !still_now() && began.elapsed() < WAIT { tokio::time::sleep(Duration::from_millis(150)).await; }
        let late = began.elapsed() >= WAIT;
        let one = ONE.lock().await;
        if !late && !urgent() && !still_now() { continue; }
        if late { crate::log::info(&format!("[core:watch] {name}: no still moment in {} s, made now", WAIT.as_secs())); }
        return Turn { _making: making(name), _one: one };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_waits_until_he_has_let_go() {
        assert!(still(None, None), "no pad and no desk known: nothing to wait for");
        assert!(!still(Some(0), None));
        assert!(!still(Some(STILL_MS - 1), Some(60_000)));
        assert!(!still(Some(60_000), Some(40)), "the mouse counts too");
        assert!(still(Some(STILL_MS), Some(STILL_MS)));
    }

    #[test]
    fn a_resting_stick_is_still_and_a_push_is_not() {
        PAD.store(0, Ordering::Release);
        pad_seen(0, &[900, -1_400, 0, 0, 0, 0]);
        assert_eq!(PAD.load(Ordering::Acquire), 0);
        pad_seen(0, &[0, -20_000, 0, 0, 0, 0]);
        assert_ne!(PAD.load(Ordering::Acquire), 0);
        PAD.store(0, Ordering::Release);
        pad_seen(0, &[i16::MIN; 6]);
        assert_ne!(PAD.load(Ordering::Acquire), 0);
    }

    #[test]
    fn the_page_being_made_has_a_name_while_it_is() {
        let one = making("Steam's hidden page");
        assert_eq!(being_made(), Some("Steam's hidden page"));
        drop(one);
        assert_eq!(being_made(), None);
    }
}
