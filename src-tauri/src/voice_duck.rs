// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! While a friend speaks in a call every other sound of the PC goes down, Aster's included, and comes back when they
//! have finished. In Aster's Discord the page says when somebody is heard (discord_calls.js); in the other programs
//! voices.rs hears it. The levels are written by a helper (launch_audio.rs), never the volume the person chose.
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Condvar, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

use crate::launch_audio::Lowered;

/// What is left of the other sounds under a voice: about 9 dB less, still heard.
const LOW: f32 = 0.35;
/// The silence between two sentences: the sound doesn't come up in it and go down again.
const BREATH: Duration = Duration::from_millis(900);
/// Who hears the call says it again at least once a second. Without news nobody is speaking.
const LOST: Duration = Duration::from_secs(4);
const REPEAT: Duration = Duration::from_millis(300);

/// Where a call is.
#[derive(Clone, Copy)]
pub(crate) enum Place { Discord, Programs }

struct Call { present: bool, talking: bool, at: Option<Instant>, last: Option<Instant> }

struct Calls { places: [Call; 2], running: bool }

const QUIET: Call = Call { present: false, talking: false, at: None, last: None };
static CALLS: Mutex<Calls> = Mutex::new(Calls { places: [QUIET, QUIET], running: false });
static CHANGED: Condvar = Condvar::new();
/// When the other sounds were last asked to be low.
static DOWN: Mutex<Option<Instant>> = Mutex::new(None);
/// The program of Discord's page in Aster, whose sound is the friends' voices.
static DISCORD: AtomicU32 = AtomicU32::new(0);
/// The voice assistant's process while somebody talks with it, 0 otherwise: the rest of the PC goes down then too.
static ASSISTANT: AtomicU32 = AtomicU32::new(0);

impl Call {
    fn hear(&mut self, talking: bool, now: Instant) {
        // The breath counts from the end of the sentence, not from the last time it was confirmed.
        let was = self.talking && self.at.is_some_and(|at| now.saturating_duration_since(at) < LOST);
        if talking || was { self.last = Some(now); }
        self.talking = talking;
        self.at = Some(now);
    }

    fn here(&self, now: Instant) -> bool { self.present && self.at.is_some_and(|at| now.saturating_duration_since(at) < LOST) }

    fn voice(&self, now: Instant) -> bool {
        self.here(now) && (self.talking || self.last.is_some_and(|last| now.saturating_duration_since(last) < BREATH))
    }
}

/// Which program Discord's page is, known as soon as the page is there.
pub(crate) fn discord_is(pid: u32) { DISCORD.store(pid, Ordering::Relaxed); }

/// The other sounds are low now, or coming back: nobody else writes their levels meanwhile (audio_devices.rs).
pub(crate) fn lowered() -> bool { DOWN.lock().unwrap_or_else(|e| e.into_inner()).is_some_and(|at| at.elapsed() < Duration::from_millis(2500)) }

/// Discord's page said that somebody started or stopped speaking.
pub(crate) fn told(talking: bool) {
    let mut calls = CALLS.lock().unwrap_or_else(|e| e.into_inner());
    calls.places[Place::Discord as usize].hear(talking, Instant::now());
    CHANGED.notify_all();
}

/// After the last news of a call it still counts as on for this long: a moment without sound, or a page slow to answer,
/// is not its end.
const ENDED: Duration = Duration::from_secs(5);
static IN_CALL: Mutex<Option<Instant>> = Mutex::new(None);

/// Friends are on a voice call, also with the lowering of the other sounds turned off.
pub(crate) fn in_call() -> bool { IN_CALL.lock().unwrap_or_else(|e| e.into_inner()).is_some_and(|at| at.elapsed() < ENDED) }

/// There is a call now: said again at least every couple of seconds. Never with `CALLS` held: the assistant takes it
/// while it holds its own state.
pub(crate) fn call_there(app: &AppHandle) {
    *IN_CALL.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
    crate::assistant::rest_for_call(app);
}

