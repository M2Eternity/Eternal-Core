// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! Which sounds of the PC are somebody's voice: the programs people call each other with, and what must stay at its
//! level while everything else goes down (voice_duck.rs). A call in one of those programs is told by its microphone,
//! open for as long as the call lasts, and a friend speaking by the sound it is playing meanwhile.
use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};

use tauri::AppHandle;
use windows::{
    core::{Interface, HRESULT},
    Win32::{
        Media::Audio::{eCapture, eRender, AudioSessionStateActive, EDataFlow, Endpoints::IAudioMeterInformation, IAudioSessionControl2,
            IAudioSessionManager2, IMMDeviceEnumerator, MMDeviceEnumerator, DEVICE_STATE_ACTIVE},
        System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED},
    },
};

/// Programs for calling people. Steam's own calls come out of `steamwebhelper`.
const TALKERS: [&str; 22] = ["discord.exe", "discordptb.exe", "discordcanary.exe", "vesktop.exe", "steam.exe", "steamwebhelper.exe",
    "ts3client_win64.exe", "ts3client_win32.exe", "teamspeak.exe", "mumble.exe", "ms-teams.exe", "teams.exe", "zoom.exe", "skype.exe",
    "telegram.exe", "signal.exe", "whatsapp.exe", "whatsapp.root.exe", "gamebar.exe", "guilded.exe", "element.exe", "viber.exe"];
/// Voices that nobody calls with: screen readers. And the mixers every sound of the PC goes through, calls included.
const KEPT: [&str; 6] = ["narrator.exe", "nvda.exe", "jfw.exe", "steelseriessonar.exe", "fxsound.exe", "audiorepeater.exe"];
const MIXERS: [&str; 4] = ["voicemeeter", "wavelink", "elgato wave link", "nvidia broadcast"];
/// A page of WebView2 has the sound of the program it belongs to.
const PAGE: &str = "msedgewebview2.exe";
/// Below this (about -44 dB) what is heard is the line, not a person.
const HEARD: f32 = 0.006;

pub(crate) struct Program { pid: u32, parent: u32, name: String }

/// Every running program.
pub(crate) fn programs() -> Vec<Program> {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
    };
    let mut found = Vec::new();
    let snapshot = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
    if snapshot == INVALID_HANDLE_VALUE { return found; }
    let mut entry: PROCESSENTRY32W = unsafe { std::mem::zeroed() };
    entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
    let mut more = unsafe { Process32FirstW(snapshot, &mut entry) } != 0;
    while more {
        let end = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
        found.push(Program { pid: entry.th32ProcessID, parent: entry.th32ParentProcessID,
            name: String::from_utf16_lossy(&entry.szExeFile[..end]).to_lowercase() });
        more = unsafe { Process32NextW(snapshot, &mut entry) } != 0;
    }
    unsafe { CloseHandle(snapshot) };
    found
}

/// The pages of the programs in `known` have the same value as the program they are in.
fn with_pages<T: Clone>(programs: &[Program], mut known: HashMap<u32, T>) -> HashMap<u32, T> {
    loop {
        let more: Vec<(u32, T)> = programs.iter().filter(|program| program.name == PAGE && !known.contains_key(&program.pid))
            .filter_map(|program| known.get(&program.parent).map(|value| (program.pid, value.clone()))).collect();
        if more.is_empty() { return known; }
        known.extend(more);
    }
}

/// Each program that is somebody's voice, with the name of the one the call is in.
fn talkers(programs: &[Program]) -> HashMap<u32, String> {
    with_pages(programs, programs.iter().filter(|program| TALKERS.contains(&program.name.as_str()))
        .map(|program| (program.pid, program.name.clone())).collect())
}

/// What keeps its level under a voice: the voices themselves and `own`, with their pages.
pub(crate) fn left_alone(programs: &[Program], own: &[u32]) -> HashSet<u32> {
    let kept = programs.iter().filter(|program| own.contains(&program.pid) || TALKERS.contains(&program.name.as_str())
        || KEPT.contains(&program.name.as_str()) || MIXERS.iter().any(|mixer| program.name.starts_with(mixer))).map(|program| (program.pid, ())).collect();
    with_pages(programs, kept).into_keys().collect()
}

