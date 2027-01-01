// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! Temporary attenuation belongs to an independent helper, never to the curtain thread.
//! Session channel gains can persist in Windows. The helper owns every write, holds the
//! original COM session and restores on EOF (including parent death) or a lapsed heartbeat.
//! Neither endpoint volume nor the user's session volume/mute is ever written.
use std::{
    collections::HashSet,
    io::{BufRead, BufReader, Write},
    os::windows::{io::{FromRawHandle, OwnedHandle}, process::CommandExt},
    process::{ChildStdin, Command, Stdio},
    ptr::null,
    sync::mpsc::{self, Receiver, RecvTimeoutError, SyncSender},
    thread,
    time::{Duration, Instant},
};
use crate::sound_notes;
use windows::{
    core::Interface,
    Win32::{
        Media::Audio::{eRender, AudioSessionStateActive, IAudioSessionControl2, IAudioSessionManager2,
            IChannelAudioVolume, IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator, DEVICE_STATE_ACTIVE},
        System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED},
    },
};
use windows_sys::Win32::{
    Foundation::{GetLastError, ERROR_ALREADY_EXISTS},
    System::Threading::{CreateMutexW, CREATE_NO_WINDOW},
};

const PULSE: Duration = Duration::from_millis(300);
const EXPIRE: Duration = Duration::from_secs(2);
const FADE: Duration = Duration::from_millis(390);
const HELD: f32 = 0.001; // -60 dB, never a mute.

