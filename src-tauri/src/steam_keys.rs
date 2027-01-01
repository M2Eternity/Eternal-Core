// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! Andrea, 30 Dec: «Non può abilitarsi mai il profilo, quello desktop dello Steam controller, deve sempre rimanere
//! controllato da Aster. Si deve abilitare quello dello Steam controller originale solo quando entra nei giochi Steam».
//!
//! With Steam open and none of its games in front, Steam turns the Steam Controller into a keyboard and a mouse (its
//! Desktop layout, and the combinations of the Steam button): Menu is Enter, a trackpad is the mouse. Aster reads the same
//! pad, so each press came twice. Nothing of Steam's is changed: what it sends is stopped on its way. Two hooks stop only
//! what a program sent, never a real keyboard or mouse, and are there only while the Steam Controller is in somebody's
//! hands and is Aster's. `SetCursorPos` never passes here (Windows does not call these hooks for it), so a game may still
//! centre its pointer. The keyboard and the mouse that the pad is by itself are another matter: steam_controller.rs, Keeper.
use std::cell::Cell;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::time::{Duration, Instant};
use windows_sys::Win32::Foundation::HWND;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, GetMessageW, KillTimer, PeekMessageW, PostThreadMessageW, SetTimer, SetWindowsHookExW, UnhookWindowsHookEx, HHOOK,
    KBDLLHOOKSTRUCT, LLKHF_INJECTED, LLMHF_INJECTED, MSG, MSLLHOOKSTRUCT, PM_NOREMOVE, WH_KEYBOARD_LL, WH_MOUSE_LL, WM_KEYDOWN, WM_KEYUP,
    WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MBUTTONDOWN, WM_MBUTTONUP, WM_MOUSEHWHEEL, WM_MOUSEMOVE, WM_MOUSEWHEEL, WM_NULL, WM_RBUTTONDOWN,
    WM_RBUTTONUP, WM_SYSKEYDOWN, WM_SYSKEYUP, WM_XBUTTONDOWN, WM_XBUTTONUP,
};

/// On every key and mouse event Aster sends: its own always go through.
pub(crate) const OURS: usize = 0x4153_5452;
/// How long a key stopped on its way down is waited for, once nothing else is to be stopped.
const LAST_RELEASE: Duration = Duration::from_secs(10);

static KEPT_OUT: AtomicBool = AtomicBool::new(false);
/// This is Aster itself. The helper that drives windows run as administrator reads the pad with the same code
/// (setup_pad.rs) and knows nothing of who is in front: it never has hooks.
static HERE: AtomicBool = AtomicBool::new(false);
static REFUSED: AtomicBool = AtomicBool::new(false);
static THREAD: AtomicU32 = AtomicU32::new(0);

/// Windows gave Aster the hooks, as far as is known.
pub(crate) fn works() -> bool { !REFUSED.load(Ordering::Acquire) }

/// Whether the pad belongs to Steam in the window in front: only in a game of Steam's.
#[derive(Default)]
pub(crate) struct Whose { pid: u32, opened: bool, own: bool, at: Option<(isize, bool, Instant)>, steams: bool }

impl Whose {
    /// For the loop that knows what is in front: from then on Steam's keys can be told apart.
    pub(crate) fn here() -> Self {
        HERE.store(true, Ordering::Release);
        Self::default()
    }

    /// `playing`: it is a game, or the setup window of a launch.
    pub(crate) fn steams(&mut self, now: Instant, window: HWND, pid: u32, playing: bool) -> bool {
        // Nothing in front for a moment (a game changing the screen's mode): as before.
        if window.is_null() || pid == 0 { return self.steams; }
        if pid == std::process::id() { *self = Self::default(); return false; }
        if self.at.is_some_and(|(seen, played, at)| seen == window as isize && played == playing
            && now.saturating_duration_since(at) < Duration::from_millis(250)) { return self.steams; }
        self.at = Some((window as isize, playing, now));
        // Who opened a program never changes, and takes a look at all of them.
        if self.pid != pid {
            self.pid = pid;
            let steam = crate::aurelia_steam::steam_instance().map(|(steam, _)| steam);
            self.own = steam == Some(pid) || crate::launcher::exe_of(pid)
                .is_some_and(|exe| crate::launcher::file_name(&exe).eq_ignore_ascii_case("steamwebhelper.exe"));
            self.opened = steam.is_some_and(|steam| crate::pad_front::opened_by(pid, &[steam]).is_some());
        }
        self.steams = game_of_steam(crate::launcher::window_game_id(pid).as_deref(), self.own, self.opened, playing,
            crate::aurelia_library::steam_runs_a_game(), crate::pad_front::bare_fullscreen(window));
        self.steams
    }
}