/// The one program a session belongs to. Windows' own sounds and the shared ones have none.
pub(crate) fn owner(control: &IAudioSessionControl2) -> Option<u32> {
    let mut pid = 0;
    // AUDCLNT_S_NO_SINGLE_PROCESS is success too. Only S_OK proves an exclusive owner.
    unsafe {
        ((control.vtable().GetProcessId)(control.as_raw(), &mut pid) == HRESULT(0) && pid > 4
            && control.IsSystemSoundsSession() == HRESULT(1)).then_some(pid)
    }
}

/// Every sound Windows knows of on the outputs there now, playing or not.
pub(crate) fn every_sound(devices: &IMMDeviceEnumerator) -> Vec<IAudioSessionControl2> { controls(devices, eRender) }

fn controls(devices: &IMMDeviceEnumerator, flow: EDataFlow) -> Vec<IAudioSessionControl2> {
    let mut found = Vec::new();
    unsafe {
        let Ok(list) = devices.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE) else { return found };
        for d in 0..list.GetCount().unwrap_or(0) {
            let Ok(sessions) = list.Item(d).and_then(|device| device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None))
                .and_then(|manager| manager.GetSessionEnumerator()) else { continue };
            for n in 0..sessions.GetCount().unwrap_or(0) {
                found.extend(sessions.GetSession(n).and_then(|item| item.cast::<IAudioSessionControl2>()));
            }
        }
    }
    found
}

/// The sounds playing, or the microphones open, on any device now.
fn sessions(devices: &IMMDeviceEnumerator, flow: EDataFlow) -> Vec<(IAudioSessionControl2, u32)> {
    controls(devices, flow).into_iter().filter(|control| unsafe { control.GetState() }.ok() == Some(AudioSessionStateActive))
        .filter_map(|control| owner(&control).map(|pid| (control, pid))).collect()
}

/// A PC without a microphone, where a call can only be listened to.
fn no_microphone(devices: &IMMDeviceEnumerator) -> bool {
    unsafe { devices.EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE).and_then(|list| list.GetCount()) }.is_ok_and(|count| count == 0)
}
/// There, a calling program that plays sound without a stop for this long is in a call: a chime or a voice message ends first.
const LISTENING: Duration = Duration::from_secs(15);

/// Whether there is a call outside Aster, and its voices: none when no such program has a microphone open. A call where
/// nobody is heard for a while may have no voices. `playing`: since when each program is heard, for a PC without one.
fn calls(devices: &IMMDeviceEnumerator, playing: &mut HashMap<u32, Instant>) -> (bool, Vec<IAudioMeterInformation>) {
    let mut open = sessions(devices, eCapture);
    // The voice assistant's microphone is nobody's call, and with «Hey Aster» on it is always open.
    if !open.is_empty() {
        let own = crate::assistant::listener();
        open.retain(|(_, pid)| Some(*pid) != own);
    }
    let deaf = open.is_empty() && no_microphone(devices);
    if !deaf { playing.clear(); }
    if open.is_empty() && !deaf { return (false, Vec::new()); }
    let sounds = sessions(devices, eRender);
    if sounds.is_empty() {
        playing.clear();
        if deaf { return (false, Vec::new()); }
    }
    let known = talkers(&programs());
    let busy: HashSet<&String> = if deaf {
        playing.retain(|pid, _| sounds.iter().any(|(_, other)| other == pid));
        for (_, pid) in &sounds { playing.entry(*pid).or_insert_with(Instant::now); }
        // Steam's own pages play trailers.
        known.iter().filter(|(pid, name)| !name.starts_with("steam") && playing.get(pid).is_some_and(|at| at.elapsed() >= LISTENING))
            .map(|(_, name)| name).collect()
    } else { open.iter().filter_map(|(_, pid)| known.get(pid)).collect() };
    if busy.is_empty() { return (false, Vec::new()); }
    (true, sounds.into_iter().filter(|(_, pid)| known.get(pid).is_some_and(|name| busy.contains(name)))
        .filter_map(|(control, _)| control.cast().ok()).collect())
}