fn seek_delay(age: Duration, scan: Duration) -> Duration {
    // The first scan is immediate. Limit the cost of looking for a late session on
    // machines with many render devices, then stop enumerating entirely once held.
    let interval = if age < Duration::from_secs(2) { 12 } else { 28 };
    Duration::from_millis(interval).max((scan * 3).min(Duration::from_millis(80)))
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
struct Target { pid: u32, birth: u64 }

impl Target {
    fn valid(self) -> bool { self.pid > 4 && self.pid != std::process::id() && self.birth != 0 }
    fn live(self) -> bool {
        self.valid() && crate::launch_curtain::live_process_creation(self.pid) == Some(self.birth)
    }
}

/// The curtain supplies only a confirmed game created by this launch, never a resume or a client.
#[derive(Default)]
pub(crate) struct Duck {
    sender: Option<SyncSender<Target>>,
    last: Option<(Target, Instant)>,
    released: bool,
}

impl Duck {
    pub(crate) fn track(&mut self, pid: u32, birth: u64) {
        let target = Target { pid, birth };
        if self.released || !target.valid()
            || self.last.is_some_and(|(previous, at)| previous == target && at.elapsed() < PULSE) {
            return;
        }
        if self.sender.is_none() {
            let (tx, rx) = mpsc::sync_channel(1);
            if thread::Builder::new().name("launch-audio".into()).spawn(move || supervise(rx)).is_err() {
                self.release();
                return;
            }
            self.sender = Some(tx);
        }
        if let Some(tx) = &self.sender {
            match tx.try_send(target) {
                Ok(()) => self.last = Some((target, Instant::now())),
                Err(mpsc::TrySendError::Full(_)) => (),
                Err(mpsc::TrySendError::Disconnected(_)) => self.release(),
            }
        }
    }

    pub(crate) fn release(&mut self) {
        self.released = true;
        self.sender.take();
    }
}

impl Drop for Duck {
    fn drop(&mut self) { self.release(); }
}

fn supervise(rx: Receiver<Target>) {
    let Ok(mut target) = rx.recv() else { return };
    let Ok(exe) = std::env::current_exe() else { return };
    let Ok(mut child) = Command::new(exe).arg("--launch-audio").creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn() else { return };
    if let Some(mut pipe) = child.stdin.take() {
        loop {
            // Do not attenuate after a fast handoff that finished while the child started.
            match rx.try_recv() {
                Ok(latest) => target = latest,
                Err(mpsc::TryRecvError::Disconnected) => break,
                Err(mpsc::TryRecvError::Empty) => (),
            }
            if writeln!(pipe, "{} {}", target.pid, target.birth).is_err() { break; }
            let Ok(latest) = rx.recv_timeout(EXPIRE) else { break };
            target = latest;
        }
    }
    let _ = child.wait();
    sound_notes::look_again();
}

fn parse(line: &str) -> Option<Target> {
    let (pid, birth) = line.split_once(' ')?;
    let target = Target { pid: pid.parse().ok()?, birth: birth.parse().ok()? };
    target.valid().then_some(target)
}

fn claim(target: Target) -> Option<OwnedHandle> {
    // A second curtain must never take an already attenuated level as its baseline.
    let key: Vec<u16> = format!(r"Local\Aster.LaunchAudio.{}.{}", target.pid, target.birth)
        .encode_utf16().chain([0]).collect();
    unsafe {
        let handle = CreateMutexW(null(), 0, key.as_ptr());
        if handle.is_null() { return None; }
        let busy = GetLastError() == ERROR_ALREADY_EXISTS;
        let guard = OwnedHandle::from_raw_handle(handle);
        (!busy).then_some(guard)
    }
}

/// The other helper lets go of a game within a second of knowing it is under the launch window (`lower`).
fn claim_soon(target: Target) -> Option<OwnedHandle> {
    let start = Instant::now();
    loop {
        let lock = claim(target);
        if lock.is_some() || start.elapsed() >= Duration::from_secs(2) { return lock; }
        thread::sleep(Duration::from_millis(60));
    }
}

/// What Windows remembers a level by: the output and the program, the same at its next start.
fn lasting(control: &IAudioSessionControl2) -> Option<String> {
    unsafe {
        let id = control.GetSessionIdentifier().ok()?;
        if id.is_null() { return None; }
        let text = id.to_string().ok();
        CoTaskMemFree(Some(id.0.cast()));
        text.filter(|s| !s.is_empty() && !s.contains(['\n', '\r', '\t']))
    }
}

fn instance(control: &IAudioSessionControl2) -> Option<String> {
    unsafe {
        let id = control.GetSessionInstanceIdentifier().ok()?;
        if id.is_null() { return None; }
        let text = id.to_string().ok();
        CoTaskMemFree(Some(id.0.cast()));
        text.filter(|s| !s.is_empty())
    }
}

fn owns(control: &IAudioSessionControl2, pid: u32) -> bool { crate::voices::owner(control) == Some(pid) }

fn valid_levels(values: &[f32]) -> bool {
    (1..=32).contains(&values.len()) && values.iter().all(|v| (0.0..=1.0).contains(v))
}

// A changed channel no longer belongs to us. Restore the others without changing its new value.
fn adjusted(original: &[f32], expected: &[f32], current: &[f32], gain: f32) -> Option<Vec<f32>> {
    if original.len() != expected.len() || original.len() != current.len() || !valid_levels(current)
        || !valid_levels(original) || !valid_levels(expected) || !(HELD..=1.).contains(&gain) {
        return None;
    }
    Some(original.iter().zip(expected).zip(current).map(|((&base, &last), &now)| {
        if now == last { base * gain } else { now }
    }).collect())
}

fn gain_at(elapsed: Duration) -> f32 {
    let t = (elapsed.as_secs_f32() / FADE.as_secs_f32()).min(1.);
    if t >= 1. { return 1.; }
    HELD + (1. - HELD) * t * t * (3. - 2. * t)
}

struct Session {
    control: IAudioSessionControl2,
    volume: ISimpleAudioVolume,
    channels: IChannelAudioVolume,
    id: String,
    lasting: String,
    target: Target,
    original: Vec<f32>,
    expected: Vec<f32>,
    dirty: bool,
}

impl Session {
    fn find(devices: &IMMDeviceEnumerator, target: Target) -> Option<Self> {
        let mut found = None;
        unsafe {
            let outputs = devices.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE).ok()?;
            for d in 0..outputs.GetCount().ok()? {
                let device = outputs.Item(d).ok()?;
                let manager: IAudioSessionManager2 = device.Activate(CLSCTX_ALL, None).ok()?;
                let sessions = manager.GetSessionEnumerator().ok()?;
                for n in 0..sessions.GetCount().ok()? {
                    let item = sessions.GetSession(n).ok()?;
                    if item.GetState().ok()? != AudioSessionStateActive { continue; }
                    let control = item.cast::<IAudioSessionControl2>().ok()?;
                    if !owns(&control, target.pid) { continue; }
                    if found.is_some() { return None; }
                    found = Some(Self::of(control, target)?);
                }
            }
        }
        found
    }

    fn of(control: IAudioSessionControl2, target: Target) -> Option<Self> {
        unsafe {
            let volume = control.cast::<ISimpleAudioVolume>().ok()?;
            if volume.GetMute().ok()?.as_bool() || volume.GetMasterVolume().ok()? <= 0. { return None; }
            let channels = control.cast::<IChannelAudioVolume>().ok()?;
            let count = channels.GetChannelCount().ok()?;
            if !(1..=32).contains(&count) { return None; }
            let mut levels = vec![0.; count as usize];
            channels.GetAllVolumes(&mut levels).ok()?;
            if !valid_levels(&levels) || levels.iter().all(|&v| v == 0.) { return None; }
            let lasting = lasting(&control)?;
            let mut session = Self { id: instance(&control)?, lasting, control, volume, channels, target,
                expected: levels.clone(), original: levels, dirty: false };
            // Left low by a helper that could not put it back: the level it had then is its own.
            if let Some(was) = sound_notes::mine(&session.lasting).or_else(|| sound_notes::left().0.remove(&session.lasting)).filter(|was| sound_notes::lowered_from(was, &session.original)) {
                sound_notes::take(&session.lasting, &was);
                session.original = was;
                session.dirty = true;
            } else if session.original.iter().copied().fold(0f32, f32::max) <= HELD * 1.5 {
                // Core 3.4.0: no note, but no louder than the held -60 dB: what an earlier launch left when its restore
                // failed. Read as held, not as the game's own: the fade brings the game back to full instead.
                crate::log::warn("[core:launch-audio] the game's sound was still held from an earlier launch; bringing it back");
                session.original = session.original.iter().map(|&level| (level / HELD).min(1.)).collect();
                sound_notes::take(&session.lasting, &session.original);
                session.dirty = true;
            }
            Some(session)
        }
    }

    /// Every sound the PC is making now on any output, but for the programs in `left` and what is already `held`.
    fn every(devices: &IMMDeviceEnumerator, left: &HashSet<u32>, held: &[Self]) -> Vec<Self> {
        let mut found = Vec::new();
        unsafe {
            let Ok(outputs) = devices.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE) else { return found };
            for d in 0..outputs.GetCount().unwrap_or(0) {
                let Ok(sessions) = outputs.Item(d).and_then(|device| device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None))
                    .and_then(|manager| manager.GetSessionEnumerator()) else { continue };
                for n in 0..sessions.GetCount().unwrap_or(0) {
                    let Ok(control) = sessions.GetSession(n).and_then(|item| item.cast::<IAudioSessionControl2>()) else { continue };
                    if control.GetState().ok() != Some(AudioSessionStateActive) { continue; }
                    let Some(pid) = crate::voices::owner(&control).filter(|pid| !left.contains(pid)) else { continue };
                    let Some(birth) = crate::launch_curtain::live_process_creation(pid) else { continue };
                    let target = Target { pid, birth };
                    if !target.valid() { continue; }
                    if instance(&control).is_none_or(|id| held.iter().any(|own| own.id == id)) { continue; }
                    found.extend(Self::of(control, target));
                }
            }
        }
        found
    }

    fn active(&self) -> bool {
        self.target.live() && unsafe {
            self.control.GetState().ok() == Some(AudioSessionStateActive)
                && self.volume.GetMute().is_ok_and(|v| !v.as_bool())
                && self.volume.GetMasterVolume().is_ok_and(|v| v > 0.)
        }
    }

    fn read(&self) -> Option<Vec<f32>> {
        if !owns(&self.control, self.target.pid) || instance(&self.control).as_deref() != Some(self.id.as_str()) {
            return None;
        }
        let mut current = vec![0.; self.original.len()];
        unsafe { self.channels.GetAllVolumes(&mut current) }.ok()?;
        valid_levels(&current).then_some(current)
    }

    fn write(&mut self, gain: f32) -> bool {
        let Some(now) = self.read() else { return false };
        if now != self.expected { return false; }
        let Some(next) = adjusted(&self.original, &self.expected, &now, gain) else { return false };
        if !self.dirty && gain != 1. { sound_notes::take(&self.lasting, &self.original); self.dirty = true; }
        if unsafe { self.channels.SetAllVolumes(&next, null()) }.is_err() { return false; }
        self.expected = next;
        if self.dirty && gain == 1. { self.dirty = false; sound_notes::back(&self.lasting); }
        true
    }

    fn fade(&mut self) {
        let start = Instant::now();
        while self.dirty && self.active() {
            let gain = gain_at(start.elapsed());
            if !self.write(gain) || !self.dirty { break; }
            thread::sleep(Duration::from_millis(15));
        }
    }

    fn restore(&mut self) -> bool {
        if !self.dirty { return true; }
        // Keep using the exact retained session even if it just stopped rendering.
        // Never rediscover by PID or apply a snapshot to a replacement session.
        let Some(now) = self.read() else { return false };
        let Some(next) = adjusted(&self.original, &self.expected, &now, 1.) else { return false };
        for (i, (&old, &new)) in now.iter().zip(&next).enumerate() {
            if old != new && unsafe { self.channels.SetChannelVolume(i as u32, new, null()) }.is_err() {
                return false;
            }
        }
        self.dirty = false;
        sound_notes::back(&self.lasting);
        true
    }
}