/// `own`: a window of Steam itself. Its Big Picture reads the pad as a game does; on its other windows Steam's keys would act.
/// `opened`: Steam started this program, or one that started it. That alone is not a game: a web browser can be one.
fn game_of_steam(id: Option<&str>, own: bool, opened: bool, playing: bool, steam_runs_one: bool, whole_screen: bool) -> bool {
    if own { return whole_screen; }
    id.is_some_and(|id| id.starts_with("steam:")) || opened && (playing || steam_runs_one || whole_screen)
        || id.is_none() && steam_runs_one && (playing || whole_screen)
}

/// What a hook is told of.
#[derive(Clone, Copy)]
enum Sent { Key(u8, bool), Button(u8, bool), Pointer }

/// What was stopped on its way down, and is stopped on its way up too.
#[derive(Clone, Copy, Default)]
struct Stopped { keys: [u64; 4], buttons: u8 }

impl Stopped {
    fn none(&self) -> bool { self.keys == [0; 4] && self.buttons == 0 }

    /// `already_down`: a key that was let through is still held, and this is its repeat.
    fn stops(&mut self, sent: Sent, kept_out: bool, already_down: impl FnOnce() -> bool) -> bool {
        match sent {
            Sent::Pointer => kept_out,
            Sent::Key(code, down) => {
                let (word, bit) = (&mut self.keys[usize::from(code >> 6)], 1u64 << (code & 63));
                let ours = *word & bit != 0;
                if !down { *word &= !bit; return ours; }
                if ours { return true; }
                if !kept_out || already_down() { return false; }
                *word |= bit;
                true
            }
            Sent::Button(bit, down) => {
                let ours = self.buttons & bit != 0;
                if !down { self.buttons &= !bit; return ours; }
                if !ours && !kept_out { return false; }
                self.buttons |= bit;
                true
            }
        }
    }
}

/// Sent by a program that is not Aster. Windows marks as its own the mouse it makes from a finger on the screen.
fn from_a_program(sent: bool, extra: usize) -> bool {
    sent && extra != OURS && extra as u32 & 0xffff_ff00 != 0xff51_5700
}

fn mouse_event(message: u32, data: u32) -> Option<Sent> {
    let side = if data >> 16 == 2 { 16 } else { 8 };
    Some(match message {
        WM_MOUSEMOVE | WM_MOUSEWHEEL | WM_MOUSEHWHEEL => Sent::Pointer,
        WM_LBUTTONDOWN => Sent::Button(1, true),
        WM_LBUTTONUP => Sent::Button(1, false),
        WM_RBUTTONDOWN => Sent::Button(2, true),
        WM_RBUTTONUP => Sent::Button(2, false),
        WM_MBUTTONDOWN => Sent::Button(4, true),
        WM_MBUTTONUP => Sent::Button(4, false),
        WM_XBUTTONDOWN => Sent::Button(side, true),
        WM_XBUTTONUP => Sent::Button(side, false),
        _ => return None,
    })
}

// Both hooks run on the thread that installed them.
thread_local!(static STOPPED: Cell<Stopped> = const { Cell::new(Stopped { keys: [0; 4], buttons: 0 }) });

fn stopped(sent: Sent, already_down: impl FnOnce() -> bool) -> bool {
    STOPPED.with(|state| {
        let mut held = state.get();
        let stop = held.stops(sent, KEPT_OUT.load(Ordering::Acquire), already_down);
        state.set(held);
        stop
    })
}

