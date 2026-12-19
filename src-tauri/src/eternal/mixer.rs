//! The volume mixer of Core's Audio widget: each app playing on the current output, with its own level,
//! the same per-app volume Windows' Volume mixer shows. Core's own sounds (its window and the web views
//! it starts, YouTube Music included) are one row, "Core".

use serde::Serialize;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MixerApp {
    /// The processes behind this row (an app can play from several).
    pub pids: Vec<u32>,
    /// The program's file name without ".exe", or "Core" for Core's own sounds.
    pub name: String,
    pub core: bool,
    /// 0 to 100.
    pub level: u8,
    pub muted: bool,
}

/// An app with a session on the default microphone (Core 1.3.0's Microphone menu). Windows has no per-app
/// microphone level, so this only says who is using it.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MicApp {
    pub name: String,
    pub core: bool,
    /// Capturing right now (an open, idle session reads false).
    pub active: bool,
}

#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MicState {
    /// None when there is no microphone.
    pub muted: Option<bool>,
    pub apps: Vec<MicApp>,
}

#[cfg(windows)]
pub use platform::{apps, mic_state, set_level, set_mic_muted};

#[cfg(not(windows))]
pub fn apps() -> Result<Vec<MixerApp>, String> { Ok(Vec::new()) }
#[cfg(not(windows))]
pub fn set_level(_: &[u32], _: u8) -> Result<(), String> { Err("The mixer isn't available".into()) }
#[cfg(not(windows))]
pub fn mic_state() -> MicState { MicState::default() }
#[cfg(not(windows))]
pub fn set_mic_muted(_: bool) -> Result<(), String> { Err("The microphone isn't available".into()) }