/// Gives back their level to the sounds a helper had to leave low. True while some are still to come: their program is
/// closed, or their output is not there.
pub(crate) fn put_back(devices: &IMMDeviceEnumerator) -> bool {
    let (notes, busy) = sound_notes::left();
    if notes.is_empty() { return busy; }
    let (mut done, mut missed) = (Vec::new(), Vec::new());
    for control in crate::voices::every_sound(devices) {
        let Some(key) = lasting(&control).filter(|key| notes.contains_key(key)) else { continue };
        // The sounds of a program that was closed stay listed for a while: its level is given back once it is open again.
        let Some(target) = crate::voices::owner(&control).and_then(|pid|
            Some(Target { pid, birth: crate::launch_curtain::live_process_creation(pid)? })) else { continue };
        let restored = claim(target).and_then(|_lock| Session::of(control, target)?.restore().then_some(()));
        if restored.is_some() { done.push(key); } else { missed.push(key); }
    }
    done.retain(|key| !missed.contains(key));
    sound_notes::settled(&done);
    sound_notes::forget();
    busy || notes.keys().any(|key| !done.contains(key))
}

/// How long Aster waits for the helper: its first answer includes its own start.
const ANSWER: Duration = Duration::from_millis(1500);

/// The sound of a game at rest under the Control Center, held down while the game breathes for a moment.
/// Windows keeps these levels even after a restart of the PC, so here too a helper writes them, and puts them back
/// when Aster ends in any way. Like the finestra d'avvio's, it never writes the person's own volume or mute.
pub(crate) struct Hush { pipe: Option<ChildStdin>, answers: Receiver<bool> }