unsafe extern "system" fn keyboard(code: i32, wparam: usize, lparam: isize) -> isize {
    if code == 0 {
        let event = &*(lparam as *const KBDLLHOOKSTRUCT);
        let down = match wparam as u32 { WM_KEYDOWN | WM_SYSKEYDOWN => Some(true), WM_KEYUP | WM_SYSKEYUP => Some(false), _ => None };
        if let Some(down) = down.filter(|_| from_a_program(event.flags & LLKHF_INJECTED != 0, event.dwExtraInfo)) {
            let held = || windows_sys::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState(event.vkCode as i32) < 0;
            if stopped(Sent::Key(event.vkCode as u8, down), held) { return 1; }
        }
    }
    CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam)
}

unsafe extern "system" fn mouse(code: i32, wparam: usize, lparam: isize) -> isize {
    if code == 0 {
        let event = &*(lparam as *const MSLLHOOKSTRUCT);
        if from_a_program(event.flags & LLMHF_INJECTED != 0, event.dwExtraInfo)
            && mouse_event(wparam as u32, event.mouseData).is_some_and(|sent| stopped(sent, || false)) { return 1; }
    }
    CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam)
}

/// Called with every look at the pad: only a change does anything.
pub(crate) fn keep_out(wanted: bool) {
    let wanted = wanted && crate::eternal::aster_guards::ASTER_STEAM_KEYS && HERE.load(Ordering::Acquire); // Core 4.1.0
    if KEPT_OUT.swap(wanted, Ordering::SeqCst) == wanted { return; }
    static STARTED: std::sync::Once = std::sync::Once::new();
    if wanted { STARTED.call_once(|| { let _ = std::thread::Builder::new().name("steam-keys".into()).spawn(|| unsafe { watch() }); }); }
    let thread = THREAD.load(Ordering::SeqCst);
    if thread != 0 { unsafe { PostThreadMessageW(thread, WM_NULL, 0, 0); } }
}

