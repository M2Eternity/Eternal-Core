// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! The microphone and the speaker of a DualSense connected over Bluetooth, which Windows does not show at all. Aster
//! reads and writes them on the pad itself (pad_sound.rs), with no driver, and only while somebody needs them.
use crate::pad_haptics::wireless_pad;
use crate::pad_sound::{self, Decoder, Encoder, Guard, BLOCK, FRAME, REPORT};
use std::collections::VecDeque;
use std::fs::File;
use std::io::{Read, Write};
use std::os::windows::io::AsRawHandle;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};
use windows_sys::Win32::System::IO::CancelSynchronousIo;

/// Ten milliseconds of voice at 48 kHz.
type Ear = Box<dyn FnMut(&[f32]) + Send>;

struct Microphones { ears: Vec<(u64, Ear)>, next: u64, open: bool }
static MICROPHONES: Mutex<Microphones> = Mutex::new(Microphones { ears: Vec::new(), next: 0, open: false });
/// The microphone is on: whoever writes to the pad must not turn it off (pad_haptics.rs).
static LISTENING: AtomicBool = AtomicBool::new(false);

struct Speaker { wanted: bool, open: bool, sound: VecDeque<f32>, tap: VecDeque<i8>, played: VecDeque<(Instant, f32)> }
static SPEAKER: Mutex<Speaker> = Mutex::new(Speaker { wanted: false, open: false, sound: VecDeque::new(), tap: VecDeque::new(), played: VecDeque::new() });
static SOUND: Condvar = Condvar::new();
/// The speaker's reports are running: the taps go inside them.
static SPEAKING: AtomicBool = AtomicBool::new(false);
static SEQUENCE: AtomicU8 = AtomicU8::new(0);