impl Hush {
    pub(crate) fn open(pid: u32, birth: u64) -> Option<Self> {
        if !(Target { pid, birth }).live() { return None; }
        let mut child = Command::new(std::env::current_exe().ok()?).arg("--breath-audio").creation_flags(CREATE_NO_WINDOW)
            .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().ok()?;
        let (mut pipe, said) = (child.stdin.take()?, child.stdout.take()?);
        let (tx, answers) = mpsc::channel();
        thread::Builder::new().name("breath-audio".into()).spawn(move || {
            for line in BufReader::new(said).lines() {
                let Ok(line) = line else { break };
                if tx.send(line == "down").is_err() { break; }
            }
            let _ = child.wait();
            sound_notes::look_again();
        }).ok()?;
        writeln!(pipe, "{pid} {birth}").ok()?;
        Some(Self { pipe: Some(pipe), answers })
    }

    /// The helper ended or stopped answering: another one is needed.
    pub(crate) fn lost(&self) -> bool { self.pipe.is_none() }

    /// Down while the returned value lives. `None` for a game that is silent now, or whose sound cannot be told apart
    /// with certainty: nothing is touched then.
    pub(crate) fn down(&mut self) -> Option<Hushed<'_>> {
        if self.ask("down") { Some(Hushed(self)) } else { None }
    }

    fn ask(&mut self, word: &str) -> bool {
        let Some(pipe) = self.pipe.as_mut() else { return false };
        if writeln!(pipe, "{word}").is_ok() {
            if let Ok(down) = self.answers.recv_timeout(ANSWER) { return down; }
        }
        // Closing the pipe is what makes the helper put the levels back.
        self.pipe = None;
        false
    }
}

