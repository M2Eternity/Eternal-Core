// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! The voice assistant. Listening, understanding and speaking happen in a process of their own (ear.rs), started when
//! somebody calls and closed when nobody needs it: with «Hey Aster» off, nothing of it runs and the microphone is
//! closed. What a sentence means is done by the interface (src/assistant), which is the one that knows the library.
//! What is said is never written in the log.
mod ear;
mod engines;
pub(crate) mod files;
pub(crate) mod front;
mod microphone;
pub(crate) mod mind;
mod numbers;
mod sentence;
mod sharp;
mod sound;
mod speaker;
mod texts;
mod tongue;
mod understand;
mod voice;

use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::os::windows::process::CommandExt;
use std::process::{ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, Webview};
use texts::texts;

const EVENT: &str = "aster-assistant";
/// How long the process stays after the last sentence when nobody can call it by voice.
const IDLE: Duration = Duration::from_secs(75);

/// `used`: the last order. `busy`: somebody is talking with it.
struct Running { pipe: ChildStdin, pid: u32, turn: u64, language: String, used: Instant, busy: bool }

/// `settings`: as the person left them. `rests`: friends are on a voice call, and nobody listens for «Hey Aster».
struct State { running: Option<Running>, turn: u64, settings: Option<Value>, names: Option<Value>, rests: bool }

static STATE: Mutex<State> = Mutex::new(State { running: None, turn: 0, settings: None, names: None, rests: false });
/// The assistant is on and all here: its keys are taken only then.
static ON: AtomicBool = AtomicBool::new(false);

pub(crate) fn on() -> bool { crate::eternal::aster_guards::ASTER_VOICE_ASSISTANT && ON.load(Ordering::Acquire) } // Core 4.1.0

/// The person wants «Hey Aster», also while it rests for a call.
static WAKES: AtomicBool = AtomicBool::new(false);
pub(crate) fn wakes() -> bool { crate::eternal::aster_guards::ASTER_VOICE_ASSISTANT && WAKES.load(Ordering::Acquire) } // Core 4.1.0

/// The process that listens, while it is there.
pub(crate) fn listener() -> Option<u32> { state().running.as_ref().map(|running| running.pid) }

/// Friends are on a voice call. Andrea, 30 Dec: «durante le conversazioni vocali con gli amici Ehi Aster si deve
/// disabilitare». Home + A, the keyboard and the alarms go on working, and a conversation under way is not cut.
pub(crate) fn rest_for_call(app: &AppHandle) {
    if !wakes() { return; }
    let mut state = state();
    if state.rests { return; }
    state.rest(app);
    if state.running.is_some() { if let Some(order) = state.orders() { state.send(&order); } }
}

/// A timer or an alarm is ringing.
static RINGING: AtomicBool = AtomicBool::new(false);

/// Home, pressed once: true when there was something ringing to stop.
pub(crate) fn stop_ring(app: &AppHandle) -> bool {
    let ringing = RINGING.swap(false, Ordering::AcqRel);
    if ringing { let _ = app.emit_to("main", EVENT, json!({ "event": "stopped" })); }
    ringing
}

/// Tells the page when the next timer or alarm is over: by the clock on the wall, also after a sleep. `at`: milliseconds
/// since 1970; none when there is nothing to wait for.
#[tauri::command(async)]
pub fn assistant_alert(app: AppHandle, webview: Webview, at: Option<u64>) -> Result<(), &'static str> {
    static TURN: AtomicU64 = AtomicU64::new(0);
    if webview.label() != "main" || !crate::eternal::aster_guards::ASTER_VOICE_ASSISTANT { return Err("Unavailable"); } // Core 4.1.0
    let mine = TURN.fetch_add(1, Ordering::AcqRel) + 1;
    let Some(at) = at else { return Ok(()) };
    tauri::async_runtime::spawn(async move {
        loop {
            let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |all| all.as_millis() as u64);
            if now < at { tokio::time::sleep(Duration::from_millis((at - now).min(20_000))).await; }
            if TURN.load(Ordering::Acquire) != mine { return; }
            if now >= at { let _ = app.emit_to("main", EVENT, json!({ "event": "due" })); return; }
        }
    });
    Ok(())
}

fn state() -> std::sync::MutexGuard<'static, State> { STATE.lock().unwrap_or_else(|e| e.into_inner()) }

/// The body of the helper process.
pub fn run() {
    if !crate::eternal::aster_guards::ASTER_VOICE_ASSISTANT { return; } // Core 4.1.0
    if !crate::shell_ready::same_executable_parent() { return; }
    ear::run();
}

