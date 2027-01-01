// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! Andrea, 30 Dec: «vorrei gli stessi identici effetti che in questo momento sono solo sul DualSense applicati anche lì».
//!
//! The motors in the grips of the 2026 Steam Controller take a wave, as the coils of a DualSense do: report 0x86
//! starts and stops the stream, report 0x88 carries 31 mu-law samples for each grip. So a tap here is the very wave
//! the DualSense plays (pad_haptics.rs), at this pad's own rate. The vibration of a game goes out as report 0x80,
//! the way SDL sends it: the pad is a virtual one for SDL, which has no motors.
//!
//! All of it is written by a thread of its own through a second handle: a slow write never holds back the reading.
use std::ffi::{c_char, c_int, c_void, CString};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::{Mutex, MutexGuard, OnceLock, TryLockError};
use std::time::{Duration, Instant};

const REPORT: usize = 64;
/// Samples for each grip in one report.
const SAMPLES: usize = 31;
/// The rate of the wave as pad_haptics.rs draws it.
const DRAWN: f32 = 3000.0;
/// These motors are small: what is full scale on the DualSense stays under it here. 30 Dec: tried on the real pad, the
/// taps in Aster go down by 20% (it was 0.8).
const STRENGTH: f32 = 0.64;
/// Silent reports sent ahead, so that a report a little late leaves no hole in the wave.
const AHEAD: usize = 2;
/// A stream that has just started may lose the first tap: it stays open, silent, for this long after the last one.
const KEEP: Duration = Duration::from_secs(10);
const RETRY: Duration = Duration::from_secs(3);
/// The pad stops a vibration by itself after about 50 ms.
const RENEW: Duration = Duration::from_millis(25);
/// A game that stops asking does not leave the pad vibrating.
const LONGEST: Duration = Duration::from_secs(3);
const BLUETOOTH: u16 = 0x1303;

type Handle = *mut c_void;
type Open = unsafe extern "C" fn(*const c_char) -> Handle;
type Write = unsafe extern "C" fn(Handle, *const u8, usize) -> c_int;
type Close = unsafe extern "C" fn(Handle);

#[derive(Clone, Copy)]
struct Hid { open: Open, write: Write, close: Close }

#[derive(Clone, PartialEq)]
struct Pad { id: u32, path: CString, product: u16 }

enum Order { Tap(Pad, u8), Rumble(Pad, [u16; 2]) }

static HID: OnceLock<Hid> = OnceLock::new();
static PADS: Mutex<Vec<Pad>> = Mutex::new(Vec::new());
static ORDERS: OnceLock<Sender<Order>> = OnceLock::new();
/// The last charge each pad told, by its path: SDL has none for a pad that Aster attaches by itself.
static POWER: Mutex<Vec<(Vec<u8>, (i32, i32))>> = Mutex::new(Vec::new());
/// A game or another program is in front: the motors go back to it as soon as the wave is over.
static ELSEWHERE: AtomicBool = AtomicBool::new(false);
/// Aster is closing.
static CLOSING: AtomicBool = AtomicBool::new(false);
static STREAMING: AtomicBool = AtomicBool::new(false);
/// One report at a time: the pad's settings (steam_controller.rs) and its motors are written by different threads.
static WIRE: Mutex<()> = Mutex::new(());
/// The stream of a wave is open.
static PLAYING: AtomicBool = AtomicBool::new(false);
/// When the pad last took the setting that keeps its own keyboard and mouse off; 0 when it is not Aster's.
static QUIETED: AtomicU64 = AtomicU64::new(0);
/// The setting is due while the stream is open: the stream makes room for it at the first silence.
const REST: Duration = Duration::from_millis(1200);

/// The pad, for one write.
pub(crate) fn wire() -> MutexGuard<'static, ()> { WIRE.lock().unwrap_or_else(|e| e.into_inner()) }

/// The same for who cannot wait.
pub(crate) fn free_wire() -> Option<MutexGuard<'static, ()>> {
    match WIRE.try_lock() {
        Ok(wire) => Some(wire),
        Err(TryLockError::Poisoned(wire)) => Some(wire.into_inner()),
        Err(TryLockError::WouldBlock) => None,
    }
}

/// Words heard from the pad's own keyboard and mouse (person_input.rs): how many, never which.
static OWN_KEYS: AtomicU32 = AtomicU32::new(0);
pub(crate) fn heard_own_keys() { OWN_KEYS.fetch_add(1, Ordering::AcqRel); }
pub(crate) fn own_keys() -> u32 { OWN_KEYS.load(Ordering::Acquire) }