pub(crate) struct Hushed<'a>(&'a mut Hush);
impl Drop for Hushed<'_> {
    fn drop(&mut self) { self.0.ask("up"); }
}

/// The helper: the sound is looked for at every breath, so a session or an output that came later counts too.
fn breathe(devices: &IMMDeviceEnumerator, rx: Receiver<String>) {
    let Some(target) = rx.recv_timeout(EXPIRE).ok().and_then(|line| parse(&line)) else { return };
    let Some(_lock) = claim(target) else { return };
    let mut held: Option<Session> = None;
    loop {
        // While the sound is down, silence from Aster is enough to put it back.
        let line = if held.is_some() { rx.recv_timeout(EXPIRE).ok() } else { rx.recv().ok() };
        let Some(line) = line else { break };
        // Dropping a session puts its levels back.
        drop(held.take());
        if line == "down" {
            held = Session::find(devices, target).and_then(|mut session| session.write(HELD).then_some(session));
        }
        if writeln!(std::io::stdout(), "{}", if held.is_some() { "down" } else { "up" }).is_err() { break; }
    }
}

pub fn watch_breath_audio() {
    if !crate::shell_ready::same_executable_parent() { return; }
    let (tx, rx) = mpsc::sync_channel(1);
    if thread::Builder::new().name("breath-watch".into()).spawn(move || {
        for line in std::io::stdin().lock().lines() {
            let Ok(line) = line else { break };
            if tx.send(line).is_err() { break; }
        }
    }).is_err() { return; }
    unsafe {
        if CoInitializeEx(None, COINIT_MULTITHREADED).is_err() { return; }
        if let Ok(devices) = CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL) {
            breathe(&devices, rx);
            sound_notes::finish();
        }
        CoUninitialize();
    }
}

/// How long the other sounds take to go down when a friend starts to speak, and to come back.
const LOWER: Duration = Duration::from_millis(160);
const RAISE: Duration = Duration::from_millis(520);
const STEP: Duration = Duration::from_millis(15);
/// Another sound can start while the others are held down.
const LOOK: Duration = Duration::from_secs(1);

/// From one level to another at an even pace: `over` is the time from full to silence.
fn step_to(now: f32, goal: f32, elapsed: Duration, over: Duration) -> f32 {
    let most = elapsed.as_secs_f32() / over.as_secs_f32();
    if (goal - now).abs() <= most { goal } else { now + most.copysign(goal - now) }
}