/// Home + A, or the keyboard's shortcut: it starts listening, or goes away if it was.
pub(crate) fn pressed(app: &AppHandle) { if !on() { return; } let _ = app.emit_to("main", EVENT, json!({ "event": "pressed" })); }

/// Its keyboard shortcut is known only once Windows has given it, after the page has already asked.
pub(crate) fn keys_changed(app: &AppHandle, keys: u8) { let _ = app.emit_to("main", EVENT, json!({ "event": "keys", "keys": keys })); }

/// The circle over a game: whatever it was doing, it goes.
pub(crate) fn sent_away(app: &AppHandle) { let _ = app.emit_to("main", EVENT, json!({ "event": "stopped" })); }

/// What was asked needs the game under the assistant awake: it goes on before this returns.
#[tauri::command(async)]
pub fn assistant_free_game(webview: Webview) { if webview.label() == "main" { crate::panel_hold::voice_free(); } }

fn language(settings: &Value) -> &str { settings["language"].as_str().filter(|id| sound::Language::of(id).is_some()).unwrap_or_default() }

impl State {
    fn wanted(&self) -> bool { self.settings.as_ref().is_some_and(|settings| settings["wake"] == json!(true)) }
    /// Whether somebody listens for «Hey Aster» now.
    fn listens(&self) -> bool { self.wanted() && !self.rests }

    /// The settings as the process follows them now. The person's own never change for a call.
    fn orders(&self) -> Option<Value> {
        let mut settings = self.settings.clone()?;
        settings["wake"] = json!(self.listens());
        Some(settings)
    }

    /// Until the call is over. Whoever watches for its end is there only meanwhile.
    fn rest(&mut self, app: &AppHandle) {
        self.rests = true;
        crate::log::info("assistant: its name is not listened for during a voice call");
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(1)).await;
                if crate::voice_duck::in_call() { continue; }
                let mut state = state();
                state.rests = false;
                // Turned off meanwhile, or its files are being taken away.
                if !wakes() { return; }
                let told = state.running.is_some() && state.orders().is_some_and(|order| state.send(&order));
                if told || state.start(&app).is_ok() { crate::log::info("assistant: its name is listened for again"); }
                return;
            }
        });
    }

    fn send(&mut self, order: &Value) -> bool {
        let sent = self.running.as_mut().is_some_and(|running| writeln!(running.pipe, "{order}").is_ok());
        if !sent { self.running = None; }
        sent
    }

    fn start(&mut self, app: &AppHandle) -> Result<(), &'static str> {
        const FAILED: &str = "The voice assistant could not start.";
        let settings = self.orders().ok_or(FAILED)?;
        let language = language(&settings).to_owned();
        if self.running.as_ref().is_some_and(|running| running.language == language) { return Ok(()); }
        self.running = None;
        if !files::ready(&language) { return Err("missing"); }
        // Closed for a pack that went away, and called again since: it listens as before.
        if self.wanted() { WAKES.store(true, Ordering::Release); }
        let failed = |why: &dyn std::fmt::Display| { crate::log::warn(&format!("assistant: not started: {why}")); FAILED };
        let own = app.path().resource_dir().map_err(|error| failed(&error))?.join("assistant");
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let mut child = Command::new(std::env::current_exe().map_err(|error| failed(&error))?).arg("--assistant").creation_flags(CREATE_NO_WINDOW)
            .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|error| failed(&error))?;
        let (Some(pipe), Some(said)) = (child.stdin.take(), child.stdout.take()) else { return Err(FAILED) };
        self.turn += 1;
        let (turn, pid) = (self.turn, child.id());
        self.running = Some(Running { pipe, pid, turn, language: language.clone(), used: Instant::now(), busy: false });
        let setup = json!({ "folder": files::folder(), "recordings": files::folder().join("recordings").join(format!("{language}.zip")), "cues": own.join("cues.zip"), "language": language });
        if !self.send(&setup) || !self.send(&settings) { return Err(FAILED); }
        if let Some(names) = self.names.clone() { self.send(&names); }
        crate::log::info("assistant: started");
        leave_when_idle(app.clone(), turn);
        let app = app.clone();
        std::thread::Builder::new().name("assistant".into()).spawn(move || {
            // For the microphone's level at the end.
            let _ = wasapi::initialize_mta();
            for line in BufReader::new(said).lines().map_while(Result::ok) {
                let Ok(event) = serde_json::from_str::<Value>(&line) else { continue };
                hear(&app, &event);
            }
            let status = child.wait();
            RINGING.store(false, Ordering::Release);
            // Ended by itself or closed: the microphone goes back to its level either way.
            microphone::restore(&files::folder().join("microphone.json"));
            let mine = state().running.as_ref().is_none_or(|running| running.turn == turn);
            if mine { close_pad(); }
            let mut state = state();
            if state.running.as_ref().is_some_and(|running| running.turn == turn) {
                state.running = None;
                drop(state);
                crate::voice_duck::assistant(&app, 0);
                crate::log::warn(&format!("assistant: ended by itself: {status:?}"));
                let _ = app.emit_to("main", EVENT, json!({ "event": "gone" }));
            }
        }).map_err(|error| failed(&error))?;
        Ok(())
    }
}

