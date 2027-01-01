//! Core 4.1.0 (drawing 118): the DualSense's microphone and speaker without a cable, for Jarvis.
//!
//! Aster's pad_audio.rs reads and writes the sound on the pad itself; here is who may use it. Two switches on Settings ›
//! Audio › Microphones, both off at first (settings `eternal.padMic` and `eternal.padSpeaker`):
//! - Microphone: Jarvis, and party chat (discord_pad.rs asks `party`). Over Bluetooth Windows has no such microphone, so it is
//!   a candidate of Core's own in the order (mic_order.rs), and `open` hands it out while it is the first one ready. Every
//!   other app keeps the microphone Windows has.
//! - Speaker: Jarvis's answers and Core's notices, nothing else. Never friends, music or a game.
//!
//! Fails closed: with an SDL that isn't Core's build (`sdl_loaded`), a game or Steam reading the pad, no pad on Bluetooth, or a
//! microphone that sends nothing within 1.5 s, the next microphone (or the TV) does it. Sound stays in memory and is wiped;
//! the log carries states and counts only (`[core:pad-talk]`).

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::AppHandle;

/// The pad's place in the microphone list: no Windows device has this id.
pub const PAD_ID: &str = "core:pad";

pub mod rules {
    /// What resources/SDL3-core.patch writes into SDL_GetRevision.
    pub const MARKER: &str = "core-dualsense-mic-1";

    /// Only Core's own build tells the microphone's reports from the buttons. An older or stock SDL3.dll doesn't say so.
    pub fn sdl_is_cores(revision: &str) -> bool { revision.contains(MARKER) }

    /// Who else has the pad now.
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    pub enum Taken { Game, Steam }

    pub fn taken(reader: Option<&str>) -> Option<Taken> {
        match reader { None => None, Some("steam") => Some(Taken::Steam), Some(_) => Some(Taken::Game) }
    }

    /// One notice when a game takes a microphone that was in use, and none again until the pad was free in between.
    /// Returns (say it now, said already).
    pub fn notice(in_use_before: bool, taken: Option<Taken>, said: bool) -> (bool, bool) {
        match taken {
            Some(Taken::Game) if in_use_before && !said => (true, true),
            Some(_) => (false, said),
            None => (false, false),
        }
    }

    /// His order with the DualSense in it: a list he made before the switch was on may not name it. It then takes its usual
    /// place, after the clip-on.
    pub fn order_with_pad(order: &[String]) -> Vec<String> {
        let mut out = order.to_vec();
        if !out.is_empty() && !out.iter().any(|entry| entry == "dualsense") {
            let at = out.iter().position(|entry| entry == "dji").map_or(0, |at| at + 1);
            out.insert(at, "dualsense".into());
        }
        out
    }

    /// How many samples to hand over by now, so that the pad's short queue (a quarter of a second) never drops any.
    pub fn due(elapsed_ms: u64, total: usize) -> usize { (((elapsed_ms + 120) * 48) as usize).min(total) }

    /// Loud enough to be understood: the trial's "You sound clear".
    pub fn clear(peak: f32) -> bool { peak >= 0.03 }
}

static CORES_SDL: AtomicBool = AtomicBool::new(false);

/// guide.rs, once SDL3.dll is loaded: its SDL_GetRevision (empty when it has none).
pub fn sdl_loaded(revision: &str) {
    let ours = rules::sdl_is_cores(revision);
    CORES_SDL.store(ours, Ordering::Release);
    crate::log::info(&format!("[core:pad-talk] SDL {}", if ours { "is Core's build: the DualSense's microphone and speaker can be switched on" }
        else { "is the stock build: the DualSense's microphone and speaker over Bluetooth stay hidden" }));
}

pub fn ready() -> bool { CORES_SDL.load(Ordering::Acquire) }

fn switch(app: &AppHandle, name: &str) -> bool {
    use tauri::Manager;
    let Some(state) = app.try_state::<crate::store::AppState>() else { return false };
    let user = state.user.lock().unwrap_or_else(|e| e.into_inner());
    switched(user.settings.aster.as_ref(), name)
}

/// Pure: off unless it says true.
fn switched(aster: Option<&serde_json::Value>, name: &str) -> bool {
    aster.and_then(|aster| aster.get("eternal")).and_then(|eternal| eternal.get(name)).and_then(serde_json::Value::as_bool) == Some(true)
}

fn wireless() -> bool {
    #[cfg(windows)] { crate::guide::dualsense_wireless() }
    #[cfg(not(windows))] { false }
}

fn taken_now(app: &AppHandle) -> Option<rules::Taken> {
    #[cfg(windows)] { rules::taken(crate::dualsense_support::reads_the_pad(app)) }
    #[cfg(not(windows))] { let _ = app; Some(rules::Taken::Game) }
}