/// The time of a change towards `goal`: down at once, back without a jump.
fn pace(now: f32, goal: f32) -> Duration { if goal < now { LOWER } else { RAISE } }

/// Every sound of the PC while a friend speaks in a call (voice_duck.rs), held lower by a helper of its own for the
/// reason `Hush` has one: Windows keeps these levels, and they come back however Aster ends.
pub(crate) struct Lowered { pipe: ChildStdin }

impl Drop for Lowered { fn drop(&mut self) { sound_notes::look_again(); } }

impl Lowered {
    pub(crate) fn open() -> Option<Self> {
        let mut child = Command::new(std::env::current_exe().ok()?).arg("--voice-audio").creation_flags(CREATE_NO_WINDOW)
            .stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().ok()?;
        Some(Self { pipe: child.stdin.take()? })
    }

    /// `gain` times the level every sound has, but for the voices and the programs in `left`. Repeated while it is
    /// below 1. False when the helper is gone.
    pub(crate) fn set(&mut self, gain: f32, left: &[u32]) -> bool {
        let left: String = left.iter().take(MOST).map(|pid| format!(" {pid}")).collect();
        writeln!(self.pipe, "{gain}{left}").is_ok()
    }
}

const MOST: usize = 32;

fn parse_lowered(line: &str) -> Option<(f32, Vec<u32>)> {
    let mut words = line.split(' ');
    let gain: f32 = words.next()?.parse().ok()?;
    let left: Vec<u32> = words.map(|word| word.parse().ok()).collect::<Option<_>>()?;
    ((HELD..=1.).contains(&gain) && left.len() <= MOST).then_some((gain, left))
}

fn lower(devices: &IMMDeviceEnumerator, rx: Receiver<String>) {
    // Dropped after `held`: a program stays claimed until its level is back.
    let mut locks: Vec<(Target, OwnedHandle)> = Vec::new();
    let mut held: Vec<Session> = Vec::new();
    let mut own: Vec<u32> = Vec::new();
    let (mut gain, mut goal) = (1_f32, 1_f32);
    let (mut told, mut moved) = (Instant::now(), Instant::now());
    let mut looked: Option<Instant> = None;
    loop {
        let wait = if gain != goal { STEP } else if goal < 1. { PULSE } else { Duration::from_secs(3600) };
        let mut line = match rx.recv_timeout(wait) {
            Ok(line) => Some(line),
            Err(RecvTimeoutError::Timeout) => None,
            Err(RecvTimeoutError::Disconnected) => break,
        };
        while let Ok(next) = rx.try_recv() { line = Some(next); }
        if let Some(line) = line {
            let Some((level, left)) = parse_lowered(&line) else { break };
            told = Instant::now();
            goal = level;
            // A game that Aster has put to rest gets its level back at once.
            if goal < 1. && left != own { own = left; looked = None; }
        } else if told.elapsed() >= EXPIRE { goal = 1.; }
        if goal < 1. && looked.is_none_or(|at| at.elapsed() >= LOOK) {
            looked = Some(Instant::now());
            let left = crate::voices::left_alone(&crate::voices::programs(), &own);
            // A level somebody else wrote meanwhile is that sound's level now: it is taken again from there.
            held.retain(|session| !left.contains(&session.target.pid) && session.target.live() && session.read().as_ref() == Some(&session.expected));
            locks.retain(|(target, _)| held.iter().any(|session| session.target == *target));
            for mut session in Session::every(devices, &left, &held) {
                let target = session.target;
                if !locks.iter().any(|(known, _)| *known == target) {
                    // Another helper of Aster's is at work on this program: its level is not the person's now.
                    let Some(lock) = claim(target) else { continue };
                    locks.push((target, lock));
                }
                if session.write(gain) { held.push(session); }
            }
        }
        if gain != goal {
            gain = step_to(gain, goal, moved.elapsed().min(STEP * 3), pace(gain, goal));
            held.retain_mut(|session| session.write(gain));
        }
        moved = Instant::now();
        if gain == 1. && goal == 1. {
            held.clear();
            locks.clear();
            looked = None;
        }
    }
}

