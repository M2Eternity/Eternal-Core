// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! What the microphone hears, and what the PC is playing, in pieces of a tenth of a second at 16 kHz.
use super::engines::RATE;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use wasapi::{AudioClientProperties, Device, DeviceEnumerator, Direction, SampleType, StreamCategory, StreamMode, WasapiError, WaveFormat};
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::System::Com::CLSCTX_ALL;

const PIECE: usize = RATE / 10;

/// The chosen device, or Windows' own when there is no choice or it is not connected.
pub fn device(direction: Direction, chosen: Option<&str>) -> Result<(Device, bool), WasapiError> {
    let list = DeviceEnumerator::new()?;
    if let Some(device) = chosen.and_then(|id| list.get_device(id).ok()).filter(|device| matches!(device.get_state(), Ok(wasapi::DeviceState::Active))) {
        return Ok((device, false));
    }
    Ok((list.get_default_device(direction)?, true))
}

/// Closed when dropped.
pub struct Capture(Arc<AtomicBool>);

impl Drop for Capture {
    fn drop(&mut self) { self.0.store(true, Ordering::Release); }
}

impl Capture {
    pub fn microphone(chosen: Option<String>, send: impl Fn(Vec<f32>) + Send + 'static) -> Self { Self::open(Direction::Capture, chosen, send) }

    /// Everything the PC plays, to tell a voice in the room from one in a video.
    pub fn computer(send: impl Fn(Vec<f32>) + Send + 'static) -> Self { Self::open(Direction::Render, None, send) }

    fn open(from: Direction, chosen: Option<String>, send: impl Fn(Vec<f32>) + Send + 'static) -> Self {
        let closed = Arc::new(AtomicBool::new(false));
        let flag = closed.clone();
        let _ = std::thread::Builder::new().name("assistant-sound".into()).spawn(move || {
            if wasapi::initialize_mta().is_err() { return; }
            while !flag.load(Ordering::Acquire) {
                // A device unplugged, or changed in Windows: it is opened again on the one in use now.
                if listen(from, chosen.as_deref(), &flag, &send).is_err() { std::thread::sleep(Duration::from_millis(600)); }
            }
            wasapi::deinitialize();
        });
        Self(closed)
    }
}

fn listen(from: Direction, chosen: Option<&str>, closed: &AtomicBool, send: &impl Fn(Vec<f32>)) -> Result<(), WasapiError> {
    let (device, followed) = device(from, chosen)?;
    let id = device.get_id()?;
    let mut client = device.get_iaudioclient()?;
    // Windows' own cleaning of a voice, where the microphone has it. Without it the sound is taken as it is.
    if from == Direction::Capture { let _ = client.set_properties(AudioClientProperties::new().set_category(StreamCategory::Speech)); }
    let format = WaveFormat::new(32, 32, SampleType::Float, RATE, 1, None);
    client.initialize_client(&format, Direction::Capture, StreamMode::EventsShared { autoconvert: true, buffer_duration_hns: 0 }, None)?;
    let event = client.set_get_eventhandle()?;
    let reader = client.get_audiocaptureclient()?;
    let (mut bytes, mut samples) = (Vec::new(), Vec::with_capacity(PIECE * 2));
    let mut looked = Instant::now();
    client.start_stream()?;
    while !closed.load(Ordering::Acquire) {
        let _ = event.wait_for_event(100);
        while let Some(frames) = reader.get_next_packet_size()?.filter(|frames| *frames > 0) {
            bytes.resize(frames as usize * 4, 0);
            let (read, _) = reader.read_from_device(&mut bytes)?;
            if read == 0 { break; }
            samples.extend(bytes[..read as usize * 4].chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])));
        }
        while samples.len() >= PIECE { send(samples.drain(..PIECE).collect()); }
        if looked.elapsed() > Duration::from_secs(2) {
            looked = Instant::now();
            let (now, _) = self::device(from, chosen)?;
            if (followed || chosen.is_some()) && now.get_id()? != id { break; }
        }
    }
    client.stop_stream()
}

#[derive(Serialize, Deserialize)]
struct Before { id: String, level: f32, muted: bool }

fn control(device: &Device) -> windows::core::Result<IAudioEndpointVolume> { unsafe { device.as_immdevice().Activate(CLSCTX_ALL, None) } }

/// The microphone at its loudest while somebody is speaking to Aster. Dropped, it goes back to the level it had, unless
/// the person has moved it meanwhile.
pub struct Raised { file: PathBuf }

impl Raised {
    pub fn new(chosen: Option<&str>, file: &Path) -> Option<Self> {
        restore(file);
        let (device, _) = device(Direction::Capture, chosen).ok()?;
        let control = control(&device).ok()?;
        unsafe {
            let before = Before { id: device.get_id().ok()?, level: control.GetMasterVolumeLevelScalar().ok()?, muted: control.GetMute().ok()?.as_bool() };
            if before.level > 0.995 && !before.muted { return None; }
            // Written down first: whatever happens to Aster, the level is put back.
            std::fs::write(file, serde_json::to_vec(&before).ok()?).ok()?;
            let raised = Self { file: file.to_owned() };
            control.SetMasterVolumeLevelScalar(1.0, std::ptr::null()).ok()?;
            if before.muted { let _ = control.SetMute(false, std::ptr::null()); }
            Some(raised)
        }
    }
}

impl Drop for Raised {
    fn drop(&mut self) { restore(&self.file); }
}

/// Puts back a level left raised. Needs COM on this thread.
pub fn restore(file: &Path) {
    let Some(before) = std::fs::read(file).ok().and_then(|bytes| serde_json::from_slice::<Before>(&bytes).ok()) else { return };
    let Ok(device) = DeviceEnumerator::new().and_then(|list| list.get_device(&before.id)) else { return };
    let Ok(control) = control(&device) else { return };
    unsafe {
        if control.GetMasterVolumeLevelScalar().is_ok_and(|level| level > 0.995) {
            if control.SetMasterVolumeLevelScalar(before.level.clamp(0.0, 1.0), std::ptr::null()).is_err() { return; }
            if before.muted { let _ = control.SetMute(true, std::ptr::null()); }
        }
    }
    let _ = std::fs::remove_file(file);
}