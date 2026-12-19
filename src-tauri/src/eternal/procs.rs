//! Small process helpers for Core's device features (Dolphin, Steam, Lossless Scaling): a cheap
//! ToolHelp snapshot, so a check every second or two costs next to nothing.

/// The process ids whose executable name is `name` (case-insensitive, e.g. "Dolphin.exe").
#[cfg(windows)]
pub(crate) fn pids_named(name: &str) -> Vec<u32> {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
    };
    let mut found = Vec::new();
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE || snapshot.is_null() { return found; }
        let mut entry = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut more = Process32FirstW(snapshot, &mut entry) != 0;
        while more {
            let end = entry.szExeFile.iter().position(|unit| *unit == 0).unwrap_or(entry.szExeFile.len());
            if String::from_utf16_lossy(&entry.szExeFile[..end]).eq_ignore_ascii_case(name) {
                found.push(entry.th32ProcessID);
            }
            more = Process32NextW(snapshot, &mut entry) != 0;
        }
        CloseHandle(snapshot);
    }
    found
}
#[cfg(not(windows))]
pub(crate) fn pids_named(_name: &str) -> Vec<u32> { Vec::new() }

pub(crate) fn running(name: &str) -> bool { !pids_named(name).is_empty() }

/// The process that owns the window in front, if any.
#[cfg(windows)]
pub(crate) fn foreground_pid() -> Option<u32> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};
    let window = unsafe { GetForegroundWindow() };
    if window.is_null() { return None; }
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(window, &mut pid) };
    (pid != 0).then_some(pid)
}
#[cfg(not(windows))]
pub(crate) fn foreground_pid() -> Option<u32> { None }

/// Core's own window (or one of its windows) is in front.
pub(crate) fn core_in_front() -> bool {
    foreground_pid() == Some(std::process::id())
}