/// The setting did not hold: an open stream closes for it as soon as it is silent.
static MAKE_ROOM: AtomicBool = AtomicBool::new(false);
pub(crate) fn make_room() { MAKE_ROOM.store(true, Ordering::Release); }

pub(crate) fn playing() -> bool { PLAYING.load(Ordering::Acquire) }

pub(crate) fn quieted(at: Option<Instant>) {
    QUIETED.store(at.map_or(0, |at| crate::guide::uptime_ms().saturating_sub(at.elapsed().as_millis() as u64).max(1)), Ordering::Release);
}

fn setting_due(now: u64, quieted: u64) -> bool { quieted != 0 && now.saturating_sub(quieted) >= REST.as_millis() as u64 }

pub(crate) fn start(open: Open, write: Write, close: Close) { let _ = HID.set(Hid { open, write, close }); }

/// A pad Aster reads (steam_controller.rs), under the number SDL gave it.
pub(crate) fn here(id: u32, path: &[u8], product: u16) {
    let Ok(path) = CString::new(path) else { return };
    let mut pads = PADS.lock().unwrap_or_else(|e| e.into_inner());
    pads.retain(|pad| pad.id != id);
    pads.push(Pad { id, path, product });
}

pub(crate) fn gone(id: u32) {
    let left = pad(id);
    PADS.lock().unwrap_or_else(|e| e.into_inner()).retain(|pad| pad.id != id);
    if let Some(left) = left { POWER.lock().unwrap_or_else(|e| e.into_inner()).retain(|(path, _)| path.as_slice() != left.path.as_bytes()); }
}

/// Where this pad is connected: the same when it comes back, while its number is a new one each time.
pub(crate) fn place(id: u32) -> Option<String> { pad(id).map(|pad| pad.path.to_string_lossy().into_owned()) }

/// The path and the product of each pad that Aster reads now.
pub(crate) fn connected() -> Vec<(String, u16)> {
    PADS.lock().unwrap_or_else(|e| e.into_inner()).iter().map(|pad| (pad.path.to_string_lossy().into_owned(), pad.product)).collect()
}

/// A report of the pad, of any kind: the one with the charge is kept. It can come before the pad is attached.
pub(crate) fn heard(path: &[u8], report: &[u8]) {
    let Some(charge) = charge(report) else { return };
    let mut known = POWER.lock().unwrap_or_else(|e| e.into_inner());
    known.retain(|(pad, _)| pad.as_slice() != path);
    known.push((path.to_vec(), charge));
}

/// The charge as SDL tells it for the other pads: its power state, and the percentage or -1.
pub(crate) fn power(id: u32) -> Option<(i32, i32)> {
    let pad = pad(id)?;
    POWER.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|(path, _)| path.as_slice() == pad.path.as_bytes()).map(|(_, charge)| *charge)
}

/// The battery report (SDL_hidapi_steam_triton.c): 0x43, the state of the charge, the percentage, then voltages.
fn charge(report: &[u8]) -> Option<(i32, i32)> {
    if report.len() < 15 || report[0] != 0x43 || report[2] > 100 { return None; }
    match report[1] {
        1 => Some((1, i32::from(report[2]))),
        2 => Some((3, i32::from(report[2]))),
        // Full, whatever the last percentage says.
        4 => Some((4, -1)),
        _ => None,
    }
}

pub(crate) fn elsewhere(on: bool) { ELSEWHERE.store(on, Ordering::Release); }

/// Never leaves the pad waiting for a wave: a game started afterwards needs its motors.
pub(crate) fn leave() {
    CLOSING.store(true, Ordering::Release);
    let until = Instant::now() + Duration::from_millis(150);
    while STREAMING.load(Ordering::Acquire) && Instant::now() < until { std::thread::sleep(Duration::from_millis(5)); }
}

fn pad(id: u32) -> Option<Pad> { PADS.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|pad| pad.id == id).cloned() }

fn send(order: Order) -> bool {
    let Some(hid) = HID.get().copied() else { return false };
    ORDERS.get_or_init(|| {
        let (sender, orders) = channel();
        let _ = std::thread::Builder::new().name("steam-controller-haptics".into()).spawn(move || run(hid, orders));
        sender
    }).send(order).is_ok()
}

/// The same cues as `pad_haptics::tap`, on this pad only. False when it is not a Steam Controller Aster reads.
pub(crate) fn tap(id: u32, cue: u8) -> bool { pad(id).is_some_and(|pad| send(Order::Tap(pad, cue))) }

/// The vibration of a game: the large motor on the left, the small one on the right.
pub(crate) fn rumble(id: u32, low: u16, high: u16) -> bool { pad(id).is_some_and(|pad| send(Order::Rumble(pad, [low, high]))) }

