//! Core 1.3.0: when Core's moving pieces (the starfield and the living orb) should rest. They used to stop
//! whenever a tracked program was running at all, so a launcher or a game left in the background froze them
//! while Core was in front. Now they rest only while a tracked game's window is actually the foreground
//! window (or a video plays, which the frontend knows), and the frontend logs the program's name.

/// 1.4.0: the window in front, with the library id it belongs to, so the frontend can apply Core's one rule for
/// tools (src/eternal/utilities.ts): Lossless Scaling, Steam or a launcher in front never pauses the animations.
#[derive(serde::Serialize)]
pub(crate) struct InFront {
    /// The program's file name ("eldenring.exe").
    pub name: String,
    /// The library id of the game that program belongs to, when Core knows it.
    pub id: Option<String>,
}

/// The tracked game whose window is in front, or None when nothing Core follows is in front (Core itself, the
/// desktop, an app, a launcher it doesn't track).
#[cfg(windows)]
pub(crate) fn game_in_front() -> Option<InFront> {
    use windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    let window = unsafe { GetForegroundWindow() };
    if window.is_null() || super::procs::core_in_front() { return None; }
    if !crate::launcher::foreground_is_tracked_game(window) { return None; }
    let pid = super::procs::foreground_pid();
    let name = pid
        .and_then(crate::launcher::exe_of)
        .map(|path| crate::launcher::file_name(&path).to_owned())
        .unwrap_or_else(|| "a game".to_owned());
    let id = pid.and_then(crate::launcher::window_game_id);
    Some(InFront { name, id })
}

#[cfg(not(windows))]
pub(crate) fn game_in_front() -> Option<InFront> { None }