pub fn watch_voice_audio() {
    if !crate::shell_ready::same_executable_parent() { return; }
    let (tx, rx) = mpsc::channel();
    if thread::Builder::new().name("voice-watch".into()).spawn(move || {
        for line in std::io::stdin().lock().lines() {
            let Ok(line) = line else { break };
            if tx.send(line).is_err() { break; }
        }
    }).is_err() { return; }
    unsafe {
        if CoInitializeEx(None, COINIT_MULTITHREADED).is_err() { return; }
        if let Ok(devices) = CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL) {
            lower(&devices, rx);
            sound_notes::finish();
        }
        CoUninitialize();
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        for _ in 0..3 {
            if self.restore() { return; }
            thread::sleep(Duration::from_millis(18));
        }
    }
}

fn guard(devices: &IMMDeviceEnumerator, rx: Receiver<Target>) {
    let Ok(mut target) = rx.recv_timeout(EXPIRE) else { return };
    let Some(mut _lock) = claim_soon(target) else { return };
    let mut last = Instant::now();
    let mut seeking = last;
    let mut held: Option<Session> = None;
    let mut relinquished = false;
    loop {
        if last.elapsed() >= EXPIRE { break; }
        let scan = Instant::now();
        if !relinquished {
            if !target.live() {
                held.take();
                relinquished = true;
            } else if let Some(session) = &held {
                if !session.active() || session.read().as_ref() != Some(&session.expected) {
                    held.take();
                    relinquished = true;
                }
            } else if let Some(mut session) = Session::find(devices, target) {
                // Enumeration can outlast the curtain. Discard a superseded candidate.
                match rx.try_recv() {
                    Ok(next) => {
                        last = Instant::now();
                        if next != target {
                            let Some(lock) = claim_soon(next) else { break; };
                            _lock = lock;
                            target = next;
                            seeking = last;
                            continue;
                        }
                    }
                    Err(mpsc::TryRecvError::Disconnected) => break,
                    Err(mpsc::TryRecvError::Empty) => (),
                }
                if !session.active() || !session.write(HELD) { break; }
                held = Some(session);
            }
        }
        let delay = if held.is_some() || relinquished { PULSE } else { seek_delay(seeking.elapsed(), scan.elapsed()) };
        match rx.recv_timeout(delay) {
            Ok(next) => {
                last = Instant::now();
                if next != target {
                    held.take();
                    let Some(lock) = claim_soon(next) else { break; };
                    _lock = lock;
                    target = next;
                    seeking = last;
                    relinquished = false;
                }
            }
            Err(RecvTimeoutError::Disconnected) => break,
            Err(RecvTimeoutError::Timeout) => (),
        }
    }
    if let Some(mut session) = held { session.fade(); }
}

