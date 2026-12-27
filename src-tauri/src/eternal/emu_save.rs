#![cfg_attr(not(windows), allow(dead_code))]
//! Core 1.4.0 (Vonn's extra, 20 Dec): a save state before a manual close of an emulator.
//!
//! Close skips the emulator's "are you sure" (and any unsaved progress), so before Close, Core asks the
//! emulator to save a state the way the player would: RetroArch through its own network command when that's
//! on, else each emulator's default save-state key, sent to the emulator's own window. Core's slot is the one
//! the emulator saves to by default (RetroArch, PCSX2, DuckStation, PPSSPP: the selected slot), or slot 8 where
//! every slot has its own key (Dolphin, mGBA), so a slot the player uses by hand is left alone where it can be.
//! Emulators Core doesn't know are closed as before. On by default, Settings › Emulation.
//! Where Core's shortcut scheme (emulator_hotkeys.rs) is on and written into the emulator, its save key (F2, the
//! selected slot) is pressed instead, since the scheme may have taken the default key's place.

use serde::Serialize;

#[derive(Clone, Copy)]
enum How {
    /// RetroArch: its network command when enabled, else F2 (save state, default).
    RetroArch,
    /// A key, with Shift or not, as the emulator's default binding has it.
    Key { vk: u16, shift: bool },
}

/// (executable name test, name for the log, how it saves)
const KNOWN: [(&str, &str, How); 6] = [
    ("retroarch", "RetroArch", How::RetroArch),
    ("dolphin", "Dolphin", How::Key { vk: 0x77, shift: true }),       // Shift+F8: Save State Slot 8
    ("pcsx2", "PCSX2", How::Key { vk: 0x70, shift: false }),          // F1: Save State to current slot
    ("duckstation", "DuckStation", How::Key { vk: 0x71, shift: false }), // F2: Save Selected Save State
    ("ppsspp", "PPSSPP", How::Key { vk: 0x71, shift: false }),        // F2: Save State
    ("mgba", "mGBA", How::Key { vk: 0x77, shift: true }),             // Shift+F8: Save State 8
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    /// saved (asked and given time to write), none (no emulator Core knows is running), failed.
    pub state: &'static str,
    pub emulator: Option<&'static str>,
}

fn known(executable: &str) -> Option<(&'static str, How)> {
    let lower = executable.to_ascii_lowercase();
    KNOWN.iter().find(|(test, ..)| lower.starts_with(test)).map(|(_, name, how)| (*name, *how))
}

/// RetroArch answers GET_STATUS on 127.0.0.1:55355 when its network commands are on; then SAVE_STATE goes the same way.
fn retroarch_network_save() -> bool {
    use std::net::UdpSocket;
    use std::time::Duration;
    let Ok(socket) = UdpSocket::bind("127.0.0.1:0") else { return false };
    let _ = socket.set_read_timeout(Some(Duration::from_millis(350)));
    if socket.send_to(b"GET_STATUS", "127.0.0.1:55355").is_err() { return false; }
    let mut buffer = [0u8; 256];
    let Ok((size, _)) = socket.recv_from(&mut buffer) else { return false };
    let answer = String::from_utf8_lossy(&buffer[..size]);
    if !answer.starts_with("GET_STATUS") || answer.contains("CONTENTLESS") { return false; }
    socket.send_to(b"SAVE_STATE", "127.0.0.1:55355").is_ok()
}

#[cfg(windows)]
mod native {
    use windows_sys::Win32::Foundation::{CloseHandle, HWND, INVALID_HANDLE_VALUE, LPARAM, RECT};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{MapVirtualKeyW, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, KEYEVENTF_SCANCODE, MAPVK_VK_TO_VSC};
    use windows_sys::Win32::UI::WindowsAndMessaging::{EnumWindows, GetForegroundWindow, GetWindowRect, GetWindowTextLengthW, GetWindowThreadProcessId, IsWindowVisible, SetForegroundWindow};

    /// Running processes: (pid, executable name).
    pub fn processes() -> Vec<(u32, String)> {
        let mut found = Vec::new();
        unsafe {
            let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snapshot == INVALID_HANDLE_VALUE || snapshot.is_null() { return found; }
            let mut entry = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
            let mut more = Process32FirstW(snapshot, &mut entry) != 0;
            while more {
                let end = entry.szExeFile.iter().position(|unit| *unit == 0).unwrap_or(entry.szExeFile.len());
                found.push((entry.th32ProcessID, String::from_utf16_lossy(&entry.szExeFile[..end])));
                more = Process32NextW(snapshot, &mut entry) != 0;
            }
            CloseHandle(snapshot);
        }
        found
    }

    struct Search { pid: u32, best: HWND, area: i64 }