/// Whether there is a call there, and somebody speaking in it: said again at least once a second.
pub(crate) fn heard(app: &AppHandle, place: Place, present: bool, talking: bool) {
    if present { call_there(app); }
    let on = present && enabled(app);
    let mut calls = CALLS.lock().unwrap_or_else(|e| e.into_inner());
    let call = &mut calls.places[place as usize];
    call.present = present;
    call.hear(talking, Instant::now());
    CHANGED.notify_all();
    if on { begin(app, &mut calls); }
}

fn begin(app: &AppHandle, calls: &mut Calls) {
    if calls.running { return; }
    let app = app.clone();
    calls.running = std::thread::Builder::new().name("voice-duck".into()).spawn(move || follow(&app)).is_ok();
}

/// Somebody is talking with the assistant, whose process is `pid`, or has finished (0).
pub(crate) fn assistant(app: &AppHandle, pid: u32) {
    if ASSISTANT.swap(pid, Ordering::AcqRel) == pid { return; }
    let mut calls = CALLS.lock().unwrap_or_else(|e| e.into_inner());
    CHANGED.notify_all();
    if pid != 0 { begin(app, &mut calls); }
}

/// On unless the person turned it off.
pub(crate) fn enabled(app: &AppHandle) -> bool {
    // Core 4.1.0: off until he turns it on.
    app.state::<crate::store::AppState>().user.lock().is_ok_and(|user| crate::eternal::aster_guards::lowers_under_a_voice(user.settings.aster.as_ref()))
}

fn follow(app: &AppHandle) {
    // Started with the call, so that the first word already finds it.
    let mut helper = Lowered::open();
    let mut sent: Option<Instant> = None;
    // A helper that could not start is not tried again within the same sentence.
    let mut refused = helper.is_none();
    loop {
        let (voice, discord, assistant) = {
            let calls = CALLS.lock().unwrap_or_else(|e| e.into_inner());
            let mut calls = CHANGED.wait_timeout(calls, if sent.is_some() { REPEAT / 2 } else { Duration::from_secs(1) })
                .unwrap_or_else(|e| e.into_inner()).0;
            let now = Instant::now();
            let assistant = ASSISTANT.load(Ordering::Acquire);
            // The calls ended, or who heard them is not there any more. The helper puts every level back as it ends.
            if assistant == 0 && !calls.places.iter().any(|call| call.here(now)) {
                calls.running = false;
                return;
            }
            (calls.places.iter().any(|call| call.voice(now)), calls.places[Place::Discord as usize].here(now), assistant)
        };
        let page = DISCORD.load(Ordering::Relaxed);
        // Until it is known which sound the friends' voices are, nothing goes down: theirs would too.
        if (assistant != 0 || voice && enabled(app)) && (page != 0 || !discord) {
            if sent.is_none_or(|at| at.elapsed() >= REPEAT) {
                sent = Some(Instant::now());
                *DOWN.lock().unwrap_or_else(|e| e.into_inner()) = sent;
                if helper.is_none() && !refused {
                    helper = Lowered::open();
                    refused = helper.is_none();
                }
                let mut left = crate::launcher::games_without_sound();
                if page != 0 { left.insert(0, page); }
                if assistant != 0 { left.insert(0, assistant); }
                if helper.as_mut().is_some_and(|helper| !helper.set(LOW, &left)) { helper = None; refused = true; }
            }
        } else if sent.take().is_some() {
            refused = false;
            if helper.as_mut().is_some_and(|helper| !helper.set(1., &[])) { helper = None; }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_voice_lasts_through_the_pauses_and_ends_with_the_call() {
        let start = Instant::now();
        let ms = |n| start + Duration::from_millis(n);
        let mut call = Call { present: true, ..QUIET };
        assert!(!call.voice(start));
        call.hear(true, start);
        assert!(call.voice(ms(50)));
        call.hear(false, ms(1000));
        assert!(call.voice(ms(1800)));
        assert!(!call.voice(ms(1900)));
        call.hear(true, ms(2000));
        assert!(!call.voice(ms(6000)), "no news of the call");
        call.hear(false, ms(6100));
        assert!(!call.voice(ms(6100)), "news that come back after a silence lower nothing");
        call.present = false;
        assert!(!call.voice(ms(2010)));
    }
}