/// The DualSense's microphone over Bluetooth while the assistant listens from there. Closed without holding the state:
/// its reader needs it to pass the voice on.
static PAD: Mutex<Option<(u64, crate::pad_audio::Microphone)>> = Mutex::new(None);

fn close_pad() {
    let gone = PAD.lock().unwrap_or_else(|e| e.into_inner()).take();
    drop(gone);
}

static PAD_TURN: AtomicU64 = AtomicU64::new(0);

/// A game or Steam has the DualSense: its microphone is given back as soon as it is free, not only after a conversation.
fn pad_gone(app: &AppHandle, turn: u64) {
    state().send(&json!({ "do": "padGone" }));
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(3)).await;
            if PAD_TURN.load(Ordering::Acquire) != turn || state().running.is_none() { return; }
            if crate::pad_audio::microphone_state(&app).is_ok() { state().send(&json!({ "do": "padBack" })); return; }
        }
    });
}

fn open_pad(app: &AppHandle) {
    close_pad();
    let turn = PAD_TURN.fetch_add(1, Ordering::AcqRel) + 1;
    if let Err(who) = crate::pad_audio::microphone_state(app) {
        crate::log::info(&format!("assistant: the DualSense's microphone can't be used now: {who}"));
        return pad_gone(app, turn);
    }
    let (mut third, mut sound) = (crate::pad_sound::Third::new(), Vec::with_capacity(2000));
    let microphone = crate::pad_audio::microphone(move |frame| {
        third.hear(frame, &mut sound);
        while sound.len() >= 1600 {
            let bytes: Vec<u8> = sound.drain(..1600).flat_map(|value| ((value.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()).collect();
            state().send(&json!({ "do": "pad", "sound": STANDARD.encode(bytes) }));
        }
    });
    *PAD.lock().unwrap_or_else(|e| e.into_inner()) = Some((turn, microphone));
    // A game opened meanwhile, or the pad turned off: the PC's microphone takes its place.
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(2)).await;
            if PAD.lock().unwrap_or_else(|e| e.into_inner()).as_ref().is_none_or(|(now, _)| *now != turn) { return; }
            if let Err(who) = crate::pad_audio::microphone_state(&app) {
                crate::log::info(&format!("assistant: the DualSense's microphone is let go: {who}"));
                close_pad();
                return pad_gone(&app, turn);
            }
        }
    });
}

fn hear(app: &AppHandle, event: &Value) {
    match event["event"].as_str() {
        Some("pad") => { if event["on"] == json!(true) { open_pad(app); } else { close_pad(); } return; }
        // The mascot over a game moves with the voice too.
        Some("level") => crate::notice_overlay::assistant_level(app, event),
        Some("trouble") => crate::log::warn(&format!("assistant: {}: {}", event["what"].as_str().unwrap_or("?"), event["why"].as_str().unwrap_or("?"))),
        Some("called") => crate::log::info(&format!("assistant: called, controller {}, read by the full ear {}", event["pad"], event["read"])),
        _ => {}
    }
    let _ = app.emit_to("main", EVENT, event);
}

/// Closes the process: its files are about to go, or the assistant was turned off.
pub(crate) fn close(app: &AppHandle) {
    {
        let mut state = state();
        // The end of a call must not start it again over files that are going: the page says when it can listen.
        WAKES.store(false, Ordering::Release);
        state.running = None;
    }
    crate::voice_duck::assistant(app, 0);
}

/// The process is closed when nothing has been asked of it for a while. The one that waits for «Hey Aster» stays, but a
/// conversation nobody goes on with ends: the microphone and the other sounds go back to how they were.
fn leave_when_idle(app: AppHandle, turn: u64) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(10)).await;
            let mut state = state();
            let wake = state.listens();
            let Some(running) = state.running.as_mut().filter(|running| running.turn == turn) else { return };
            if running.used.elapsed() < IDLE || wake && !running.busy { continue; }
            running.busy = false;
            if wake { state.send(&json!({ "do": "rest" })); } else { state.running = None; }
            drop(state);
            crate::voice_duck::assistant(&app, 0);
            if !wake { return; }
        }
    });
}