unsafe fn watch() {
    use windows_sys::Win32::System::Threading::{GetCurrentThread, GetCurrentThreadId, SetThreadPriority, THREAD_PRIORITY_HIGHEST};
    // It sleeps but for an event, which everybody waits for.
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST);
    let mut message: MSG = std::mem::zeroed();
    PeekMessageW(&mut message, std::ptr::null_mut(), 0, 0, PM_NOREMOVE);
    crate::log::info("Steam Controller: Steam's desktop keys and mouse for it are kept out while it is Aster's");
    // Before the first look: a change that comes now is either seen there or wakes the wait below.
    THREAD.store(GetCurrentThreadId(), Ordering::SeqCst);
    let mut hooks: [HHOOK; 2] = [std::ptr::null_mut(); 2];
    let mut ending: Option<(Instant, usize)> = None;
    loop {
        if KEPT_OUT.load(Ordering::SeqCst) {
            if let Some((_, timer)) = ending.take() { KillTimer(std::ptr::null_mut(), timer); }
            if hooks[0].is_null() { hooks[0] = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard), std::ptr::null_mut(), 0); }
            if hooks[1].is_null() { hooks[1] = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse), std::ptr::null_mut(), 0); }
            let refused = hooks.iter().any(|hook| hook.is_null());
            if REFUSED.swap(refused, Ordering::AcqRel) != refused && refused {
                crate::log::warn(&format!("Steam Controller: Steam's desktop keys could not be kept out: {}", std::io::Error::last_os_error()));
            }
        } else if hooks.iter().any(|hook| !hook.is_null()) {
            // A key stopped on its way down is stopped on its way up too, also in the game that just came in front.
            let since = ending.map(|(since, _)| since);
            if STOPPED.with(|state| state.get().none()) || since.is_some_and(|since| since.elapsed() >= LAST_RELEASE) {
                for hook in &mut hooks {
                    if !hook.is_null() { UnhookWindowsHookEx(*hook); }
                    *hook = std::ptr::null_mut();
                }
                STOPPED.with(|state| state.set(Stopped::default()));
                if let Some((_, timer)) = ending.take() { KillTimer(std::ptr::null_mut(), timer); }
            } else if since.is_none() {
                ending = Some((Instant::now(), SetTimer(std::ptr::null_mut(), 0, 200, None)));
            }
        }
        if GetMessageW(&mut message, std::ptr::null_mut(), 0, 0) <= 0 { return; }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ENTER: u8 = 0x0d;

    #[test]
    fn a_key_goes_up_as_it_came_down() {
        let mut held = Stopped::default();
        let up = || false;
        // Stopped, with its repeats and its release, also when a game of Steam's comes in front meanwhile.
        assert!(held.stops(Sent::Key(ENTER, true), true, up));
        assert!(held.stops(Sent::Key(ENTER, true), false, up));
        assert!(held.stops(Sent::Key(ENTER, false), false, up) && held.none());
        // Let through in the game, and let go in Aster.
        assert!(!held.stops(Sent::Key(ENTER, true), false, up));
        assert!(!held.stops(Sent::Key(ENTER, true), true, || true));
        assert!(!held.stops(Sent::Key(ENTER, false), true, up) && held.none());
        // Two keys at opposite ends keep to themselves.
        assert!(held.stops(Sent::Key(0, true), true, up) && held.stops(Sent::Key(255, true), true, up));
        assert!(held.stops(Sent::Key(255, false), true, up) && !held.stops(Sent::Key(255, false), true, up));
        assert!(!held.none() && held.stops(Sent::Key(0, false), true, up) && held.none());
    }

    #[test]
    fn a_click_goes_up_as_it_came_down_and_a_move_has_no_end() {
        let mut held = Stopped::default();
        assert!(!held.stops(Sent::Button(1, true), false, || false));
        assert!(!held.stops(Sent::Button(1, false), true, || false));
        assert!(held.stops(Sent::Button(1, true), true, || false) && held.stops(Sent::Button(16, true), true, || false));
        assert!(!held.stops(Sent::Button(2, false), true, || false));
        assert!(held.stops(Sent::Button(1, false), false, || false) && held.stops(Sent::Button(16, false), false, || false));
        assert!(held.stops(Sent::Pointer, true, || false) && !held.stops(Sent::Pointer, false, || false) && held.none());
        assert!(matches!(mouse_event(WM_XBUTTONDOWN, 1 << 16), Some(Sent::Button(8, true))));
        assert!(matches!(mouse_event(WM_XBUTTONUP, 2 << 16), Some(Sent::Button(16, false))));
        assert!(matches!(mouse_event(WM_MOUSEWHEEL, 0xff88_0000), Some(Sent::Pointer)));
    }

    #[test]
    fn a_real_keyboard_a_finger_and_aster_are_never_stopped() {
        assert!(from_a_program(true, 0) && from_a_program(true, 7));
        assert!(!from_a_program(false, 0) && !from_a_program(true, OURS));
        assert!(!from_a_program(true, 0xff51_5780));
    }

    #[test]
    fn steam_has_the_pad_in_its_games_only() {
        // id, window of Steam's, opened by Steam, a game, Steam runs one, whole screen.
        assert!(game_of_steam(Some("steam:620"), false, false, true, false, false));
        assert!(game_of_steam(None, false, true, true, false, false));
        // The small launcher of a game of Steam's, and a program added to Steam.
        assert!(game_of_steam(None, false, true, false, true, false) && game_of_steam(None, false, true, false, false, true));
        assert!(game_of_steam(None, false, false, true, true, true));
        assert!(!game_of_steam(Some("epic:1"), false, false, true, true, true));
        assert!(!game_of_steam(Some("custom:emu-1"), false, false, true, false, true));
        // Not known yet, or never, and the launcher that opened it is gone: Steam runs one and this fills the screen.
        assert!(game_of_steam(None, false, false, false, true, true));
        // A window over a game of Steam's left behind, and a browser Steam opened.
        assert!(!game_of_steam(None, false, false, false, true, false) && !game_of_steam(None, false, true, false, false, false));
        // Steam's own windows, and its Big Picture.
        assert!(!game_of_steam(None, true, true, true, true, false) && game_of_steam(None, true, true, false, false, true));
    }
}