/// The pad, open for writing.
struct Line { hid: Hid, handle: Handle }

impl Line {
    fn open(hid: Hid, pad: &Pad) -> Option<Self> {
        let handle = unsafe { (hid.open)(pad.path.as_ptr()) };
        (!handle.is_null()).then_some(Self { hid, handle })
    }
    fn write(&self, report: &[u8]) -> Result<(), ()> {
        let _wire = wire();
        if unsafe { (self.hid.write)(self.handle, report.as_ptr(), report.len()) } < 0 { Err(()) } else { Ok(()) }
    }
}
impl Drop for Line { fn drop(&mut self) { unsafe { (self.hid.close)(self.handle) } } }

/// The stream's format and its rate: Bluetooth carries half as much.
fn rate(product: u16) -> (u8, u32) { if product == BLUETOOTH { (9, 4000) } else { (8, 8000) } }

fn stream_on(format: u8) -> [u8; REPORT] {
    let mut report = [0; REPORT];
    report[..4].copy_from_slice(&[0x86, 2, 2, format]);
    report
}
fn stream_off() -> [u8; REPORT] {
    let mut report = [0; REPORT];
    report[..3].copy_from_slice(&[0x86, 1, 2]);
    report
}

/// G.711 mu-law, 8 bits a sample; silence is 0xFF.
fn mu_law(value: f32) -> u8 {
    let sample = (value.clamp(-1.0, 1.0) * 32_635.0) as i32;
    let sign = if sample < 0 { 0x80 } else { 0 };
    let size = sample.unsigned_abs() + 132;
    let exponent = 24 - size.leading_zeros();
    !(sign | (exponent << 4) as u8 | (size >> (exponent + 3) & 15) as u8)
}

/// The wave of pad_haptics.rs at this pad's rate, left and right.
fn encoded(wave: &[i8], hz: u32) -> Vec<[u8; 2]> {
    let step = DRAWN / hz as f32;
    let all = ((wave.len() / 2) as f32 / step) as usize;
    (0..all).map(|index| {
        let place = index as f32 * step;
        let (first, part) = (place as usize, place.fract());
        [0, 1].map(|side| {
            let value = |slot: usize| wave.get(slot * 2 + side).map_or(0.0, |value| f32::from(*value) / 127.0);
            mu_law((value(first) * (1.0 - part) + value(first + 1) * part) * STRENGTH)
        })
    }).collect()
}

/// The next 31 samples of each grip, silence after the end.
fn push(wave: &[[u8; 2]], at: usize) -> [u8; REPORT] {
    let mut report = [0xff; REPORT];
    (report[0], report[1]) = (0x88, SAMPLES as u8);
    for (index, [left, right]) in wave.iter().skip(at).take(SAMPLES).enumerate() {
        report[2 + index] = *left;
        report[2 + SAMPLES + index] = *right;
    }
    report
}

/// SDL's own vibration report (SDL_hidapi_steam_triton.c).
fn vibration([low, high]: [u16; 2]) -> [u8; 10] {
    let (low, high) = (low.to_le_bytes(), high.to_le_bytes());
    [0x80, 0, 0, 0, low[0], low[1], 0, high[0], high[1], 0]
}

/// Where the wave ends and only silence is left.
fn sounding(wave: &[[u8; 2]]) -> usize { wave.iter().rposition(|sample| *sample != [0xff; 2]).map_or(0, |last| last + 1) }

/// 30 Dec: with Steam closed, after a while in Aster, presses came twice, from the keyboard that the pad is by itself.
/// Whether it takes the setting against it while a wave has the pad is not known, so the stream closes for that moment.
fn rest(line: &Line, format: u8, step: Duration) -> Result<(), ()> {
    for _ in 0..AHEAD { line.write(&push(&[], 0))?; }
    std::thread::sleep(step * AHEAD as u32);
    line.write(&stream_off())?;
    // The end of a stream is answered with the setting (steam_controller.rs).
    let before = QUIETED.load(Ordering::Acquire);
    PLAYING.store(false, Ordering::Release);
    let until = Instant::now() + Duration::from_millis(60);
    while before != 0 && QUIETED.load(Ordering::Acquire) == before && Instant::now() < until
        && !CLOSING.load(Ordering::Acquire) { std::thread::sleep(Duration::from_millis(2)); }
    PLAYING.store(true, Ordering::Release);
    std::thread::sleep(Duration::from_millis(5));
    line.write(&stream_on(format))?;
    std::thread::sleep(Duration::from_millis(5));
    for _ in 0..AHEAD { line.write(&push(&[], 0))?; }
    Ok(())
}