#[cfg(windows)]
mod platform {
    use super::{MicApp, MicState, MixerApp};
    use std::ptr::null;
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
    use windows::core::{Interface, HRESULT};
    use windows::Win32::Media::Audio::{eCapture, eConsole, eRender, AudioSessionStateActive, AudioSessionStateExpired, EDataFlow,
        IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator};
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED};

    const UNAVAILABLE: &str = "The mixer isn't available";

    struct Com(bool);
    impl Com {
        fn join() -> Self { Self(unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok()) }
    }
    impl Drop for Com {
        fn drop(&mut self) { if self.0 { unsafe { CoUninitialize() }; } }
    }

    struct Entry { pid: u32, volume: ISimpleAudioVolume, active: bool }

    /// Every app session on the default output that hasn't ended, except Windows' system sounds.
    fn sessions() -> Result<Vec<Entry>, String> { sessions_on(eRender) }

    /// The same on the default output (eRender) or microphone (eCapture).
    fn sessions_on(flow: EDataFlow) -> Result<Vec<Entry>, String> {
        unsafe {
            let list: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|_| UNAVAILABLE)?;
            let device = list.GetDefaultAudioEndpoint(flow, eConsole).map_err(|_| UNAVAILABLE)?;
            let manager: IAudioSessionManager2 = device.Activate(CLSCTX_ALL, None).map_err(|_| UNAVAILABLE)?;
            let sessions = manager.GetSessionEnumerator().map_err(|_| UNAVAILABLE)?;
            let mut entries = Vec::new();
            for index in 0..sessions.GetCount().unwrap_or(0) {
                let Ok(item) = sessions.GetSession(index) else { continue };
                let state = item.GetState().ok();
                if state == Some(AudioSessionStateExpired) { continue; }
                let Ok(control) = item.cast::<IAudioSessionControl2>() else { continue };
                // S_OK: Windows' system sounds. S_FALSE: an app's session.
                if control.IsSystemSoundsSession() != HRESULT(1) { continue; }
                let mut pid = 0;
                // S_OK means exactly one owning process (AUDCLNT_S_NO_SINGLE_PROCESS is also a success code).
                let status = (control.vtable().GetProcessId)(control.as_raw(), &mut pid);
                if status != HRESULT(0) || pid == 0 { continue; }
                let Ok(volume) = item.cast::<ISimpleAudioVolume>() else { continue };
                entries.push(Entry { pid, volume, active: state == Some(AudioSessionStateActive) });
            }
            Ok(entries)
        }
    }

    /// Whether a process is Core itself or one of the web views it started.
    fn owned_by_core(processes: &System, pid: u32) -> bool {
        let own = Pid::from_u32(std::process::id());
        let mut node = Pid::from_u32(pid);
        for _ in 0..12 {
            if node == own { return true; }
            let Some(process) = processes.process(node) else { return false };
            if !process.name().eq_ignore_ascii_case("msedgewebview2.exe") { return false; }
            let Some(parent) = process.parent() else { return false };
            node = parent;
        }
        false
    }

    fn program_name(processes: &System, pid: u32) -> String {
        processes.process(Pid::from_u32(pid))
            .map(|process| process.name().to_string_lossy().into_owned())
            .map(|name| if name.to_ascii_lowercase().ends_with(".exe") { name[..name.len() - 4].to_owned() } else { name })
            .filter(|name| !name.trim().is_empty())
            .unwrap_or_else(|| "App".into())
    }

    pub fn apps() -> Result<Vec<MixerApp>, String> {
        let _com = Com::join();
        let entries = sessions()?;
        let mut processes = System::new();
        processes.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
        let mut rows: Vec<MixerApp> = Vec::new();
        // Core 1.3.0: only the apps making sound right now (Sound menu).
        for entry in entries.into_iter().filter(|entry| entry.active) {
            let core = owned_by_core(&processes, entry.pid);
            let name = if core { "Core".to_owned() } else { program_name(&processes, entry.pid) };
            let (level, muted) = unsafe {
                (entry.volume.GetMasterVolume().map(|v| (v.clamp(0.0, 1.0) * 100.0).round() as u8).unwrap_or(100),
                 entry.volume.GetMute().map(|m| m.as_bool()).unwrap_or(false))
            };
            // One row per program (and one for Core): the first session read gives its level.
            match rows.iter_mut().find(|row| row.core == core && (core || row.name.eq_ignore_ascii_case(&name))) {
                Some(row) => { if !row.pids.contains(&entry.pid) { row.pids.push(entry.pid); } }
                None => rows.push(MixerApp { pids: vec![entry.pid], name, core, level, muted }),
            }
        }
        // Core first, the rest by name.
        rows.sort_by(|a, b| b.core.cmp(&a.core).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
        rows.truncate(12);
        Ok(rows)
    }

    pub fn set_level(pids: &[u32], level: u8) -> Result<(), String> {
        let _com = Com::join();
        let value = f32::from(level.min(100)) / 100.0;
        let mut changed = 0;
        for entry in sessions()? {
            if !pids.contains(&entry.pid) { continue; }
            unsafe {
                if entry.volume.SetMasterVolume(value, null()).is_ok() { changed += 1; }
                if level > 0 { let _ = entry.volume.SetMute(false, null()); }
            }
        }
        if changed == 0 { return Err("That app isn't playing any more".into()); }
        Ok(())
    }

    /// Whether the default microphone is muted, and which apps have it open.
    pub fn mic_state() -> MicState {
        let _com = Com::join();
        let read = || -> Option<bool> {
            unsafe {
                let list: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
                let device = list.GetDefaultAudioEndpoint(eCapture, eConsole).ok()?;
                let volume: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None).ok()?;
                Some(volume.GetMute().ok()?.as_bool())
            }
        };
        let muted = read();
        let Some(muted) = muted else { return MicState::default() };
        let mut processes = System::new();
        processes.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
        let mut apps: Vec<MicApp> = Vec::new();
        for entry in sessions_on(eCapture).unwrap_or_default() {
            let core = owned_by_core(&processes, entry.pid);
            let name = if core { "Core".to_owned() } else { program_name(&processes, entry.pid) };
            match apps.iter_mut().find(|app| app.core == core && (core || app.name.eq_ignore_ascii_case(&name))) {
                Some(app) => app.active |= entry.active,
                None => apps.push(MicApp { name, core, active: entry.active }),
            }
        }
        apps.sort_by(|a, b| b.active.cmp(&a.active).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
        apps.truncate(8);
        MicState { muted: Some(muted), apps }
    }

    pub fn set_mic_muted(muted: bool) -> Result<(), String> {
        const FAILED: &str = "Could not change the microphone";
        let _com = Com::join();
        unsafe {
            let list: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|_| FAILED)?;
            let device = list.GetDefaultAudioEndpoint(eCapture, eConsole).map_err(|_| FAILED)?;
            let volume: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None).map_err(|_| FAILED)?;
            volume.SetMute(muted, null()).map_err(|_| FAILED.into())
        }
    }
}