pub fn watch_launch_audio() {
    if !crate::shell_ready::same_executable_parent() { return; }
    let (tx, rx) = mpsc::sync_channel(1);
    if thread::Builder::new().name("launch-watch".into()).spawn(move || {
        for line in std::io::stdin().lock().lines() {
            let Ok(line) = line else { break; };
            let Some(target) = parse(&line) else { break; };
            if tx.send(target).is_err() { break; }
        }
    }).is_err() { return; }
    unsafe {
        if CoInitializeEx(None, COINIT_MULTITHREADED).is_err() { return; }
        if let Ok(devices) = CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL) {
            guard(&devices, rx);
            sound_notes::finish();
        }
        CoUninitialize();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seeking_starts_fast_and_backs_off_on_slow_devices() {
        let ms = Duration::from_millis;
        assert_eq!(seek_delay(ms(0), ms(1)), ms(12));
        assert_eq!(seek_delay(ms(2000), ms(1)), ms(28));
        assert_eq!(seek_delay(ms(0), ms(13)), ms(39));
        assert_eq!(seek_delay(ms(0), ms(200)), ms(80));
    }

    #[test]
    fn only_a_valid_pid_and_exact_birth_are_accepted() {
        for line in ["", "4 99", "123", "123 0", "0 55", "-1 2", "7 1 4", "1 tmp"] {
            assert_eq!(parse(line), None);
        }
        assert_eq!(parse(&format!("{} 202", std::process::id())), None);
        let pid = if std::process::id() == 4211 { 4212 } else { 4211 };
        assert_eq!(parse(&format!("{pid} 6789")), Some(Target { pid, birth: 6789 }));
    }

    #[test]
    fn a_lowered_line_names_a_level_and_what_keeps_its_own() {
        assert_eq!(parse_lowered("1"), Some((1., vec![])));
        assert_eq!(parse_lowered("0.35 4211 6789"), Some((0.35, vec![4211, 6789])));
        for line in ["", "0", "1.2", "NaN", "0.35 -4", "0.35 4211 x", "0.35  "] {
            assert_eq!(parse_lowered(line), None, "{line}");
        }
    }

    #[test]
    fn a_level_moves_evenly_and_never_passes_its_goal() {
        let ms = Duration::from_millis;
        assert_eq!(step_to(1., 0.35, ms(0), LOWER), 1.);
        assert_eq!(step_to(1., 0.35, ms(80), LOWER), 0.5);
        assert_eq!(step_to(1., 0.35, ms(400), LOWER), 0.35);
        assert_eq!(step_to(0.35, 1., ms(5000), RAISE), 1.);
        assert!(pace(1., 0.35) < pace(0.35, 1.));
    }

    #[test]
    fn release_is_terminal_idempotent_and_nonblocking() {
        let (sender, rx) = mpsc::sync_channel(1);
        let mut d = Duck { sender: Some(sender), ..Duck::default() };
        d.release();
        d.release();
        d.track(1000, 1000);
        assert!(d.sender.is_none());
        assert_eq!(rx.try_recv(), Err(mpsc::TryRecvError::Disconnected));
    }

    #[test]
    fn drop_also_closes_the_heartbeat_channel() {
        let (sender, rx) = mpsc::sync_channel(1);
        drop(Duck { sender: Some(sender), ..Duck::default() });
        assert_eq!(rx.try_recv(), Err(mpsc::TryRecvError::Disconnected));
    }

    #[test]
    fn fade_matches_the_curtain_and_preserves_surround_balance_and_silent_channels() {
        let original = [0., 0.1, 0.25, 0.75, 0.4, 1., 0.83, 0.5];
        let mut levels = adjusted(&original, &original, &original, HELD).unwrap();
        assert_eq!(levels[5], HELD);
        for ms in 0..=390 {
            let gain = gain_at(Duration::from_millis(ms));
            let next = adjusted(&original, &levels, &levels, gain).unwrap();
            assert!(next[5] >= levels[5] && next[5] <= 1.);
            assert_eq!(next[0], 0.);
            assert_eq!(next[2], next[5] * 0.25);
            levels = next;
        }
        assert_eq!(levels, original);
        assert_eq!(gain_at(Duration::from_secs(3)), 1.);
    }

    #[test]
    fn manual_channel_changes_win_even_during_release() {
        let original = [0.8, 0.6, 0.4];
        let last = adjusted(&original, &original, &original, HELD).unwrap();
        let now = [0., last[1], 0.75];
        assert_eq!(adjusted(&original, &last, &now, 1.).unwrap(), [0., 0.6, 0.75]);
        assert_eq!(adjusted(&original, &last, &now[..2], 1.), None);
        assert_eq!(adjusted(&original, &last, &[0., f32::NAN, 1.], 1.), None);
        assert_eq!(adjusted(&original, &last, &now, 0.), None);
    }
}