/// Plays one tap and the ones that follow it. What has to be done next, if the pad or the kind of order changed.
fn play(line: &Line, pad: &Pad, cue: u8, orders: &Receiver<Order>) -> Result<Option<Order>, ()> {
    let (format, hz) = rate(pad.product);
    PLAYING.store(true, Ordering::Release);
    MAKE_ROOM.store(false, Ordering::Release);
    // A stream left open, by an Aster that was ended for example, refuses to be started again.
    line.write(&stream_off())?;
    std::thread::sleep(Duration::from_millis(5));
    line.write(&stream_on(format))?;
    std::thread::sleep(Duration::from_millis(5));
    let step = Duration::from_micros(SAMPLES as u64 * 1_000_000 / u64::from(hz));
    let (mut wave, mut at, mut last) = (encoded(&crate::pad_haptics::wave(cue), hz), 0, Instant::now());
    for _ in 0..AHEAD { line.write(&push(&[], 0))?; }
    let mut due = Instant::now();
    let (mut end, mut rested) = (sounding(&wave), None::<Instant>);
    let next = loop {
        line.write(&push(&wave, at))?;
        at += SAMPLES;
        due += step;
        let now = Instant::now();
        // A stall is not made up for with a run of late reports.
        if now > due + Duration::from_millis(30) { due = now; }
        std::thread::sleep(due.saturating_duration_since(now));
        if CLOSING.load(Ordering::Acquire) { break None; }
        // A newer move replaces the tap being played, as the sound does.
        match orders.try_iter().last() {
            Some(Order::Tap(next, cue)) if next == *pad => {
                (wave, at, last) = (encoded(&crate::pad_haptics::wave(cue), hz), 0, Instant::now());
                end = sounding(&wave);
            }
            Some(other) => break Some(other),
            None => {}
        }
        if at >= wave.len() && (last.elapsed() >= KEEP || ELSEWHERE.load(Ordering::Acquire)) { break None; }
        // Never in the middle of a tap, and not over and over with a pad that refuses it.
        if at >= end && (MAKE_ROOM.swap(false, Ordering::AcqRel) || rested.is_none_or(|at| at.elapsed() >= REST)
            && setting_due(crate::guide::uptime_ms(), QUIETED.load(Ordering::Acquire))) {
            rest(line, format, step)?;
            (due, rested) = (Instant::now(), Some(Instant::now()));
        }
    };
    // What is still on its way ends in silence, and the motors are the pad's own again.
    for _ in 0..AHEAD { line.write(&push(&[], 0))?; }
    std::thread::sleep(step * AHEAD as u32);
    line.write(&stream_off())?;
    Ok(next)
}

/// A game's vibration, sent again before the pad lets it die, until it changes or ends.
fn vibrate(line: &Line, pad: &Pad, mut motors: [u16; 2], orders: &Receiver<Order>) -> Result<Option<Order>, ()> {
    let mut since = Instant::now();
    loop {
        line.write(&vibration(motors))?;
        if motors == [0, 0] { return Ok(None); }
        match orders.recv_timeout(RENEW) {
            Ok(Order::Rumble(next, newer)) if next == *pad => (motors, since) = (newer, Instant::now()),
            Ok(other) => { line.write(&vibration([0, 0]))?; return Ok(Some(other)); }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return Ok(None),
        }
        if since.elapsed() >= LONGEST || CLOSING.load(Ordering::Acquire) { motors = [0, 0]; }
    }
}

