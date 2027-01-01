// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! The assistant's own process: it listens, understands and speaks, and gives everything back when it is done.
//! Aster writes one JSON line per order on its input and reads one per event from its output. When Aster is gone the
//! input ends, the microphone goes back to its level and the process with it.
use super::engines::{Ear, Italian, Spotter, RATE};
use super::microphone::{restore, Capture, Raised};
use super::sentence::{after_name, agreed, calls, corrected, foreign, halted, mend, ours, settle, tidy, titled, Words};
use super::sharp::Sharp;
use super::sound::Language;
use super::speaker::{next, Report, Sound, Speaker};
use super::understand::{plain, Meaning, Understanding};
use super::voice::{Recordings, Voice};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::io::Write;
use std::path::PathBuf;
use std::sync::mpsc::{channel, Receiver, Sender};
use std::time::{Duration, Instant};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Setup {
    /// The assistant's downloads.
    folder: PathBuf,
    /// The answers already recorded, downloaded with the voice.
    recordings: PathBuf,
    /// Aster's own little sounds.
    cues: PathBuf,
    language: String,
}

#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    input: Option<String>,
    output: Option<String>,
    voice: f32,
    sounds: f32,
    theme: String,
    /// Whether «Ehi Aster» calls it.
    wake: bool,
    /// How readily it answers to it, from 0 to 1.
    sense: Option<f32>,
}

/// A ringtone and how loud it plays, from 0 to 1.
#[derive(Clone, Deserialize)]
struct Ring { tone: String, volume: f32 }