fn lock<T>(what: &'static Mutex<T>) -> MutexGuard<'static, T> { what.lock().unwrap_or_else(|error| error.into_inner()) }
fn sequence() -> u8 { SEQUENCE.fetch_add(1, Ordering::Relaxed) }

pub(crate) fn listening() -> bool { LISTENING.load(Ordering::Acquire) }
pub(crate) fn speaking() -> bool { SPEAKING.load(Ordering::Acquire) }

/// The pad's microphone, heard until this is dropped.
pub(crate) struct Microphone(u64);

pub(crate) fn microphone(ear: impl FnMut(&[f32]) + Send + 'static) -> Microphone {
    let mut all = lock(&MICROPHONES);
    all.next += 1;
    let id = all.next;
    all.ears.push((id, Box::new(ear)));
    if !all.open { all.open = std::thread::Builder::new().name("pad-microphone".into()).spawn(keep).is_ok(); }
    Microphone(id)
}

impl Drop for Microphone {
    fn drop(&mut self) {
        // Taken out first and dropped after: what an ear owns may need this same lock.
        let gone = { let mut all = lock(&MICROPHONES); all.ears.iter().position(|(id, _)| *id == self.0).map(|at| all.ears.remove(at)) };
        drop(gone);
    }
}

/// Nobody listens any more: said once, by whoever is about to leave.
fn deserted() -> bool {
    let mut all = lock(&MICROPHONES);
    if all.ears.is_empty() { all.open = false; }
    all.ears.is_empty()
}

fn keep() {
    while !deserted() {
        let (Some(mut pad), Some(reader)) = (wireless_pad(), wireless_pad()) else { std::thread::sleep(Duration::from_millis(500)); continue };
        // The voice comes with the buttons, hundreds of reports a second: Windows keeps more of them for this reader.
        unsafe { HidD_SetNumInputBuffers(reader.as_raw_handle(), 128); }
        let over = Arc::new(AtomicBool::new(false));
        let flag = over.clone();
        let Ok(reading) = std::thread::Builder::new().name("pad-microphone-read".into()).spawn(move || { read(reader, &flag); flag.store(true, Ordering::Release); }) else { continue };
        LISTENING.store(true, Ordering::Release);
        let route = pad_sound::route(true, speaking());
        let on = |pad: &mut File| pad.write_all(&pad_sound::microphone(true, sequence())).is_ok();
        let mut here = pad.write_all(&route).is_ok() && on(&mut pad) && on(&mut pad);
        if here { crate::log::info("pad audio: DualSense microphone on over Bluetooth"); }
        let mut told = Instant::now();
        while here && !over.load(Ordering::Acquire) && !lock(&MICROPHONES).ears.is_empty() {
            std::thread::sleep(Duration::from_millis(40));
            // A game or the pad itself may have turned it off meanwhile.
            if told.elapsed() >= Duration::from_secs(1) { here = on(&mut pad); told = Instant::now(); }
        }
        LISTENING.store(false, Ordering::Release);
        for _ in 0..2 { let _ = pad.write_all(&pad_sound::microphone(false, sequence())); }
        over.store(true, Ordering::Release);
        while !reading.is_finished() {
            unsafe { CancelSynchronousIo(reading.as_raw_handle()); }
            std::thread::sleep(Duration::from_millis(5));
        }
        crate::log::info("pad audio: DualSense microphone off");
        if !here { std::thread::sleep(Duration::from_millis(500)); }
    }
}

fn read(mut pad: File, over: &AtomicBool) {
    let (Some(mut decoder), mut guard, mut report) = (Decoder::new(), Guard::new(), [0u8; 1024]) else { return };
    // How the voice arrives, never what it says: written ten seconds after the start and then every ten minutes.
    let (mut since, mut every, mut packets, mut before, mut lost, mut longest, mut at, mut loudest) = (Instant::now(), 10, 0u32, None::<u8>, 0u32, Duration::ZERO, Instant::now(), 0f32);
    while !over.load(Ordering::Acquire) {
        let Ok(length) = pad.read(&mut report) else { return };
        let Some((number, packet)) = pad_sound::heard(&report[..length]) else { continue };
        (packets, longest) = (packets + 1, longest.max(at.elapsed()));
        lost += before.replace(number).map_or(0, |last| u32::from(number.wrapping_sub(last).wrapping_sub(1)) % 255);
        at = Instant::now();
        if since.elapsed() >= Duration::from_secs(every) {
            crate::log::info(&format!("pad audio: {:.0} packets a second, {lost} lost, longest wait {} ms, loudest {loudest:.3}", packets as f32 / since.elapsed().as_secs_f32(), longest.as_millis()));
            (since, every, packets, lost, longest, loudest) = (Instant::now(), 600, 0, 0, Duration::ZERO, 0.0);
        }
        decoder.hear(number, packet, |frame| {
            loudest = frame.iter().fold(loudest, |top, value| top.max(value.abs()));
            let mut frame = *frame;
            guard.hear(&mut frame, played());
            if crate::eternal::mic::is_muted() { frame.fill(0.0); } // Core 4.1.0: one mute covers every microphone
            for (_, ear) in &mut lock(&MICROPHONES).ears { ear(&frame); }
        });
    }
}

/// The loudest the speaker has been lately: its sound takes a moment to be played and to come back.
fn played() -> f32 {
    let mut speaker = lock(&SPEAKER);
    while speaker.played.front().is_some_and(|(at, _)| at.elapsed() > Duration::from_millis(450)) { speaker.played.pop_front(); }
    speaker.played.iter().map(|(_, level)| *level).fold(0.0, f32::max)
}

/// Whether the friends' voices go to the pad's speaker now.
pub(crate) fn speaker(on: bool) {
    let mut speaker = lock(&SPEAKER);
    speaker.wanted = on;
    if !on { speaker.sound.clear(); }
    SOUND.notify_all();
    if on && !speaker.open { speaker.open = std::thread::Builder::new().name("pad-speaker".into()).spawn(play).is_ok(); }
}

/// Voices to play, 48 kHz.
pub(crate) fn say(sound: &[f32]) {
    let mut speaker = lock(&SPEAKER);
    if !speaker.wanted { return; }
    speaker.sound.extend(sound);
    // Late more than this, it would no longer be a conversation.
    let late = speaker.sound.len().saturating_sub(48_000 / 4);
    if late > 0 { speaker.sound.drain(..late + 48_000 / 10); }
    SOUND.notify_all();
}

/// A tap for the coils while the speaker plays. False: the speaker is not playing, and the tap goes its own way.
pub(crate) fn tap(wave: &[i8]) -> bool {
    if !speaking() { return false; }
    let mut speaker = lock(&SPEAKER);
    speaker.tap.clear();
    speaker.tap.extend(wave);
    true
}

fn play() {
    let mut pad: Option<File> = None;
    loop {
        {
            // Nothing is sent to the pad while nobody speaks. The start waits for a little sound, so that it doesn't break off.
            let mut speaker = lock(&SPEAKER);
            while speaker.wanted && speaker.sound.len() < BLOCK * 2 {
                speaker = SOUND.wait_timeout(speaker, Duration::from_secs(1)).unwrap_or_else(|error| error.into_inner()).0;
            }
            if !speaker.wanted { speaker.open = false; return; }
        }
        if pad.is_none() { pad = wireless_pad(); }
        let Some(device) = pad.as_mut() else { std::thread::sleep(Duration::from_millis(500)); continue };
        SPEAKING.store(true, Ordering::Release);
        let fine = speak(device);
        SPEAKING.store(false, Ordering::Release);
        if !fine { crate::log::info("pad audio: DualSense speaker lost"); pad = None; }
    }
}

/// One stretch of voices, from the first sound to four seconds after the last. False: the pad is gone.
fn speak(pad: &mut File) -> bool {
    let Some(mut encoder) = Encoder::new() else { return false };
    if pad.write_all(&pad_sound::route(listening(), true)).is_err() { return false; }
    let (started, mut sent, mut count, mut heard) = (Instant::now(), 0u64, 0u8, Instant::now());
    loop {
        let (mut block, mut tap) = ([0.0f32; BLOCK], None);
        {
            let mut speaker = lock(&SPEAKER);
            if !speaker.wanted { return true; }
            // The pad needs a few silent reports before it starts to play.
            if sent >= 3 {
                let ready = speaker.sound.len().min(BLOCK);
                for (slot, value) in block.iter_mut().zip(speaker.sound.drain(..ready)) { *slot = value; }
                if ready > 0 { heard = Instant::now(); }
            }
            let level = (block.iter().map(|v| v * v).sum::<f32>() / BLOCK as f32).sqrt();
            speaker.played.push_back((Instant::now(), level));
            if speaker.played.len() > 64 { speaker.played.pop_front(); }
            if !speaker.tap.is_empty() {
                let ready = speaker.tap.len().min(128);
                let mut wave = [0i8; 128];
                for (slot, value) in wave.iter_mut().zip(speaker.tap.drain(..ready)) { *slot = value; }
                tap = Some(wave);
            }
        }
        if heard.elapsed() > Duration::from_secs(4) { return true; }
        let Some(packets) = encoder.block(&block) else { return false };
        let report: [u8; REPORT] = pad_sound::speaker(&packets, tap.as_ref(), listening(), sequence(), count);
        if pad.write_all(&report).is_err() { return false; }
        (sent, count) = (sent + 1, count.wrapping_add(2));
        // The pad plays a report in 21.333 ms. After a stall the late ones are not sent all together.
        let due = started + Duration::from_nanos(21_333_333 * sent);
        if Instant::now() > due + Duration::from_millis(80) { sent = (started.elapsed().as_nanos() / 21_333_333) as u64; continue; }
        while let Some(left) = due.checked_duration_since(Instant::now()).filter(|left| !left.is_zero()) {
            if left > Duration::from_millis(3) { std::thread::sleep(Duration::from_millis(1)); } else { std::thread::yield_now(); }
        }
    }
}

/// A choice of the person in Aster's settings, off until they make it.
pub(crate) fn chosen(app: &AppHandle, name: &str) -> bool {
    // Core 4.1.0
    if name == "padCallMicrophone" { return crate::eternal::pad_talk::party(app); }
    if name == "padCallSpeaker" && !crate::eternal::aster_guards::DUALSENSE_SPEAKER_IN_CALLS { return false; }
    app.state::<crate::store::AppState>().user.lock().unwrap_or_else(|error| error.into_inner()).settings.aster.as_ref()
        .and_then(|prefs| prefs.get(name)).and_then(serde_json::Value::as_bool) == Some(true)
}

/// Whether the pad's microphone can be used now, and if not why. Its voice travels with the buttons: Aster tells them
/// apart (SDL3.dll is built with that check), but Steam and the games that read a DualSense by themselves would take it
/// for the sticks moving.
pub(crate) fn microphone_state(app: &AppHandle) -> Result<(), &'static str> {
    if !crate::guide::dualsense_wireless() { return Err("none"); }
    crate::dualsense_support::reads_the_pad(app).map_or(Ok(()), Err)
}

#[tauri::command(async)]
pub fn pad_audio_state(app: AppHandle) -> serde_json::Value {
    if !crate::eternal::aster_guards::dualsense_bt_ready() { return serde_json::json!({ "wireless": false, "microphone": "none" }); } // Core 4.1.0
    serde_json::json!({ "wireless": crate::guide::dualsense_wireless(), "microphone": microphone_state(&app).err() })
}

#[link(name = "hid")]
unsafe extern "system" { fn HidD_SetNumInputBuffers(device: std::os::windows::io::RawHandle, buffers: u32) -> u8; }

const _: () = assert!(FRAME * 100 == 48_000);