/// An order for the assistant. «settings» and «names» are kept, so that whoever starts later has them.
#[tauri::command(async)]
pub fn assistant_order(app: AppHandle, webview: Webview, order: Value) -> Result<(), &'static str> {
    if !crate::eternal::aster_guards::ASTER_VOICE_ASSISTANT { return Err("Unavailable"); } // Core 4.1.0
    let what = order["do"].as_str().unwrap_or_default().to_owned();
    // Aster's keyboard over another program only dictates.
    let keyboard = webview.label() == "external-keyboard" && matches!(what.as_str(), "dictate" | "stop" | "cancel" | "rest");
    if webview.label() != "main" && !keyboard { return Err("Unavailable"); }
    let mut state = state();
    // Neither is worth starting it for.
    if what == "warm" && order["off"] == json!(true) { if state.running.is_some() { state.send(&order); } return Ok(()); }
    if what == "cue" && state.running.is_none() && !on() { return Ok(()); }
    if what == "ringtone" && state.running.is_none() && (order["ring"].is_null() || !on()) { return Ok(()); }
    match what.as_str() {
        "settings" => {
            let (on, wake) = (order["enabled"] == json!(true) && files::ready(language(&order)), order["wake"] == json!(true));
            state.settings = Some(order.clone());
            WAKES.store(on && wake, Ordering::Release);
            crate::panel_hold::voice_stops(order["pause"] != json!(false));
            if ON.swap(on, Ordering::AcqRel) != on { crate::guide::shortcuts_follow_front(); }
            if !on {
                let ran = state.running.take().is_some();
                drop(state);
                if ran { crate::voice_duck::assistant(&app, 0); }
                return Ok(());
            }
            if state.running.as_ref().is_some_and(|running| running.language != language(&order)) { state.running = None; }
            // Turned on in the middle of a call: it begins to listen when the call is over.
            if wake && !state.rests && crate::voice_duck::in_call() { state.rest(&app); }
            if state.running.is_some() { if let Some(order) = state.orders() { state.send(&order); } } else if state.listens() { state.start(&app)?; }
        }
        "names" => {
            // The page tells only what has changed: a listener that starts again needs the rest too.
            match (state.names.as_mut().and_then(|kept| kept["names"].as_object_mut()), order["names"].as_object()) {
                (Some(kept), Some(new)) => kept.extend(new.clone()),
                _ => state.names = Some(order.clone()),
            }
            if state.running.is_some() { state.send(&order); }
        }
        "ring" => {
            state.start(&app)?;
            // Everything else goes down as soon as it rings, before a word is said.
            let pid = state.running.as_ref().map_or(0, |running| running.pid);
            crate::voice_duck::assistant(&app, pid);
            if let Some(running) = &mut state.running { running.used = Instant::now(); running.busy = true; }
            RINGING.store(true, Ordering::Release);
        }
        "listen" | "dictate" | "say" | "cue" | "ringtone" | "warm" => {
            state.start(&app)?;
            // Everything else on the PC goes down while somebody talks with it.
            if matches!(what.as_str(), "listen" | "dictate") {
                let pid = state.running.as_ref().map_or(0, |running| running.pid);
                crate::voice_duck::assistant(&app, pid);
            }
            if !state.send(&order) { return Err("The voice assistant could not start."); }
            if let Some(running) = &mut state.running { running.used = Instant::now(); running.busy |= matches!(what.as_str(), "listen" | "dictate"); }
        }
        "stop" | "cancel" | "quiet" => { if state.running.is_some() { state.send(&order); } }
        "rest" => {
            RINGING.store(false, Ordering::Release);
            crate::voice_duck::assistant(&app, 0);
            // Whoever asked waits for the answer, also when there is nothing to put to rest.
            if state.running.is_none() || !state.send(&order) { let _ = app.emit_to("main", EVENT, json!({ "event": "resting" })); }
            if let Some(running) = &mut state.running { running.used = Instant::now(); running.busy = false; }
        }
        _ => return Err("Unavailable"),
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_call_silences_the_name_and_never_the_setting() {
        let mut state = State { running: None, turn: 0, settings: Some(json!({ "wake": true, "sense": 0.5 })), names: None, rests: true };
        assert_eq!(state.orders(), Some(json!({ "wake": false, "sense": 0.5 })));
        assert!(state.wanted() && !state.listens());
        state.rests = false;
        assert_eq!(state.orders(), state.settings);
        state.settings = Some(json!({ "wake": false }));
        assert!(!state.listens());
    }
}