    unsafe extern "system" fn visit(hwnd: HWND, search: LPARAM) -> i32 {
        let search = unsafe { &mut *(search as *mut Search) };
        let mut pid = 0;
        unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
        if pid != search.pid || unsafe { IsWindowVisible(hwnd) } == 0 || unsafe { GetWindowTextLengthW(hwnd) } == 0 { return 1; }
        let mut rect: RECT = unsafe { std::mem::zeroed() };
        if unsafe { GetWindowRect(hwnd, &mut rect) } == 0 { return 1; }
        let area = i64::from(rect.right - rect.left) * i64::from(rect.bottom - rect.top);
        if area > search.area { search.area = area; search.best = hwnd; }
        1
    }

    /// The emulator's biggest visible titled window: the one the game is drawn in.
    pub fn main_window(pid: u32) -> Option<HWND> {
        let mut search = Search { pid, best: std::ptr::null_mut(), area: 0 };
        unsafe { EnumWindows(Some(visit), &mut search as *mut Search as LPARAM) };
        (!search.best.is_null()).then_some(search.best)
    }

    fn key(vk: u16, up: bool) -> INPUT {
        let scan = unsafe { MapVirtualKeyW(u32::from(vk), MAPVK_VK_TO_VSC) } as u16;
        INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT {
            wVk: vk, wScan: scan, dwFlags: KEYEVENTF_SCANCODE | if up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0,
        } } }
    }

    /// Brings the emulator's window in front and presses its key there, the way the player would.
    pub fn press_in(window: HWND, vk: u16, shift: bool) -> bool {
        unsafe { SetForegroundWindow(window) };
        std::thread::sleep(std::time::Duration::from_millis(250));
        if unsafe { GetForegroundWindow() } != window { return false; }
        const SHIFT: u16 = 0xA0;
        let mut inputs = Vec::new();
        if shift { inputs.push(key(SHIFT, false)); }
        inputs.push(key(vk, false));
        let sent_down = unsafe { SendInput(inputs.len() as u32, inputs.as_ptr(), std::mem::size_of::<INPUT>() as i32) };
        // Emulators read keys once per frame: held for a few frames, as a person presses.
        std::thread::sleep(std::time::Duration::from_millis(120));
        let mut ups = vec![key(vk, true)];
        if shift { ups.push(key(SHIFT, true)); }
        unsafe { SendInput(ups.len() as u32, ups.as_ptr(), std::mem::size_of::<INPUT>() as i32) };
        sent_down as usize == inputs.len()
    }
}

/// Asks the running emulator Core knows for a save state, then gives it time to write it. Blocking.
#[cfg(windows)]
pub fn save_now(app: &tauri::AppHandle) -> Saved {
    let mut found: Vec<(u32, &'static str, How)> = native::processes().into_iter()
        .filter_map(|(pid, exe)| known(&exe).map(|(name, how)| (pid, name, how))).collect();
    // Core 3.4.0 (code check N1259): with Quick Resume two emulators can be alive at once, and the key would go to
    // whichever came first, maybe the game being played rather than the one closing. Core doesn't guess then.
    if found.len() > 1 {
        crate::log::info(&format!("[core] save before close: {} emulators running, not guessing which one", found.len()));
        return Saved { state: "none", emulator: None };
    }
    let Some((pid, name, how)) = found.pop() else {
        return Saved { state: "none", emulator: None };
    };
    // Core's shortcut scheme (emulator_hotkeys.rs), once written into this emulator, moves saving to its own key:
    // that key, not the emulator's default, is the one that saves now.
    let how = match (how, crate::emulators::core_hotkeys::scheme_save_key(app, pid)) {
        (How::Key { .. }, Some(vk)) => How::Key { vk, shift: false },
        (how, _) => how,
    };
    let asked = match how {
        How::RetroArch if retroarch_network_save() => true,
        How::RetroArch => native::main_window(pid).is_some_and(|window| native::press_in(window, 0x71, false)),
        How::Key { vk, shift } => native::main_window(pid).is_some_and(|window| native::press_in(window, vk, shift)),
    };
    if asked {
        // Writing a state takes a moment (a GameCube or PS2 state is tens of megabytes).
        std::thread::sleep(std::time::Duration::from_millis(1600));
    }
    crate::log::info(&format!("[core] save before close: {name} {}", if asked { "asked for a save state" } else { "couldn't be asked" }));
    Saved { state: if asked { "saved" } else { "failed" }, emulator: Some(name) }
}

#[cfg(not(windows))]
pub fn save_now(_app: &tauri::AppHandle) -> Saved { Saved { state: "none", emulator: None } }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_the_emulators_by_their_executables() {
        assert_eq!(known("retroarch.exe").map(|(name, _)| name), Some("RetroArch"));
        assert_eq!(known("Dolphin.exe").map(|(name, _)| name), Some("Dolphin"));
        assert_eq!(known("pcsx2-qt.exe").map(|(name, _)| name), Some("PCSX2"));
        assert_eq!(known("duckstation-qt-x64-ReleaseLTCG.exe").map(|(name, _)| name), Some("DuckStation"));
        assert_eq!(known("PPSSPPWindows64.exe").map(|(name, _)| name), Some("PPSSPP"));
        assert!(known("Cemu.exe").is_none());
    }
}
