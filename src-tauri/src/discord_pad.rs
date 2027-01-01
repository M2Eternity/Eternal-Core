// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! Discord calls through a DualSense connected over Bluetooth: its microphone goes to the hidden Discord page and the
//! friends' voices come from it (discord_pad.js, pad_audio.rs). Each is a choice in Settings > Audio, off by default.
use crate::pad_audio;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

static MICROPHONE: Mutex<Option<pad_audio::Microphone>> = Mutex::new(None);

/// What the page may use, looked up again every two seconds: a game opened during the call takes the microphone back.
#[derive(Default)]
pub(super) struct State { at: Option<Instant>, now: Value }

impl State {
    pub(super) fn read(&mut self, app: &AppHandle) -> &Value {
        if self.at.is_none_or(|at| at.elapsed() >= Duration::from_secs(2)) {
            self.at = Some(Instant::now());
            let (chosen, speaker) = (pad_audio::chosen(app, "padCallMicrophone"), pad_audio::chosen(app, "padCallSpeaker"));
            let microphone = chosen && pad_audio::microphone_state(app).is_ok();
            let speaker = speaker && crate::guide::dualsense_wireless();
            if !microphone { rest(); }
            if crate::eternal::aster_guards::DUALSENSE_SPEAKER_IN_CALLS { pad_audio::speaker(speaker); } // Core 4.1.0
            self.now = json!({ "chosen": chosen, "microphone": microphone, "speaker": speaker });
        }
        &self.now
    }
}

fn rest() {
    let gone = MICROPHONE.lock().unwrap_or_else(|error| error.into_inner()).take();
    drop(gone);
}

/// Something the page said. False: not about the pad.
pub(super) fn told(app: &AppHandle, text: &str) -> bool {
    match text {
        "aster-pad-rest" => rest(),
        "aster-pad-listen" => {
            let mut microphone = MICROPHONE.lock().unwrap_or_else(|error| error.into_inner());
            if microphone.is_some() || !pad_audio::chosen(app, "padCallMicrophone") { return true; }
            let (app, mut sound) = (app.clone(), Vec::<u8>::with_capacity(1920));
            *microphone = Some(pad_audio::microphone(move |frame| {
                sound.extend(frame.iter().flat_map(|value| ((value.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()));
                if sound.len() < 1920 { return; }
                let text = format!("aster-pad:{}", STANDARD.encode(&sound));
                sound.clear();
                post(&app, text);
            }));
        }
        _ => {
            let Some(sound) = text.strip_prefix("aster-pad-voice:") else { return false };
            if sound.len() > 8192 { return true; }
            let Ok(bytes) = STANDARD.decode(sound) else { return true };
            pad_audio::say(&bytes.chunks_exact(2).map(|pair| f32::from(i16::from_le_bytes([pair[0], pair[1]])) / 32768.0).collect::<Vec<_>>());
        }
    }
    true
}

/// The page is gone or loaded again: whoever comes next asks again.
pub(super) fn over() {
    rest();
    if crate::eternal::aster_guards::DUALSENSE_SPEAKER_IN_CALLS { pad_audio::speaker(false); } // Core 4.1.0
}

fn post(app: &AppHandle, text: String) {
    let Some(page) = app.get_webview(super::PANEL) else { return };
    let _ = page.with_webview(move |view| unsafe {
        if let Ok(core) = view.controller().CoreWebView2() { let _ = core.PostWebMessageAsString(&windows::core::HSTRING::from(text)); }
    });
}