#[derive(Default, Clone, Copy)]
struct Now { shown: bool, taken: Option<rules::Taken> }

struct State { at: Option<Instant>, now: Now, said: bool }
static STATE: Mutex<State> = Mutex::new(State { at: None, now: Now { shown: false, taken: None }, said: false });
/// The pad is the first microphone ready in his order (mic.rs looks every two seconds).
static IN_USE: AtomicBool = AtomicBool::new(false);

/// The pad in the microphone list: its switch is on and it is connected over Bluetooth. Looked up at most every 1.5 s: it
/// reads the end of Steam's log.
fn now(app: &AppHandle) -> Now {
    {
        let state = STATE.lock().unwrap_or_else(|e| e.into_inner());
        if state.at.is_some_and(|at| at.elapsed() < Duration::from_millis(1500)) { return state.now; }
    }
    let shown = ready() && wireless() && switch(app, "padMic");
    let now = Now { shown, taken: if shown { taken_now(app) } else { None } };
    let mut state = STATE.lock().unwrap_or_else(|e| e.into_inner());
    state.at = Some(Instant::now());
    state.now = now;
    now
}

/// A switch changed, or the pad came or went: the next look is a fresh one.
fn forget() { STATE.lock().unwrap_or_else(|e| e.into_inner()).at = None; }

/// The pad as a microphone in the order, and whether somebody else has it (mic_order.rs, mic.rs).
pub fn candidate() -> Option<(super::mic_order::rules::Candidate, Option<rules::Taken>)> {
    let app = super::resume::app()?;
    let now = now(app);
    now.shown.then(|| (super::mic_order::rules::Candidate { id: PAD_ID.into(), kind: super::mic_order::rules::Kind::Dualsense, silent: now.taken.is_some() }, now.taken))
}

pub fn in_use() -> bool { IN_USE.load(Ordering::Acquire) }

/// What the order decided (mic.rs's look). Returns the game's name when a game just took the pad: one notice.
pub fn decided(first: bool) -> Option<String> {
    let before = IN_USE.swap(first, Ordering::AcqRel);
    if before != first { crate::log::info(&format!("[core:pad-talk] the DualSense's microphone over Bluetooth is {}", if first { "first in the order" } else { "not in use" })); }
    let say = {
        let mut state = STATE.lock().unwrap_or_else(|e| e.into_inner());
        let (say, said) = rules::notice(before, state.now.taken, state.said);
        state.said = said;
        say
    };
    say.then(|| super::resume::app().map(running_game).unwrap_or_default())
}

fn running_game(app: &AppHandle) -> String {
    use tauri::Manager;
    let state = app.state::<crate::store::AppState>();
    let ids: Vec<String> = state.running.lock().unwrap_or_else(|e| e.into_inner()).iter().map(|game| game.id.clone()).collect();
    ids.iter().filter_map(|id| crate::find_game(&state, id)).map(|game| game.name).next().unwrap_or_default()
}

/// Party chat may hear the pad: only while it is the microphone in use (pad_audio.rs `chosen`, for discord_pad.rs).
pub fn party(app: &AppHandle) -> bool { in_use() && now(app).taken.is_none() }

// ---- Hearing ----