/// Listens for calls in other programs for as long as Aster runs. Only levels are read, never what is said.
pub(crate) fn follow(app: &AppHandle) {
    const SEEK: Duration = Duration::from_secs(2);
    let app = app.clone();
    let _ = std::thread::Builder::new().name("calls".into()).spawn(move || {
        if unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_err() { return; }
        let mut devices: Option<IMMDeviceEnumerator> = None;
        let mut voices: Vec<IAudioMeterInformation> = Vec::new();
        let (mut playing, mut noted) = (HashMap::new(), None::<Instant>);
        let (mut looked, mut told) = (Instant::now(), (false, false, Instant::now()));
        loop {
            std::thread::sleep(if voices.is_empty() { SEEK } else { Duration::from_millis(60) });
            // Sounds left low by a helper that could not finish: none, unless something went wrong.
            if crate::sound_notes::may_wait() && noted.is_none_or(|at| at.elapsed() >= Duration::from_secs(10)) {
                noted = Some(Instant::now());
                if devices.is_none() { devices = unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }.ok(); }
                crate::sound_notes::nothing_waits();
                if devices.as_ref().is_none_or(crate::launch_audio::put_back) { crate::sound_notes::look_again(); }
            }
            let lowers = crate::voice_duck::enabled(&app);
            // Also for «Hey Aster», which rests during a call whether the other sounds go down or not.
            if !lowers && !crate::assistant::wakes() { voices.clear(); }
            else if voices.is_empty() || looked.elapsed() >= SEEK {
                looked = Instant::now();
                if devices.is_none() { devices = unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }.ok(); }
                let (there, heard) = devices.as_ref().map(|devices| calls(devices, &mut playing)).unwrap_or_default();
                if there { crate::voice_duck::call_there(&app); }
                // How loud they are matters only to the lowering.
                voices = if lowers { heard } else { Vec::new() };
            }
            let present = !voices.is_empty();
            let talking = voices.iter().any(|voice| unsafe { voice.GetPeakValue() }.is_ok_and(|peak| peak > HEARD));
            if !present && !told.0 { continue; }
            if (present, talking) != (told.0, told.1) || told.2.elapsed() >= Duration::from_secs(1) {
                told = (present, talking, Instant::now());
                crate::voice_duck::heard(&app, crate::voice_duck::Place::Programs, present, talking);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pc() -> Vec<Program> {
        [(10, 1, "discord.exe"), (20, 1, "steam.exe"), (21, 20, "steamwebhelper.exe"), (22, 20, "hades.exe"), (30, 1, "ms-teams.exe"),
            (31, 30, PAGE), (32, 31, PAGE), (40, 1, "aster.exe"), (41, 40, PAGE), (42, 41, PAGE), (43, 40, PAGE), (44, 43, PAGE),
            (50, 1, "voicemeeter8x64.exe"), (51, 1, "fxsound.exe"), (52, 1, "wavelink.exe"), (60, 1, "nvda.exe"), (70, 1, "spotify.exe")]
            .into_iter().map(|(pid, parent, name)| Program { pid, parent, name: name.into() }).collect()
    }

    #[test]
    fn voices_keep_their_level_and_everything_else_goes_down() {
        // 41 is Discord's page in Aster.
        let left = left_alone(&pc(), &[41]);
        for voice in [10, 20, 21, 30, 31, 32, 41, 42, 50, 51, 52, 60] { assert!(left.contains(&voice), "{voice}"); }
        for sound in [22, 40, 43, 44, 70] { assert!(!left.contains(&sound), "{sound}"); }
    }

    #[test]
    fn a_page_belongs_to_the_program_the_call_is_in() {
        let known = talkers(&pc());
        assert_eq!(known.get(&32).map(String::as_str), Some("ms-teams.exe"));
        assert!(!known.contains_key(&42) && !known.contains_key(&22));
    }
}