fn run(hid: Hid, orders: Receiver<Order>) {
    let mut refused: Option<(CString, Instant)> = None;
    let mut waiting: Option<Order> = None;
    let mut said = None;
    loop {
        let Some(order) = waiting.take().or_else(|| orders.recv().ok()) else { return };
        let (Order::Tap(pad, _) | Order::Rumble(pad, _)) = &order;
        // Nothing is playing: letting go of a button or of the motors has nothing to stop.
        let nothing = match &order { Order::Tap(_, cue) => crate::pad_haptics::is_stop(*cue), Order::Rumble(_, motors) => *motors == [0, 0] };
        if nothing || refused.as_ref().is_some_and(|(path, at)| *path == pad.path && at.elapsed() < RETRY) { continue; }
        let pad = pad.clone();
        STREAMING.store(true, Ordering::Release);
        let done = Line::open(hid, &pad).ok_or(()).and_then(|line| match order {
            Order::Tap(_, cue) => play(&line, &pad, cue, &orders),
            Order::Rumble(_, motors) => vibrate(&line, &pad, motors, &orders),
        });
        PLAYING.store(false, Ordering::Release);
        STREAMING.store(false, Ordering::Release);
        if said != Some(done.is_ok()) {
            said = Some(done.is_ok());
            crate::log::info(&format!("pad haptics: Steam Controller {:04x} {}", pad.product, if done.is_ok() { "plays the same waves as a DualSense" } else { "did not take the wave" }));
        }
        match done {
            Ok(next) => (waiting, refused) = (next, None),
            Err(()) => refused = Some((pad.path, Instant::now())),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mu_law_is_the_standard_one() {
        assert_eq!([mu_law(0.0), mu_law(1.0), mu_law(-1.0), mu_law(9.0)], [0xff, 0x80, 0x00, 0x80]);
    }

    #[test]
    fn a_tap_lasts_as_long_as_on_the_dualsense_and_stays_on_its_side() {
        let drawn = crate::pad_haptics::wave(1);
        for (hz, times) in [(8000, 8000.0 / DRAWN), (4000, 4000.0 / DRAWN)] {
            let wave = encoded(&drawn, hz);
            assert!((wave.len() as f32 - (drawn.len() / 2) as f32 * times).abs() <= 1.0);
            assert!(wave.iter().all(|[_, right]| *right == 0xff) && wave.iter().any(|[left, _]| *left & 0x7f < 0x20));
        }
        let right = encoded(&crate::pad_haptics::wave(2), 8000);
        assert!(right.iter().all(|[left, _]| *left == 0xff) && right.iter().any(|[_, right]| *right & 0x7f < 0x20));
    }

    #[test]
    fn the_stream_makes_room_for_the_setting_in_time_and_only_where_it_is_silent() {
        assert_eq!([sounding(&[]), sounding(&[[0xff; 2]; 3]), sounding(&[[0xff, 1], [0xff; 2]])], [0, 0, 1]);
        let tap = encoded(&crate::pad_haptics::wave(1), 8000);
        assert!(sounding(&tap) > 0 && sounding(&tap) <= tap.len());
        assert!(!setting_due(9_000, 0) && !setting_due(2_199, 1_000) && setting_due(2_200, 1_000) && !setting_due(5, 1_000));
    }

    #[test]
    fn reports_have_the_shape_the_pad_takes() {
        let wave: Vec<[u8; 2]> = (0..40).map(|index| [index, 100 + index]).collect();
        let first = push(&wave, 0);
        assert_eq!(first[..4], [0x88, 31, 0, 1]);
        assert_eq!((first[32], first[33], first[63]), (30, 100, 130));
        let last = push(&wave, 31);
        assert_eq!((last[2], last[10], last[11], last[33], last[42]), (31, 39, 0xff, 131, 0xff));
        assert_eq!(stream_on(rate(0x1304).0)[..5], [0x86, 2, 2, 8, 0]);
        assert_eq!(stream_on(rate(BLUETOOTH).0)[..5], [0x86, 2, 2, 9, 0]);
        assert_eq!(stream_off()[..4], [0x86, 1, 2, 0]);
        assert_eq!(vibration([0x1234, 0xabcd]), [0x80, 0, 0, 0, 0x34, 0x12, 0, 0xcd, 0xab, 0]);
    }

    #[test]
    fn the_charge_is_told_as_sdl_does_and_leaves_with_the_pad() {
        let report = |state, level| { let mut data = [0u8; 64]; data[..3].copy_from_slice(&[0x43, state, level]); data };
        assert_eq!([charge(&report(1, 57)), charge(&report(2, 80)), charge(&report(4, 99))], [Some((1, 57)), Some((3, 80)), Some((4, -1))]);
        for other in [report(0, 50), report(3, 50), report(1, 101), [0x42; 64]] { assert_eq!(charge(&other), None); }
        assert_eq!(charge(&report(1, 57)[..14]), None);
        let path = b"hid#charge";
        heard(path, &report(1, 57));
        here(7002, path, 0x1304);
        assert_eq!(power(7002), Some((1, 57)));
        gone(7002);
        here(7003, path, 0x1304);
        assert_eq!(power(7003), None);
        gone(7003);
    }

    #[test]
    fn a_pad_that_left_is_not_asked_any_more() {
        here(7001, br"\\?\hid#a", 0x1304);
        assert_eq!(pad(7001).map(|pad| pad.product), Some(0x1304));
        assert_eq!(place(7001).as_deref(), Some(r"\\?\hid#a"));
        gone(7001);
        assert!(pad(7001).is_none() && place(7001).is_none() && !tap(7001, 1));
    }
}