/// The microphone Jarvis listens on: the pad's while it is in use, else the default one of Windows.
pub enum Input { Windows(super::voice_capture::platform::Mic), #[cfg(windows)] Pad(PadMic) }

impl Input {
    pub fn read(&mut self, out: &mut Vec<f32>) -> Result<(), u32> {
        match self { Input::Windows(mic) => mic.read(out), #[cfg(windows)] Input::Pad(mic) => mic.read(out) }
    }
    pub fn converted_by_windows(&self) -> bool { match self { Input::Windows(mic) => mic.converted_by_windows(), #[cfg(windows)] Input::Pad(_) => false } }
    pub fn name(&self) -> Option<String> { match self { Input::Windows(mic) => mic.name.clone(), #[cfg(windows)] Input::Pad(_) => Some("DualSense".into()) } }
}

pub fn open() -> Result<Input, super::voice_capture::platform::Failure> {
    #[cfg(windows)]
    if in_use() {
        if let Some(pad) = PadMic::open() { return Ok(Input::Pad(pad)); }
        crate::log::warn("[core:pad-talk] the DualSense's microphone sent nothing in 1.5 s: the next microphone listens");
    }
    super::voice_capture::platform::open().map(Input::Windows)
}

#[cfg(windows)]
pub struct PadMic { _ear: crate::pad_audio::Microphone, heard: Arc<Mutex<Vec<f32>>>, last: Instant, converter: super::voice_capture::Converter }

#[cfg(windows)]
impl PadMic {
    /// Open only once its first sound is here, so "ready" is true when Jarvis says it.
    fn open() -> Option<Self> {
        let heard = Arc::new(Mutex::new(Vec::<f32>::new()));
        let into = heard.clone();
        let ear = crate::pad_audio::microphone(move |frame| {
            let mut heard = into.lock().unwrap_or_else(|e| e.into_inner());
            if heard.len() < 48_000 * 2 { heard.extend_from_slice(frame); }
        });
        let began = Instant::now();
        while heard.lock().unwrap_or_else(|e| e.into_inner()).is_empty() {
            if began.elapsed() > Duration::from_millis(1500) { return None; }
            std::thread::sleep(Duration::from_millis(5));
        }
        Some(Self { _ear: ear, heard, last: Instant::now(), converter: super::voice_capture::Converter::new(48_000, 1) })
    }

    fn take(&mut self) -> Result<Vec<f32>, u32> {
        let waiting = std::mem::take(&mut *self.heard.lock().unwrap_or_else(|e| e.into_inner()));
        if waiting.is_empty() { return if self.last.elapsed() > Duration::from_secs(2) { Err(0x8889_0004) } else { Ok(waiting) }; }
        self.last = Instant::now();
        Ok(waiting)
    }

    fn read(&mut self, out: &mut Vec<f32>) -> Result<(), u32> {
        let mut waiting = self.take()?;
        self.converter.push(&waiting, out);
        waiting.fill(0.0);
        Ok(())
    }
}

// ---- Speaking ----

static SAYING: AtomicU64 = AtomicU64::new(0);

/// Plays 48 kHz mono on the pad and waits for its end. Stops as soon as something newer is said, `core_pad_hush` is called or
/// the pad is gone. False: it did not play to its end.
#[cfg(windows)]
fn play(mut sound: Vec<f32>) -> bool {
    let mine = SAYING.fetch_add(1, Ordering::AcqRel) + 1;
    crate::pad_audio::speaker(true);
    let (began, mut given) = (Instant::now(), 0);
    let current = || SAYING.load(Ordering::Acquire) == mine;
    while given < sound.len() && current() && wireless() {
        let due = rules::due(began.elapsed().as_millis() as u64, sound.len());
        if due > given { crate::pad_audio::say(&sound[given..due]); given = due; }
        std::thread::sleep(Duration::from_millis(15));
    }
    let whole = given == sound.len();
    sound.fill(0.0);
    // What is still in the pad's own queue.
    let ends = Instant::now() + Duration::from_millis(420);
    while whole && current() && Instant::now() < ends { std::thread::sleep(Duration::from_millis(15)); }
    let whole = whole && current();
    if current() { crate::pad_audio::speaker(false); }
    whole
}

#[cfg(not(windows))]
fn play(_: Vec<f32>) -> bool { false }

/// At most a minute and a half of one answer.
const LONGEST: usize = 48_000 * 90;

#[derive(serde::Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct PadTalk {
    /// The rows are shown: Core's SDL is loaded, and the pad is on Bluetooth.
    pub ready: bool,
    pub wireless: bool,
    /// "game", "steam" or nothing.
    pub taken: Option<&'static str>,
}

#[tauri::command(async)]
pub fn core_pad_talk(app: AppHandle) -> PadTalk {
    if !ready() { return PadTalk::default(); }
    forget();
    let wireless = wireless();
    PadTalk { ready: true, wireless, taken: if wireless { taken_now(&app).map(|who| if who == rules::Taken::Steam { "steam" } else { "game" }) } else { None } }
}

/// One of Jarvis's answers, or a notice's sound: 48 kHz mono, 16-bit, base64. An error means the page plays it as always.
#[tauri::command(async)]
pub fn core_pad_say(app: AppHandle, pcm: String) -> Result<bool, String> {
    if !ready() || !wireless() || !switch(&app, "padSpeaker") { return Err("off".into()); }
    if taken_now(&app).is_some() { return Err("taken".into()); }
    if pcm.len() > LONGEST * 2 * 4 / 3 + 8 { return Err("too long".into()); }
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD.decode(pcm).map_err(|_| "unreadable".to_owned())?;
    Ok(play(bytes.chunks_exact(2).map(|pair| f32::from(i16::from_le_bytes([pair[0], pair[1]])) / 32_768.0).collect()))
}

#[tauri::command]
pub fn core_pad_hush() { SAYING.fetch_add(1, Ordering::AcqRel); #[cfg(windows)] crate::pad_audio::speaker(false); }

#[derive(serde::Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Tried { pub clear: bool, pub played: bool }

/// "Try both": three seconds of him from the pad's microphone, then back from its speaker. Nothing is kept and the switches are
/// not asked: trying comes before switching on. The level goes out as on the page (`core-mic-level`); `core-pad-try` says
/// when the playing back begins.
#[tauri::command(async)]
pub fn core_pad_try(app: AppHandle) -> Result<Tried, String> {
    use tauri::Emitter;
    if !ready() || !wireless() { return Err("none".into()); }
    if let Some(who) = taken_now(&app) { return Err(if who == rules::Taken::Steam { "steam" } else { "game" }.into()); }
    if super::mic::is_muted() { return Err("muted".into()); }
    #[cfg(windows)]
    {
        let Some(mut mic) = PadMic::open() else { crate::log::warn("[core:pad-talk] trial: no sound from the microphone"); return Err("silent".into()) };
        let (mut sound, mut meter, mut small) = (Vec::with_capacity(48_000 * 3), super::voice_capture::Meter::default(), Vec::new());
        let began = Instant::now();
        while sound.len() < 48_000 * 3 && began.elapsed() < Duration::from_secs(5) {
            let Ok(mut heard) = mic.take() else { break };
            mic.converter.push(&heard, &mut small);
            for level in meter.push(&small) { let _ = app.emit_to("main", "core-mic-level", level); }
            sound.extend_from_slice(&heard);
            heard.fill(0.0);
            small.fill(0.0);
            small.clear();
            std::thread::sleep(Duration::from_millis(15));
        }
        drop(mic);
        let peak = sound.iter().fold(0f32, |top, value| top.max(value.abs()));
        let clear = rules::clear(peak);
        // Made a little louder when he spoke softly, as Jarvis's ears do.
        super::voice_capture::normalise(&mut sound);
        let _ = app.emit_to("main", "core-pad-try", clear);
        let played = play(sound);
        crate::log::info(&format!("[core:pad-talk] trial: heard {} (loudest {peak:.3}), {}", if clear { "clearly" } else { "softly" }, if played { "played back" } else { "not played back" }));
        Ok(Tried { clear, played })
    }
    #[cfg(not(windows))]
    { let _ = app.emit_to("main", "core-pad-try", false); Err("none".into()) }
}

#[cfg(test)]
mod tests {
    use super::rules::*;

    #[test]
    fn only_cores_sdl_shows_the_rows() {
        assert!(sdl_is_cores("SDL-release-3.4.16-0-gfa2c02bb6 (core-dualsense-mic-1)"));
        assert!(!sdl_is_cores("SDL-release-3.4.16-0-gfa2c02bb6 (libsdl.org)"));
        assert!(!sdl_is_cores(""));
        // The marker in the code is the one the patch writes.
        assert!(include_str!("../../resources/SDL3-core.patch").contains(&format!("SDL_VENDOR_INFO=\"{MARKER}\"")));
    }

    #[test]
    fn both_switches_start_off() {
        use serde_json::json;
        assert!(!super::switched(None, "padMic"));
        assert!(!super::switched(Some(&json!({ "eternal": {} })), "padMic"));
        assert!(!super::switched(Some(&json!({ "padCallMicrophone": true })), "padMic"));
        assert!(super::switched(Some(&json!({ "eternal": { "padMic": true } })), "padMic"));
        assert!(!super::switched(Some(&json!({ "eternal": { "padMic": true } })), "padSpeaker"));
    }

    #[test]
    fn a_game_that_takes_it_is_told_once() {
        let (say, said) = notice(true, Some(Taken::Game), false);
        assert!(say && said);
        assert_eq!(notice(false, Some(Taken::Game), said), (false, true));
        assert_eq!(notice(false, None, true), (false, false));
        assert_eq!(notice(false, Some(Taken::Game), false), (false, false)); // it wasn't in use
        assert_eq!(notice(true, Some(Taken::Steam), false), (false, false));
        assert_eq!(taken(Some("steam")), Some(Taken::Steam));
        assert_eq!(taken(Some("game")), Some(Taken::Game));
        assert_eq!(taken(None), None);
    }

    #[test]
    fn it_takes_its_usual_place_in_an_order_made_before() {
        let order = |list: &[&str]| list.iter().map(|entry| entry.to_string()).collect::<Vec<_>>();
        assert_eq!(order_with_pad(&order(&["id:a", "dji", "id:b"])), order(&["id:a", "dji", "dualsense", "id:b"]));
        assert_eq!(order_with_pad(&order(&["id:a"])), order(&["dualsense", "id:a"]));
        assert_eq!(order_with_pad(&order(&["id:a", "dualsense"])), order(&["id:a", "dualsense"]));
        assert!(order_with_pad(&[]).is_empty()); // the default order names it
    }

    #[test]
    fn an_answer_is_handed_over_at_the_speed_it_plays() {
        assert_eq!(due(0, 480_000), 5760);
        assert_eq!(due(1000, 480_000), 53_760);
        assert_eq!(due(60_000, 480_000), 480_000);
    }
}
