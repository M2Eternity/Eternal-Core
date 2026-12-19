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

#[cfg(windows)]
pub use platform::{apps, set_level};

#[cfg(not(windows))]
pub fn apps() -> Result<Vec<MixerApp>, String> { Ok(Vec::new()) }
#[cfg(not(windows))]
pub fn set_level(_: &[u32], _: u8) -> Result<(), String> { Err("The mixer isn't available".into()) }

#[cfg(windows)]
mod platform {
    use super::MixerApp;
    use std::ptr::null;
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
    use windows::core::{Interface, HRESULT};
    use windows::Win32::Media::Audio::{eConsole, eRender, AudioSessionStateExpired, IAudioSessionControl2,
        IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED};

    const UNAVAILABLE: &str = "The mixer isn't available";

    struct Com(bool);
    impl Com {
        fn join() -> Self { Self(unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok()) }
    }
    impl Drop for Com {
        fn drop(&mut self) { if self.0 { unsafe { CoUninitialize() }; } }
    }

    struct Entry { pid: u32, volume: ISimpleAudioVolume }

    /// Every app session on the default output that hasn't ended, except Windows' system sounds.
    fn sessions() -> Result<Vec<Entry>, String> {
        unsafe {
            let list: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|_| UNAVAILABLE)?;
            let device = list.GetDefaultAudioEndpoint(eRender, eConsole).map_err(|_| UNAVAILABLE)?;
            let manager: IAudioSessionManager2 = device.Activate(CLSCTX_ALL, None).map_err(|_| UNAVAILABLE)?;
            let sessions = manager.GetSessionEnumerator().map_err(|_| UNAVAILABLE)?;
            let mut entries = Vec::new();
            for index in 0..sessions.GetCount().unwrap_or(0) {
                let Ok(item) = sessions.GetSession(index) else { continue };
                if item.GetState().ok() == Some(AudioSessionStateExpired) { continue; }
                let Ok(control) = item.cast::<IAudioSessionControl2>() else { continue };
                // S_OK: Windows' system sounds. S_FALSE: an app's session.
                if control.IsSystemSoundsSession() != HRESULT(1) { continue; }
                let mut pid = 0;
                // S_OK means exactly one owning process (AUDCLNT_S_NO_SINGLE_PROCESS is also a success code).
                let status = (control.vtable().GetProcessId)(control.as_raw(), &mut pid);
                if status != HRESULT(0) || pid == 0 { continue; }
                let Ok(volume) = item.cast::<ISimpleAudioVolume>() else { continue };
                entries.push(Entry { pid, volume });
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
        for entry in entries {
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
        // Core last, the rest by name.
        rows.sort_by(|a, b| a.core.cmp(&b.core).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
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
}