#[derive(Deserialize)]
#[serde(tag = "do", rename_all = "camelCase")]
enum Order {
    Settings(Settings),
    /// What this PC has under each free word: games, friends, artists, outputs.
    Names { names: HashMap<String, Vec<String>> },
    /// A sentence for the assistant. `ring`: a timer or an alarm is over, and it rings until somebody speaks.
    Listen { #[serde(default)] ring: Option<Ring> },
    /// A ringtone over and over, to hear it; None ends it.
    Ringtone { #[serde(default)] ring: Option<Ring> },
    /// A sentence to write down; in a search it is nearly always a title.
    Dictate { #[serde(default)] search: bool },
    /// It ends here.
    Stop,
    /// Never mind.
    Cancel,
    /// The conversation is over: everything it needed is freed.
    Rest,
    /// The voice model is loaded ahead; `off` frees it at once.
    Warm { off: bool },
    /// `theme`: another one than the chosen, to hear it.
    Cue { name: String, #[serde(default)] theme: Option<String> },
    /// A tenth of a second from the DualSense connected over Bluetooth, which only Aster itself can read.
    Pad { sound: String },
    /// It can't be used now: the PC's microphone takes its place.
    PadGone,
    /// It can be used again.
    PadBack,
    Say { id: u64, text: String, #[serde(default)] plain: Option<String>, live: bool, keep: bool },
    Quiet,
}

enum In { Do(Order), Heard(Vec<f32>), Computer(Vec<f32>), Gone }

fn tell(event: Value) {
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{event}");
    let _ = out.flush();
}
pub(super) fn trouble(what: &str, why: &str) { tell(json!({ "event": "trouble", "what": what, "why": why })); }

/// The input that stands for the DualSense's own microphone over Bluetooth.
const PAD: &str = "dualsense";
/// Seconds without a voice after which it stops listening.
const QUIET: usize = 7;
const FRAME: usize = RATE / 50;
/// How long a ringtone takes before it starts again, in milliseconds. Every group of notes is followed by half a second of silence.
fn turn_of(tone: &str) -> usize {
    match tone { "box" => 2250, "dawn" | "bells" => 2400, "marimba" => 1860, "pulse" => 1500, _ => 2300 }
}
/// After this long the page is asked whether to go on.
const RING_TURN: Duration = Duration::from_secs(40);
/// How far from the name a writing of it may be when the full ear is asked.
const NAME: f32 = 0.45;
/// How long after a doubt the full ear is asked at the latest: the end of the name may still be on its way.
const DOUBT: usize = RATE * 45 / 100;
/// The voice has stopped: nothing in the last tenth and a half of a second beside how loud it was before.
fn hushed(sound: &[f32]) -> bool {
    let power = |piece: &[f32]| piece.iter().map(|v| v * v).sum::<f32>() / piece.len().max(1) as f32;
    let (before, last) = sound.split_at(sound.len().saturating_sub(RATE * 15 / 100));
    let loudest = before[before.len().saturating_sub(RATE * 3 / 2)..].chunks(FRAME * 2).map(power).fold(0.0, f32::max);
    // A tenth of the loudness is a hundredth of the power; a little more, for a room that is never silent.
    last.chunks(FRAME).all(|piece| power(piece) < loudest * 0.03)
}

/// Where the name ended, when some silence came after the voice already. `goes_on`: more was said after the name, which
/// takes about three quarters of a second.
fn voice_end(sound: &[f32], goes_on: bool) -> Option<usize> {
    let power = |piece: &[f32]| piece.iter().map(|v| v * v).sum::<f32>() / piece.len().max(1) as f32;
    let loudest = sound.chunks(FRAME * 2).map(power).fold(0.0, f32::max);
    if goes_on { return sound.chunks(FRAME).position(|piece| power(piece) >= loudest * 0.05).map(|first| (first * FRAME + RATE * 3 / 4).min(sound.len())); }
    let last = sound.chunks(FRAME).rposition(|piece| power(piece) >= loudest * 0.03)?;
    let end = ((last + 3) * FRAME).min(sound.len());
    (sound.len() - end > RATE / 20).then_some(end)
}

/// The ring taken off what the microphone hears. It repeats itself exactly, so what was heard one turn before is the ring
/// of now, a little moved and changed by the room: that much is learnt as it goes. A voice does not repeat itself, and stays.
struct Echo { past: Vec<f32>, ways: Vec<f32>, turn: usize }

impl Echo {
    const SIDE: usize = 32;

    /// `turn`: the milliseconds of the ringtone.
    fn new(turn: usize) -> Self {
        let mut ways = vec![0.0; Self::SIDE * 2 + 1];
        ways[Self::SIDE] = 1.0;
        Self { past: Vec::new(), ways, turn: RATE * turn / 1000 }
    }

    /// Silence for a little more than the first turn, while there is nothing to compare with.
    fn clean(&mut self, piece: &[f32]) -> Vec<f32> {
        let turn = self.turn;
        let long = turn + Self::SIDE;
        let out = piece.iter().map(|now| {
            self.past.push(*now);
            let at = self.past.len() - 1;
            if at < long { return 0.0; }
            let before = &self.past[at - long..=at - long + Self::SIDE * 2];
            let (mut said, mut power) = (0.0, 1e-3);
            for (way, v) in self.ways.iter().zip(before) { said += way * v; power += v * v; }
            let left = now - said;
            let step = 0.1 * left / power;
            for (way, v) in self.ways.iter_mut().zip(before) { *way += step * v; }
            // What is kept for the next turn is the ring, with little of what was said over it: or it would be heard again then.
            if at >= turn * 2 { self.past[at] = said + 0.12 * left; }
            if self.past.len() < turn + RATE * 45 / 100 { 0.0 } else { left }
        }).collect();
        // The count above stays past its end once it got there.
        let most = turn * 3;
        if self.past.len() > most * 2 { self.past.drain(..self.past.len() - most); }
        out
    }
}

/// A word said by the PC itself is looked for this far back.
const BACK: Duration = Duration::from_secs(4);

/// Said by the voice, on a thread of its own: a cancelled sentence never holds the rest.
enum Speech { Say { id: u64, text: String, plain: Option<String>, live: bool, keep: bool, gain: f32 }, Quiet, Warm(bool), Output(Option<String>) }

fn speak(mut voice: Voice, orders: Receiver<Speech>) {
    let speaker = Speaker::new(super::voice::RATE, |report| tell(match report {
        Report::Level(level) => json!({ "event": "level", "who": "aster", "level": level }),
        Report::Over(id) => json!({ "event": "spoken", "id": id }),
    }));
    let mut waiting: VecDeque<Speech> = VecDeque::new();
    loop {
        let order = match waiting.pop_front() {
            Some(order) => order,
            None => match next(&orders, Duration::from_secs(5)) { None => return, Some(None) => { voice.idle(); continue; } Some(Some(order)) => order },
        };
        match order {
            Speech::Quiet => speaker.quiet(),
            Speech::Output(id) => speaker.output(id),
            Speech::Warm(true) => if let Err(why) = voice.warm() { trouble("voice", &why); },
            Speech::Warm(false) => voice.rest(),
            Speech::Say { id, text, plain, live, keep, gain } => {
                let sound = voice.ready(&text, plain.as_deref(), live).or_else(|| {
                    if !live { return None; }
                    voice.live(&text, keep).map_err(|why| trouble("voice", &why)).ok().or_else(|| voice.ready(&text, plain.as_deref(), false))
                });
                // Sent away while it was being said.
                waiting.extend(orders.try_iter());
                if waiting.iter().any(|order| matches!(order, Speech::Quiet)) { tell(json!({ "event": "spoken", "id": id })); continue; }
                match sound {
                    Some(sound) => { tell(json!({ "event": "speaking", "id": id, "ms": sound.samples.len() / sound.channels * 1000 / super::voice::RATE })); speaker.play(sound, gain, Some(id)); }
                    // Nothing to say it with: the bubble says it.
                    None => tell(json!({ "event": "mute", "id": id })),
                }
            }
        }
    }
}

struct Sounds { all: Option<Recordings>, kept: HashMap<String, Sound>, speaker: Speaker }

/// A few words said on their own, with silence after them: as long as the name takes, or a little more.
#[derive(Default)]
struct Phrase { noise: f32, loud: usize, quiet: usize }

impl Phrase {
    fn over(&mut self, piece: &[f32]) -> bool {
        let mut over = false;
        for frame in piece.chunks(FRAME) {
            let level = (frame.iter().map(|v| v * v).sum::<f32>() / frame.len() as f32).sqrt();
            self.noise += (level - self.noise) * if level < self.noise { 0.3 } else if self.loud == 0 { 0.03 } else { 0.004 };
            if level > (self.noise * 3.0).max(0.004) { self.loud += 1; self.quiet = 0; }
            else if self.loud > 0 {
                self.quiet += 1;
                if self.quiet >= 15 { over |= (12..=80).contains(&self.loud); (self.loud, self.quiet) = (0, 0); }
            }
        }
        over
    }
}

struct Helper {
    language: Language,
    folder: PathBuf,
    settings: Settings,
    input: Receiver<In>,
    send: Sender<In>,
    waiting: VecDeque<Order>,
    microphone: Option<Capture>,
    /// The DualSense's microphone is open, and whether Aster has said that it can't be.
    pad: bool,
    pad_gone: bool,
    computer: Option<Capture>,
    raised: Option<Raised>,
    spotter: Option<Spotter>,
    /// While it rings: a word as short as «Stop», heard a second time.
    again: String,
    played: VecDeque<(Instant, Vec<f32>)>,
    /// The phrase was heard while the PC was playing something.
    doubt: Option<Instant>,
    /// The last seconds of the room, while nobody has called.
    recent: Vec<f32>,
    /// The second that ends with the name, and what was said right after it, while Aster was still on its way.
    after: Option<(Instant, Vec<f32>, Vec<f32>)>,
    /// It may have been the name: when, counted in what the microphone has given since.
    maybe: Option<usize>,
    /// The same moment on the clock.
    maybe_at: Option<Instant>,
    /// It was read once already, before its time.
    early: bool,
    /// What comes from the pad, held in the hands and far from the mouth, where the listener alone misses the name more often.
    phrase: Phrase,
    /// A short sentence ended this much sound ago, and the listener has not noticed the name in it.
    short: Option<usize>,
    /// How much was heard since the last one was read.
    read_ago: usize,
    /// More was said after the name, in the same breath.
    goes_on: bool,
    unsure: u8,
    /// The doubt was cleared up by the full ear, not by the listener alone.
    asked: bool,
    ear: Option<Ear>,
    second: Option<Italian>,
    sharp: Sharp,
    /// The last sentence Aster has said, and how much was heard since the last look for a «Stop».
    saying: String,
    unread: usize,
    ringing: Option<Echo>,
    rings: Speaker,
    it: Understanding,
    commands: Words,
    spoken: Words,
    known: Words,
    names: HashMap<String, Vec<String>>,
    speech: Sender<Speech>,
    sounds: Sounds,
    talking: bool,
}

/// The words of a sentence that begins at `from`. Said in one breath with the name, it is read with the name before it: cut
/// in the middle of a breath, the first words come out wrong.
fn read(ear: &mut Ear, called: &[f32], sound: &[f32], from: usize, language: Language) -> Vec<String> {
    if !called.is_empty() && from < RATE * 6 / 10 {
        if let Some(words) = after_name(ear.words(&[called, sound].concat()), language, NAME) { return words; }
    }
    ear.words(&sound[from..])
}

/// A quiet voice brought to the level the ears are used to.
fn level(sound: &[f32]) -> Vec<f32> {
    let gain = (0.5 / sound.iter().fold(0.001f32, |top, v| top.max(v.abs()))).clamp(1.0, 30.0);
    sound.iter().map(|v| v * gain).collect()
}

/// Two words alone are too short for the full ear, which may write nothing at all: without the silence around them and
/// said twice over, it gets them.
fn twice(sound: &[f32]) -> Vec<f32> {
    let loud = |piece: &[f32]| piece.iter().any(|v| v.abs() > 0.06);
    let pieces = sound.chunks(RATE / 20);
    let (Some(from), Some(to)) = (pieces.clone().position(loud), pieces.enumerate().filter(|(_, piece)| loud(piece)).map(|(at, _)| at).last()) else { return sound.to_vec() };
    let one = &sound[(from.saturating_sub(3)) * (RATE / 20)..((to + 4) * (RATE / 20)).min(sound.len())];
    let quiet = [0.0; RATE / 4];
    [&quiet, one, &quiet, one, &quiet].concat()
}
/// A slider's place as a gain: it grows the way an ear hears it.
fn loudness(place: f32, most: f32) -> f32 { place.clamp(0.0, 1.0).powf(1.6) * most }

impl Helper {
    fn new(setup: Setup, input: Receiver<In>, send: Sender<In>) -> Result<Self, String> {
        let language = Language::of(&setup.language).unwrap_or(Language::English);
        let texts = super::texts(language);
        let it = Understanding::read(language, texts.commands, texts.questions, texts.synonyms)?;
        let words = |text: &str| plain(text, language).into_iter().collect::<Words>();
        let commands = words(texts.commands);
        let spoken: Words = commands.iter().cloned().chain(words(texts.questions)).collect();
        let (speech, orders) = channel();
        let voice = Voice::new(language, &setup.folder, &setup.recordings);
        std::thread::Builder::new().name("assistant-speech".into()).spawn(move || speak(voice, orders)).map_err(|error| error.to_string())?;
        let sounds = Sounds { all: Recordings::open(&setup.cues).ok(), kept: HashMap::new(), speaker: Speaker::new(48_000, |_| {}) };
        restore(&setup.folder.join("microphone.json"));
        let sharp = Sharp::new(&setup.folder, language);
        Ok(Self {
            language, folder: setup.folder, settings: Settings::default(), input, send, waiting: VecDeque::new(), microphone: None, pad: false, pad_gone: false, computer: None,
            raised: None, spotter: None, again: String::new(), played: VecDeque::new(), doubt: None, recent: Vec::new(), after: None, maybe: None, maybe_at: None, early: false, phrase: Phrase::default(), short: None, read_ago: RATE, goes_on: false, unsure: 0, asked: false, ear: None, second: None, sharp,
            saying: String::new(), unread: 0, ringing: None, rings: Speaker::new(48_000, |_| {}), it, known: spoken.clone(), commands, spoken,
            names: HashMap::new(), speech, sounds, talking: false,
        })
    }

    fn run(&mut self) {
        loop {
            let event = match self.waiting.pop_front() {
                Some(order) => In::Do(order),
                None => match self.input.recv() { Ok(event) => event, Err(_) => return },
            };
            match event {
                In::Gone => return,
                In::Do(Order::Listen { ring }) => self.listen(None, ring),
                In::Do(Order::Dictate { search }) => self.listen(Some(search), None),
                In::Do(order) => self.act(order),
                In::Computer(piece) => {
                    self.played.push_back((Instant::now(), piece));
                    while self.played.front().is_some_and(|(at, _)| at.elapsed() > BACK) { self.played.pop_front(); }
                }
                In::Heard(piece) => self.standby(piece),
            }
        }
    }

    /// Nobody has called yet: only the phrase is listened for.
    fn standby(&mut self, piece: Vec<f32>) {
        if let Some((at, _, heard)) = &mut self.after {
            if self.doubt.is_some_and(|at| at.elapsed() >= Duration::from_millis(350)) {
                heard.extend(piece);
                self.doubt = None;
                return self.decide();
            }
            if at.elapsed() < Duration::from_secs(4) { heard.extend(piece); return; }
            self.after = None;
            if !self.talking { self.free(); }
        }
        if self.talking { return self.over(&piece); }
        if !self.settings.wake { self.recent.clear(); return; }
        let Some(spotter) = &mut self.spotter else { return };
        self.recent.extend_from_slice(&piece);
        let heard = spotter.called(&piece).is_some();
        self.asked = false;
        let short = self.pad && self.left_over(&piece, heard);
        let Some(spotter) = &mut self.spotter else { return };
        if !(heard && spotter.sure) {
            if heard && self.maybe.is_none() {
                (self.maybe, self.maybe_at, self.early) = (Some(0), Some(Instant::now()), false);
                // It takes as long to wake up as the end of the name takes to come: both at once.
                if self.ready().is_ok() { if let Some(ear) = &mut self.ear { let _ = ear.wake(); } }
            }
            if let Some(since) = &mut self.maybe { *since += piece.len(); }
            let alone = short && self.maybe.is_none();
            let soon = !alone && !self.early && self.maybe.is_some_and(|since| since < DOUBT) && hushed(&self.recent);
            if soon { self.early = true; }
            if !alone && !soon && self.maybe.is_none_or(|since| since < DOUBT) {
                if self.recent.len() > RATE * 6 { self.recent.drain(..self.recent.len() - RATE * 3); }
                return;
            }
            if !soon {
                self.maybe = None;
                if alone { self.maybe_at = None; }
                if let (false, Some(spotter)) = (alone, &mut self.spotter) { spotter.forget(); }
            }
            // Read with a little more tolerance the more readily it has to answer; what the listener did not notice at all, with little.
            let named = self.confirmed(if alone { NAME - 0.25 } else { NAME - 0.1 + self.sense() * 0.2 }, soon);
            // Counted from the end: on a slow PC the reading itself may take longer than the wait.
            if alone { self.read_ago = 0; }
            if !named {
                if !soon { self.maybe_at = None; }
                if alone && self.unsure < 12 { self.unsure += 1; trouble("call", "a short sentence from the controller was not the name"); }
                return;
            }
            self.asked = true;
        }
        self.maybe = None;
        let Some(spotter) = &mut self.spotter else { return };
        // The listener answers up to a second late, and who says it all in one breath is already in the middle of the
        // sentence: it hears the last two seconds again, to know where the name ends.
        spotter.forget();
        let mut last = std::mem::take(&mut self.recent);
        last.drain(..last.len().saturating_sub(RATE * 2));
        let all = last.len();
        last.resize(all + RATE * 6 / 10, 0.0);
        spotter.as_new();
        let end = spotter.called(&last).map_or(if self.asked { voice_end(&last[..all], self.goes_on) } else { None }.unwrap_or(all.saturating_sub(if self.asked { DOUBT } else { RATE / 2 })), |second| (second * RATE as f32) as usize).min(all);
        spotter.forget();
        self.after = Some((Instant::now(), last[end.saturating_sub(RATE)..end].to_vec(), last[end..all].to_vec()));
        self.played.retain(|(at, _)| at.elapsed() <= BACK);
        // With something playing, the last of it may still be on its way here.
        let since = self.maybe_at.take().filter(|_| self.asked).unwrap_or_else(Instant::now);
        if self.played.iter().any(|(_, piece)| piece.iter().any(|v| v.abs() > 0.002)) { self.doubt = Some(since); } else { self.decide(); }
    }

    /// The listener is not sure: the full ear reads the last seconds, and is freed again when it was nothing.
    /// `most`: how far from the name it may be. `soon`: it will be asked again in a moment.
    fn confirmed(&mut self, most: f32, soon: bool) -> bool {
        if self.ready().is_err() { return false; }
        let last = self.recent[self.recent.len().saturating_sub(RATE * 5 / 2)..].to_vec();
        let Some(ear) = &mut self.ear else { return false };
        let sound = twice(&level(&last));
        let words = ear.words(&sound);
        let mut yes = calls(&words, self.language, most);
        // The sound is there twice: what follows the name counts up to the next one.
        self.goes_on = yes && after_name(words, self.language, most).is_some_and(|rest| rest.len() > 1 && !calls(&rest[..2], self.language, most) && (rest[0].chars().count() > 3 || !calls(&rest[1..rest.len().min(3)], self.language, most)));
        if soon { return yes; }
        if !yes { if let Some(second) = &mut self.second { yes = calls(&second.words(&sound), self.language, most); } }
        if !yes { self.free(); }
        yes
    }

    /// The controller's microphone is far from the mouth, and the listener misses the name a little more often there. A short
    /// sentence it has left aside is read by the full ear, but only after the listener has had the time to notice it: the
    /// reading would hold it back. True when there is one to read.
    fn left_over(&mut self, piece: &[f32], heard: bool) -> bool {
        self.read_ago = self.read_ago.saturating_add(piece.len());
        if self.phrase.over(piece) { self.short = Some(0); }
        if heard || self.maybe.is_some() { self.short = None; }
        let Some(since) = &mut self.short else { return false };
        *since += piece.len();
        if *since < RATE * 45 / 100 || self.read_ago < RATE * 2 { return false; }
        self.short = None;
        true
    }

    /// The full ears give their memory back.
    fn free(&mut self) {
        if let Some(ear) = &mut self.ear { ear.rest(); }
        if let Some(second) = &mut self.second { second.rest(); }
    }

    /// The slider's place as the listener wants it: in the middle it already hears well.
    fn sense(&self) -> f32 {
        let place = self.settings.sense.unwrap_or(0.5).clamp(0.0, 1.0);
        if place < 0.5 { place * 1.7 } else { 0.85 + (place - 0.5) * 0.3 }
    }

    /// While Aster speaks or thinks a «Stop» is enough to end it: what is said over it is read twice a second, and only
    /// when somebody is speaking.
    fn over(&mut self, piece: &[f32]) {
        self.recent.extend_from_slice(piece);
        self.unread += piece.len();
        if self.recent.len() > RATE * 2 { self.recent.drain(..self.recent.len() - RATE * 2); }
        // The ring is followed all along, or the next listening would lose its place in it.
        if let Some(echo) = &mut self.ringing { echo.clean(piece); self.unread = 0; return; }
        if self.unread < RATE * 6 / 10 { return; }
        let fresh = self.recent.len().saturating_sub(self.unread);
        self.unread = 0;
        if self.recent[fresh..].iter().all(|v| v.abs() < 0.012) { return; }
        let Some(ear) = &mut self.ear else { return };
        let sound = twice(&self.recent);
        let mut stop = halted(&ear.words(&sound), &self.saying, self.language);
        if !stop { if let Some(second) = &mut self.second { stop = halted(&second.words(&sound), &self.saying, self.language); } }
        if stop {
            self.recent.clear();
            tell(json!({ "event": "stopped" }));
        }
    }

    /// Said by a video or a friend on the speakers: nobody in the room has called.
    fn decide(&mut self) {
        let Some(spotter) = &mut self.spotter else { return };
        let mut played: Vec<f32> = self.played.iter().flat_map(|(_, piece)| piece.iter().copied()).collect();
        // The listener answers a little after the end of the phrase.
        played.resize(played.len() + RATE * 12 / 10, 0.0);
        spotter.as_new();
        let mut own = !self.played.is_empty() && played.chunks(RATE / 10).any(|piece| spotter.called(piece).is_some() && spotter.sure);
        spotter.as_new();
        // As much of it as was read of the room, or the reading would take longer than the call.
        let last = &played[played.len().saturating_sub(RATE * 37 / 10)..];
        if !own && self.asked && !self.played.is_empty() { own = self.ear.as_mut().is_some_and(|ear| calls(&ear.words(&level(last)), self.language, NAME)); }
        if own { self.after = None; self.free(); tell(json!({ "event": "ignored" })); return; }
        tell(json!({ "event": "called", "read": self.asked, "pad": self.pad }));
    }

    fn act(&mut self, order: Order) {
        match order {
            Order::Settings(settings) => {
                let moved = self.settings.input != settings.input;
                if self.settings.sense != settings.sense { self.spotter = None; }
                let _ = self.speech.send(Speech::Output(settings.output.clone()));
                self.sounds.speaker.output(settings.output.clone());
                self.settings = settings;
                if moved {
                    self.shut();
                    self.pad_gone = false;
                    if !self.talking { (self.maybe, self.maybe_at, self.short, self.phrase) = (None, None, None, Phrase::default()); self.recent.clear(); self.free(); }
                }
                self.attend();
            }
            Order::Names { names } => {
                for (slot, names) in names { self.it.know(&slot, slot == "music", names.iter().map(String::as_str)); self.names.insert(slot, names); }
                self.known = self.spoken.iter().cloned().chain(self.names.values().flatten().flat_map(|name| plain(name, self.language))).collect();
            }
            Order::Rest => {
                self.talking = false;
                self.quiet_ring();
                self.sharp.rest();
                self.saying.clear();
                self.recent.clear();
                (self.maybe, self.maybe_at, self.short) = (None, None, None);
                (self.phrase.loud, self.phrase.quiet) = (0, 0);
                self.after = None;
                self.doubt = None;
                self.raised = None;
                self.free();
                // The controller may be free again.
                if self.pad_gone { self.pad_gone = false; self.shut(); }
                self.attend();
                tell(json!({ "event": "resting" }));
            }
            Order::Warm { off } => { let _ = self.speech.send(Speech::Warm(!off)); }
            Order::Cue { name, theme } => self.cue(&name, theme.as_deref()),
            // While an alarm rings the list of ringtones has no say.
            Order::Ringtone { ring } => if !self.talking { self.quiet_ring(); if let Some(ring) = ring { self.ring(&ring); } }
            Order::Say { id, text, plain, live, keep } => {
                if !self.talking { self.quiet_ring(); }
                let gain = loudness(self.settings.voice, 1.25);
                self.saying = format!("{text} {}", plain.as_deref().unwrap_or_default());
                self.recent.clear();
                let _ = self.speech.send(Speech::Say { id, text, plain, live, keep, gain });
            }
            Order::Quiet => { let _ = self.speech.send(Speech::Quiet); self.sounds.speaker.quiet(); self.quiet_ring(); }
            Order::PadGone => if self.pad {
                self.pad = false;
                self.pad_gone = true;
                if !self.talking { (self.maybe, self.maybe_at, self.short, self.phrase) = (None, None, None, Phrase::default()); self.recent.clear(); self.free(); }
                self.attend();
            }
            // In the middle of a conversation the change waits for its end.
            Order::PadBack => if self.pad_gone && !self.talking { self.pad_gone = false; self.recent.clear(); self.microphone = None; self.attend(); }
            Order::Pad { .. } | Order::Listen { .. } | Order::Dictate { .. } | Order::Stop | Order::Cancel => {}
        }
    }

    fn shut(&mut self) {
        self.microphone = None;
        if self.pad { self.pad = false; tell(json!({ "event": "pad", "on": false })); }
    }

    /// The chosen microphone as Windows knows it.
    fn input(&self) -> Option<String> { self.settings.input.clone().filter(|id| id != PAD) }

    /// The microphone is open only while somebody is talking to Aster or while «Ehi Aster» is on.
    fn attend(&mut self) {
        if self.talking || self.settings.wake {
            if self.settings.input.as_deref() == Some(PAD) && !self.pad_gone {
                if !self.pad { self.pad = true; tell(json!({ "event": "pad", "on": true })); }
            } else if self.microphone.is_none() {
                let send = self.send.clone();
                self.microphone = Some(Capture::microphone(self.input(), move |piece| { let _ = send.send(In::Heard(piece)); }));
            }
        } else { self.shut(); }
        if !self.settings.wake { self.spotter = None; self.computer = None; self.played.clear(); return; }
        if self.spotter.is_none() {
            match Spotter::new(&self.folder.join("ear-engine"), &self.folder.join("call"), self.language, self.sense()) {
                Ok(spotter) => self.spotter = Some(spotter),
                Err(why) => { trouble("call", &why); return; }
            }
        }
        if self.talking { self.computer = None; self.played.clear(); if let Some(spotter) = &mut self.spotter { spotter.forget(); } }
        else if self.computer.is_none() {
            let send = self.send.clone();
            self.computer = Some(Capture::computer(move |piece| { let _ = send.send(In::Computer(piece)); }));
        }
    }

    /// It rings over and over, one turn joined to the next, until somebody stops it.
    fn ring(&mut self, ring: &Ring) {
        if self.ringing.is_some() { return; }
        let Some(all) = &mut self.sounds.all else { return };
        let Some((tone, sound)) = [ring.tone.as_str(), &self.settings.theme].into_iter().find_map(|tone| Some((tone, all.get(&format!("{tone}-ring"))?))) else { return };
        let long = turn_of(tone);
        let mut turn = sound.samples.to_vec();
        turn.resize(48 * long * sound.channels, 0.0);
        self.rings.output(self.settings.output.clone());
        self.rings.over_and_over(Sound { samples: std::sync::Arc::new(turn), channels: sound.channels }, loudness(ring.volume, 1.5));
        self.ringing = Some(Echo::new(long));
    }

    fn quiet_ring(&mut self) { if self.ringing.take().is_some() { self.rings.quiet(); } }

    fn cue(&mut self, name: &str, theme: Option<&str>) {
        let name = format!("{}-{name}", theme.unwrap_or(&self.settings.theme));
        if !self.sounds.kept.contains_key(&name) {
            let Some(sound) = self.sounds.all.as_mut().and_then(|all| all.get(&name)) else { return };
            self.sounds.kept.insert(name.clone(), sound);
        }
        self.sounds.speaker.play(self.sounds.kept[&name].clone(), loudness(self.settings.sounds, 1.5), None);
    }

    fn ready(&mut self) -> Result<(), String> {
        let threads = std::thread::available_parallelism().map_or(2, |n| (n.get() / 2).clamp(2, 4)) as i32;
        if self.ear.is_none() { self.ear = Some(Ear::new(&self.folder.join("ear-engine"), &self.folder.join("ear.bin"), threads)?); }
        if self.language == Language::Italian && self.second.is_none() {
            // Without it the first ear is still enough for nearly everything.
            match Italian::new(&self.folder.join("ear-engine"), &self.folder.join("ear-it"), threads) { Ok(second) => self.second = Some(second), Err(why) => trouble("second", &why) }
        }
        Ok(())
    }

    /// `dictation`: a sentence to write down, and whether it is for a search.
    fn listen(&mut self, dictation: Option<bool>, ring: Option<Ring>) {
        // A ringtone that was only being tried gives way to the alarm, with its own sound and volume.
        if !self.talking { self.quiet_ring(); }
        self.talking = true;
        self.recent.clear();
        // It goes on through one listening after another.
        if let Some(ring) = &ring { self.ring(ring); } else { self.quiet_ring(); self.sharp.warm(); }
        let ring = ring.is_some();
        self.doubt = None;
        self.attend();
        if self.raised.is_none() && !self.pad { self.raised = Raised::new(self.input().as_deref(), &self.folder.join("microphone.json")); }
        if let Err(why) = self.ready() { trouble("ear", &why); tell(json!({ "event": "deaf" })); return; }
        let (name, before) = self.after.take().map(|(_, name, heard)| (name, heard)).unwrap_or_default();
        let Some((mut words, sound, breath)) = self.sentence(&name, before, dictation.is_some(), ring) else { return };
        let first = words.clone();
        // Whether the ear that knows names has read it too, and with one of those names in it.
        let mut again = None;
        if !ring {
            // A command made only of words known here needs nothing more; the rest is heard again knowing the names it may have.
            let clear = self.it.meaning(&words.join(" ")) != Meaning::Unknown && words.iter().flat_map(|word| plain(word, self.language)).all(|word| self.spoken.contains(&word));
            if !clear { if let Some((better, named)) = self.sharper(&words, &name, &sound, breath, dictation.is_none()) { words = mend(better, self.language, dictation.is_some()); again = Some(named); } }
        }
        if let Some(search) = dictation {
            let words = titled(words, self.it.names("game"), search, &self.spoken, self.language);
            tell(json!({ "event": "dictated", "text": words.join(" ") }));
            return;
        }
        let mut heard = words.join(" ");
        let mut meaning = self.it.meaning(&heard);
        if meaning == Meaning::Unknown && first != words {
            let text = first.join(" ");
            let other = self.it.meaning(&text);
            if other != Meaning::Unknown { (words, heard, meaning) = (first.clone(), text, other); }
        }
        if let (Meaning::Unknown, Some(second)) = (&meaning, &mut self.second) {
            let other = mend(second.words(&sound), self.language, false);
            let text = other.join(" ");
            let better = self.it.meaning(&text);
            if better != Meaning::Unknown { (words, heard, meaning) = (other, text, better); }
            else if again == Some(false) {
                // Nothing here can tell a name of the world from a mistake: what most of the readings say stays.
                words = agreed(vec![first, words, other], &self.spoken, self.language);
                heard = words.join(" ");
            }
            // Of two sentences without a meaning, the one made of words known here stays.
            else if again.is_none() && !other.is_empty() && !ours(&words, &self.spoken, self.language) { (words, heard) = (other, text); }
        }
        else if meaning == Meaning::Unknown && again == Some(false) {
            // The other languages have two ears: the one that knows names has found none here, and only writes them its own way.
            words = agreed(vec![first, words], &self.spoken, self.language);
            heard = words.join(" ");
        }
        let mut event = json!({ "event": "heard", "said": heard });
        let mut names: Vec<&str> = vec![];
        match &meaning {
            Meaning::Command { intent, details, ask, or } => {
                names = details.iter().filter(|(slot, _)| self.names.contains_key(slot)).map(|(_, value)| value.as_str()).collect();
                event["intent"] = json!(intent);
                event["details"] = details.iter().map(|(slot, value)| (slot.clone(), json!(value))).collect::<serde_json::Map<_, _>>().into();
                event["ask"] = json!(ask);
                event["or"] = json!(or);
            }
            Meaning::Question { id, answers } => { event["question"] = json!(id); event["answers"] = json!(answers); }
            Meaning::Unknown => {}
        }
        if ring { event["again"] = json!(std::mem::take(&mut self.again)); }
        event["text"] = json!(tidy(&corrected(&words, &names, self.language).join(" "), &self.known, &self.commands, self.language, meaning == Meaning::Unknown));
        tell(event);
    }

    /// The sentence heard by the ear that knows names. `breath`: said in one breath with the call, which is read before it.
    fn sharper(&self, first: &[String], called: &[f32], sound: &[f32], breath: bool, world: bool) -> Option<(Vec<String>, bool)> {
        let own: Vec<&[super::sound::Name]> = self.names.keys().map(|slot| self.it.names(slot)).collect();
        if breath && !called.is_empty() {
            let named: Vec<String> = ["Ehi", "Aster,"].into_iter().map(str::to_owned).chain(first.iter().cloned()).collect();
            let (all, has) = self.sharp.words(&[called, sound].concat(), &named, &own, world)?;
            if let Some(words) = after_name(all, self.language, NAME).filter(|words| !words.is_empty()) { return Some((words, has)); }
        }
        self.sharp.words(sound, first, &own, world)
    }

    /// One sentence, from the first sound to the silence after it. None: called off, or nothing was said.
    /// `called`: the sound of the name, when the sentence follows it; the last answer says whether it was one breath with it.
    fn sentence(&mut self, called: &[f32], mut all: Vec<f32>, dictation: bool, ring: bool) -> Option<(Vec<String>, Vec<f32>, bool)> {
        let (mut seen, mut noise, mut loud, mut first, mut last_loud): (usize, f32, usize, Option<usize>, usize) = (0, 0.004, 0, None, 0);
        let (mut screen, mut before, mut read_at): (Vec<String>, Vec<String>, usize) = (vec![], vec![], 0);
        // Who dictates thinks between one word and the next: more time before it counts as the end.
        // And a room full of people never holds the ringing for long.
        let (breath, longest) = if dictation { (15, 30) } else if ring { (6, 4) } else { (9, 15) };
        let began = Instant::now();
        // The end of «Aster» may still be in there: alone, it is not a sentence.
        let name = if all.is_empty() { 0 } else { RATE / 5 };
        self.ear.as_mut()?.wake().map_err(|why| { trouble("ear", &why); tell(json!({ "event": "deaf" })); }).ok()?;
        loop {
            if ring && first.is_none() && loud == 0 {
                if began.elapsed() > RING_TURN { tell(json!({ "event": "silence" })); return None; }
                // Nobody has spoken: what was heard is not needed any more.
                if all.len() > RATE * 3 { all.clear(); (seen, last_loud, read_at) = (0, 0, 0); }
            }
            let mut over = false;
            let mut event = match self.input.recv_timeout(Duration::from_secs(4)) {
                Ok(event) => Some(event),
                Err(_) => { tell(json!({ "event": "deaf" })); return None; }
            };
            while let Some(one) = event {
                match one {
                    In::Heard(piece) => {
                        let piece = match &mut self.ringing { Some(echo) => echo.clean(&piece), None => piece };
                        let level = piece.iter().fold(0.0f32, |top, v| top.max(v.abs()));
                        tell(json!({ "event": "level", "who": "person", "level": (level * 2.6).min(1.0) }));
                        all.extend(piece);
                    }
                    // Called while a sentence is being written down: the dictation gives way.
                    In::Do(Order::Listen { ring }) if dictation => { self.waiting.push_back(Order::Listen { ring }); return None; }
                    In::Computer(_) | In::Do(Order::Listen { .. } | Order::Dictate { .. }) => {}
                    In::Do(Order::Stop) => over = true,
                    In::Do(Order::Cancel) => return None,
                    In::Do(Order::Rest) => { self.waiting.push_back(Order::Rest); return None; }
                    In::Do(order) => self.act(order),
                    In::Gone => { let _ = self.send.send(In::Gone); return None; }
                }
                event = self.input.try_recv().ok();
            }
            while seen + FRAME <= all.len() {
                let level = (all[seen..seen + FRAME].iter().map(|v| v * v).sum::<f32>() / FRAME as f32).sqrt();
                seen += FRAME;
                // The ring is not known yet: nothing to learn from.
                if level == 0.0 && ring { continue; }
                // The room is learnt quickly when it gets quieter and slowly when it gets louder.
                // Right after the name somebody is already talking: that is no room.
                noise += (level - noise) * if level < noise { 0.3 } else if seen <= name { 0.0 } else if first.is_none() { 0.03 } else { 0.002 };
                if seen > name && level > (noise * 3.0).max(0.006) {
                    loud += 1;
                    last_loud = seen;
                    if loud >= 4 && first.is_none() { first = Some(seen.saturating_sub(FRAME * 4 + RATE * 3 / 10)); }
                } else { loud = loud.saturating_sub(1); }
            }
            let Some(from) = first else {
                if over || !ring && all.len() > RATE * QUIET { tell(json!({ "event": "silence" })); return None; }
                continue;
            };
            let ear = self.ear.as_mut()?;
            let pause = all.len().saturating_sub(last_loud);
            // A breath in the middle of a sentence is shorter than this; a sentence still without words gets more time.
            if over || pause > RATE * if screen.len() < 2 { breath.max(13) } else { breath } / 10 || all.len() - from > RATE * longest {
                let to = (last_loud + RATE * 7 / 20).min(all.len());
                let mut words = mend(read(ear, called, &all[..to], from, self.language), self.language, dictation);
                // A «sì» can be too short for the first ear.
                if words.is_empty() || dictation && foreign(&words, self.language) {
                    let again = self.second.as_mut().map(|second| mend(second.words(&all[from..to]), self.language, dictation)).unwrap_or_default();
                    if !again.is_empty() { words = again; }
                }
                // «Stop» alone is too short to be written down well: said twice over, one of the ears gets it.
                if ring && last_loud - from < RATE * 12 / 10 {
                    let sound = twice(&level(&all[from..to]));
                    let mut again = ear.words(&sound);
                    if let Some(second) = self.second.as_mut().filter(|_| !halted(&again, "", self.language)) { again.extend(second.words(&sound)); }
                    self.again = again.join(" ");
                    if words.is_empty() { words = again; }
                }
                if words.is_empty() {
                    if over || !ring && all.len() > RATE * (QUIET + 3) { tell(json!({ "event": "silence" })); return None; }
                    first = None;
                    loud = 0;
                    continue;
                }
                return Some((words, all[from..to].to_vec(), from < RATE * 6 / 10));
            }
            // The first words of a dictation can come out in another language: a moment more before they are shown.
            let early = dictation && screen.is_empty() && all.len() - from < RATE * 12 / 10;
            if !early && all.len() - read_at.max(from) >= RATE * 3 / 10 && pause < RATE * 4 / 10 {
                read_at = all.len();
                // Over the ring a «Stop» is looked for on its own, without waiting for the end of a sentence.
                if ring {
                    let sound = twice(&level(&all[all.len().saturating_sub(RATE * 13 / 10)..]));
                    let mut stop = halted(&ear.words(&sound), "", self.language);
                    if !stop { if let Some(second) = &mut self.second { stop = halted(&second.words(&sound), "", self.language); } }
                    if stop { self.again = "stop".into(); return Some((vec!["Stop".into()], all[from..].to_vec(), false)); }
                }
                let mut now = read(ear, called, &all, from, self.language);
                if now.len() > 1 { now = mend(now, self.language, dictation); }
                if if dictation { foreign(&now, self.language) } else { !ours(&now, &self.spoken, self.language) } { continue; }
                let shown = settle(&screen, &now, &before, self.language);
                before = now;
                if shown != screen && !shown.is_empty() {
                    screen = shown;
                    tell(json!({ "event": "words", "text": screen.join(" ") }));
                }
            }
        }
    }
}

/// The body of the process. Returns when its input ends.
pub fn run() {
    let mut first = String::new();
    if std::io::stdin().read_line(&mut first).is_err() { return; }
    let Ok(setup) = serde_json::from_str::<Setup>(&first) else { return };
    let initialized = wasapi::initialize_mta().is_ok();
    let (send, input) = channel();
    let orders = send.clone();
    std::thread::spawn(move || {
        for line in std::io::stdin().lines().map_while(Result::ok) {
            match serde_json::from_str::<Order>(&line) {
                Ok(Order::Pad { sound }) => {
                    let Ok(bytes) = STANDARD.decode(sound) else { continue };
                    if orders.send(In::Heard(bytes.chunks_exact(2).map(|pair| f32::from(i16::from_le_bytes([pair[0], pair[1]])) / 32768.0).collect())).is_err() { return; }
                }
                Ok(order) => if orders.send(In::Do(order)).is_err() { return; },
                Err(why) => trouble("order", &why.to_string()),
            }
        }
        let _ = orders.send(In::Gone);
    });
    match Helper::new(setup, input, send) {
        Ok(mut helper) => { tell(json!({ "event": "ready" })); helper.run(); }
        Err(why) => trouble("texts", &why),
    }
    if initialized { wasapi::deinitialize(); }
}