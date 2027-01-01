// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! Plays the voice and the little sounds on the chosen output. The output is open only while there is something to play.
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};
use wasapi::{Direction, SampleType, StreamMode, WasapiError, WaveFormat};

#[derive(Clone)]
pub struct Sound { pub samples: Arc<Vec<f32>>, pub channels: usize }

pub enum Report { Level(f32), Over(u64) }

enum Order { Play(Sound, f32, Option<u64>), Loop(Sound, f32), Quiet, Output(Option<String>) }

pub struct Speaker(Sender<Order>);

struct Playing { sound: Sound, at: usize, gain: f32, fade: f32, leaving: bool, tag: Option<u64>, again: bool }

/// How long the output stays open after the last sound: the next one starts at once.
const LINGER: Duration = Duration::from_millis(1500);
const TOLD: Duration = Duration::from_millis(45);

impl Speaker {
    pub fn new(rate: usize, report: impl Fn(Report) + Send + 'static) -> Self {
        let (send, orders) = channel();
        let _ = std::thread::Builder::new().name("assistant-voice".into()).spawn(move || {
            if wasapi::initialize_mta().is_err() { return; }
            let (mut playing, mut output) = (Vec::new(), None);
            while let Ok(order) = orders.recv() {
                take(order, &mut playing, &mut output, &report);
                if !playing.is_empty() && play(rate, &orders, &mut playing, &mut output, &report).is_err() {
                    // Nothing to play on: whoever waits for the end of a sentence must not wait for ever.
                    for tag in playing.drain(..).filter_map(|one: Playing| one.tag) { report(Report::Over(tag)); }
                }
            }
            wasapi::deinitialize();
        });
        Self(send)
    }

    pub fn play(&self, sound: Sound, gain: f32, tag: Option<u64>) { let _ = self.0.send(Order::Play(sound, gain, tag)); }

    /// Over and over, the end joined to the beginning, until `quiet`.
    pub fn over_and_over(&self, sound: Sound, gain: f32) { let _ = self.0.send(Order::Loop(sound, gain)); }

    /// Everything fades out at once.
    pub fn quiet(&self) { let _ = self.0.send(Order::Quiet); }

    pub fn output(&self, id: Option<String>) { let _ = self.0.send(Order::Output(id)); }
}

fn take(order: Order, playing: &mut Vec<Playing>, output: &mut Option<String>, report: &impl Fn(Report)) -> bool {
    match order {
        Order::Play(sound, gain, tag) => playing.push(Playing { sound, at: 0, gain, fade: 1.0, leaving: false, tag, again: false }),
        Order::Loop(sound, gain) => playing.push(Playing { sound, at: 0, gain, fade: 1.0, leaving: false, tag: None, again: true }),
        Order::Quiet => for one in playing { one.leaving = true; if let Some(tag) = one.tag.take() { report(Report::Over(tag)); } },
        Order::Output(id) => { let moved = *output != id; *output = id; return moved; }
    }
    false
}

fn play(rate: usize, orders: &Receiver<Order>, playing: &mut Vec<Playing>, output: &mut Option<String>, report: &impl Fn(Report)) -> Result<(), WasapiError> {
    'output: loop {
        let (device, _) = super::microphone::device(Direction::Render, output.as_deref())?;
        let mut client = device.get_iaudioclient()?;
        let format = WaveFormat::new(32, 32, SampleType::Float, rate, 2, None);
        client.initialize_client(&format, Direction::Render, StreamMode::EventsShared { autoconvert: true, buffer_duration_hns: 0 }, None)?;
        let event = client.set_get_eventhandle()?;
        let writer = client.get_audiorenderclient()?;
        let step = 1.0 / (rate as f32 * 0.03);
        let (mut started, mut told, mut loudest, mut last) = (false, Instant::now(), 0.0f32, Instant::now());
        loop {
            loop {
                match orders.try_recv() {
                    Ok(order) => if take(order, playing, output, report) { client.stop_stream()?; continue 'output; },
                    Err(std::sync::mpsc::TryRecvError::Empty) => break,
                    Err(std::sync::mpsc::TryRecvError::Disconnected) => return client.stop_stream(),
                }
            }
            if playing.is_empty() {
                if last.elapsed() > LINGER { return client.stop_stream(); }
            } else { last = Instant::now(); }
            let frames = client.get_available_space_in_frames()? as usize;
            let mut bytes = Vec::with_capacity(frames * 8);
            for _ in 0..frames {
                let mut mix = [0.0f32; 2];
                for one in playing.iter_mut() {
                    let (samples, channels) = (&one.sound.samples, one.sound.channels);
                    let from = one.at * channels;
                    if from + channels > samples.len() { continue; }
                    if one.leaving { one.fade = (one.fade - step).max(0.0); }
                    for (side, out) in mix.iter_mut().enumerate() {
                        let value = samples[from + side.min(channels - 1)];
                        if one.tag.is_some() { loudest = loudest.max(value.abs()); }
                        *out += value * one.gain * one.fade;
                    }
                    one.at += 1;
                    if one.again && (one.at + 1) * channels > samples.len() { one.at = 0; }
                }
                for value in mix { bytes.extend(value.clamp(-1.0, 1.0).to_le_bytes()); }
            }
            writer.write_to_device(&bytes, None)?;
            if !started { client.start_stream()?; started = true; }
            playing.retain(|one| {
                let over = one.fade == 0.0 || !one.again && (one.at + 1) * one.sound.channels > one.sound.samples.len();
                if let Some(tag) = one.tag.filter(|_| over) { report(Report::Over(tag)); }
                !over
            });
            if told.elapsed() >= TOLD && playing.iter().any(|one| one.tag.is_some()) { report(Report::Level((loudest * 2.2).min(1.0))); loudest = 0.0; told = Instant::now(); }
            event.wait_for_event(200)?;
        }
    }
}

/// Waits for something at most this long; None when there will be nothing more.
pub fn next<T>(from: &Receiver<T>, longest: Duration) -> Option<Option<T>> {
    match from.recv_timeout(longest) { Ok(one) => Some(Some(one)), Err(RecvTimeoutError::Timeout) => Some(None), Err(RecvTimeoutError::Disconnected) => None }
}