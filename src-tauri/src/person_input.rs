// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! When the player last touched something, without the reports of a pad nobody is holding.
//!
//! Windows' last-input time also counts controller reports. A DualSense in its full report mode sends about four
//! hundred a second lying on a table (measured 28 Dec: 12,446 in 30 seconds, no stick, trigger or button changed),
//! so that time always said «now» and every check that nobody had touched anything since a moment failed.
//! While such a pad is connected the keyboard and the mouse are listened to directly, and the pad counts when one
//! of its controls is pressed or let go. Which key it was is never read. With no such pad nothing runs and Windows' time is used.
//!
//! 30 Dec: while a 2026 Steam Controller is in use the same listener also hears whether the pad's own keyboard or mouse
//! says something. They are kept off (steam_controller.rs), so one word means that they are back.

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use windows_sys::Win32::Foundation::HWND;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
use windows_sys::Win32::UI::Input::{GetRawInputData, GetRawInputDeviceInfoW, GetRegisteredRawInputDevices, RegisterRawInputDevices, HRAWINPUT,
    RAWINPUT, RAWINPUTDEVICE, RAWINPUTHEADER, RIDEV_INPUTSINK, RIDEV_REMOVE, RIDI_DEVICENAME, RID_HEADER, RID_INPUT, RIM_TYPEMOUSE};
use windows_sys::Win32::UI::WindowsAndMessaging::{CreateWindowExW, DestroyWindow, DispatchMessageW, GetForegroundWindow, GetMessageW, SetTimer,
    HWND_MESSAGE, MSG, RI_MOUSE_HWHEEL, RI_MOUSE_WHEEL, WM_INPUT, WM_TIMER};

static WANTED: AtomicBool = AtomicBool::new(false);
/// The other reason to listen: a Steam Controller in somebody's hands.
static STEAM_CONTROLLER: AtomicBool = AtomicBool::new(false);
static RUNNING: AtomicBool = AtomicBool::new(false);
static LISTENING: AtomicBool = AtomicBool::new(false);
// Only the listener writes the first two, only the pad loop the third.
static KEYS: AtomicU32 = AtomicU32::new(0);
/// As KEYS, without what the pad's own use explains (guide::near_pad): Steam moves the mouse with a stick.
static HANDS: AtomicU32 = AtomicU32::new(0);
static PAD: AtomicU32 = AtomicU32::new(0);
/// Windows' time as the listener ended. Until it moves, its last input was a report of the pad that left.
static LEFT: AtomicU32 = AtomicU32::new(0);

// HID usages of the generic desktop page.
const MOUSE: u16 = 2;
const KEYBOARD: u16 = 6;

fn windows_time() -> Option<u32> {
    let mut input = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    (unsafe { GetLastInputInfo(&mut input) } != 0).then_some(input.dwTime)
}

fn without_the_pad_that_left(known: impl Fn() -> u32) -> Option<u32> {
    windows_time().map(|at| if at != 0 && at == LEFT.load(Ordering::Acquire) { known() } else { at })
}

/// The last touch, in GetTickCount time: Windows' own time, unless a pad that never stops reporting is connected.
pub(crate) fn tick() -> Option<u32> {
    let known = || later(KEYS.load(Ordering::Acquire), PAD.load(Ordering::Acquire));
    if LISTENING.load(Ordering::Acquire) { Some(known()) } else { without_the_pad_that_left(known) }
}

/// The same without the pad's own controls.
pub(crate) fn keys() -> Option<u32> {
    let known = || KEYS.load(Ordering::Acquire);
    if LISTENING.load(Ordering::Acquire) { Some(known()) } else { without_the_pad_that_left(known) }
}

/// The last touch of the keyboard or the mouse that no pad use explains, while they are listened to directly.
pub(crate) fn hands() -> Option<u32> {
    LISTENING.load(Ordering::Acquire).then(|| HANDS.load(Ordering::Acquire))
}

fn later(old: u32, new: u32) -> u32 { if new.wrapping_sub(old) as i32 > 0 { new } else { old } }

/// A button, a stick or a trigger of a pad was pressed or let go (the pad loop in guide.rs).
pub(crate) fn pad_changed() {
    PAD.store(unsafe { windows_sys::Win32::System::SystemInformation::GetTickCount() }, Ordering::Release);
}

/// Called every second by the pad loop: whether a pad that may report without being touched is connected.
/// An XInput pad reports only what changes and needs none of this.
pub(crate) fn resting_pad(connected: bool) {
    WANTED.store(connected, Ordering::Release);
    if connected { start(); }
}

/// Called with every look at a Steam Controller (steam_controller.rs).
pub(crate) fn hear_steam_controller(in_use: bool) {
    STEAM_CONTROLLER.store(in_use, Ordering::Release);
    if in_use { start(); }
}

fn start() {
    if !RUNNING.swap(true, Ordering::AcqRel) {
        let _ = std::thread::Builder::new().name("Aster player input".into()).spawn(listen);
    }
}

/// The keyboard or the mouse of a 2026 Steam Controller, by the name Windows gives the device, on the cable, through the
/// receiver or over Bluetooth.
fn steam_controller(name: &str) -> bool {
    let name = name.to_ascii_uppercase();
    (name.contains("VID_28DE") || name.contains("VID&000228DE"))
        && (0x1302..=0x1305).any(|product| name.contains(&format!("PID_{product:04X}")) || name.contains(&format!("PID&{product:04X}")))
}

/// Which device spoke, never what it said. `known`: the devices already asked for their name.
fn from_steam_controller(handle: HRAWINPUT, known: &mut Vec<(isize, bool)>) -> bool {
    let head = std::mem::size_of::<RAWINPUTHEADER>() as u32;
    let mut header = RAWINPUTHEADER::default();
    let mut size = head;
    if unsafe { GetRawInputData(handle, RID_HEADER, (&mut header as *mut RAWINPUTHEADER).cast(), &mut size, head) } != head { return false; }
    // What a program sends has no device.
    if header.hDevice.is_null() { return false; }
    let device = header.hDevice as isize;
    if let Some((_, answer)) = known.iter().find(|(id, _)| *id == device) { return *answer; }
    let mut name = [0u16; 512];
    let mut units = name.len() as u32;
    let read = unsafe { GetRawInputDeviceInfoW(header.hDevice, RIDI_DEVICENAME, name.as_mut_ptr().cast(), &mut units) };
    let answer = read != u32::MAX && steam_controller(&String::from_utf16_lossy(name.split(|unit| *unit == 0).next().unwrap_or_default()));
    known.push((device, answer));
    answer
}

/// Two windows: what reaches the second is a key, and nothing of it is ever asked but the device it came from.
fn devices(flags: u32, windows: [HWND; 2]) -> [RAWINPUTDEVICE; 2] {
    [(MOUSE, windows[0]), (KEYBOARD, windows[1])].map(|(usage, window)| RAWINPUTDEVICE { usUsagePage: 1, usUsage: usage, dwFlags: flags, hwndTarget: window })
}

fn register(devices: &[RAWINPUTDEVICE; 2]) -> bool {
    unsafe { RegisterRawInputDevices(devices.as_ptr(), 2, std::mem::size_of::<RAWINPUTDEVICE>() as u32) != 0 }
}

/// A process has one listener for each kind of device and the last to ask gets it, without the first being told.
fn still_ours(windows: [HWND; 2]) -> bool {
    let mut found = [RAWINPUTDEVICE::default(); 16];
    let mut count = found.len() as u32;
    let read = unsafe { GetRegisteredRawInputDevices(found.as_mut_ptr(), &mut count, std::mem::size_of::<RAWINPUTDEVICE>() as u32) };
    read != u32::MAX && [(MOUSE, windows[0]), (KEYBOARD, windows[1])].iter().all(|(usage, window)| found.iter().take(read as usize)
        .any(|device| device.usUsagePage == 1 && device.usUsage == *usage && device.hwndTarget == *window))
}

/// A mouse report without movement,
/// buttons or wheel is nobody, and neither is a wheel with no mouse behind it: a program sends one as a game takes
/// the screen (measured 28 Dec, once at every start in exclusive fullscreen).
fn touched(handle: HRAWINPUT) -> bool {
    let head = std::mem::size_of::<RAWINPUTHEADER>() as u32;
    let mut header = RAWINPUTHEADER::default();
    let mut size = head;
    if unsafe { GetRawInputData(handle, RID_HEADER, (&mut header as *mut RAWINPUTHEADER).cast(), &mut size, head) } != head { return false; }
    if header.dwType != RIM_TYPEMOUSE { return false; }
    let mut input = RAWINPUT::default();
    let mut size = std::mem::size_of::<RAWINPUT>() as u32;
    let read = unsafe { GetRawInputData(handle, RID_INPUT, (&mut input as *mut RAWINPUT).cast(), &mut size, head) };
    if read == 0 || read == u32::MAX { return false; }
    let mouse = unsafe { input.data.mouse };
    let buttons = u32::from(unsafe { mouse.Anonymous.Anonymous.usButtonFlags });
    by_hand((mouse.lLastX, mouse.lLastY), buttons, !header.hDevice.is_null())
}

fn by_hand(moved: (i32, i32), buttons: u32, mouse: bool) -> bool {
    moved != (0, 0) || (if mouse { buttons } else { buttons & !(RI_MOUSE_WHEEL | RI_MOUSE_HWHEEL) }) != 0
}

/// The player's last touch is known from here on.
fn hear_the_player() {
    // With the screen off, what Windows calls «now» are the reports of the pad itself: after a wake it leaves and
    // comes back, and nobody has touched anything.
    if crate::system::screen_lit() {
        let now = windows_time().unwrap_or(0);
        KEYS.store(now, Ordering::Release);
        PAD.store(now, Ordering::Release);
    }
    HANDS.store(crate::guide::input_without_pad().unwrap_or(0), Ordering::Release);
    LISTENING.store(true, Ordering::Release);
}

fn leave_the_player() {
    if !LISTENING.load(Ordering::Acquire) { return; }
    LEFT.store(windows_time().unwrap_or(0), Ordering::Release);
    LISTENING.store(false, Ordering::Release);
}

/// Lives while such a pad is connected. If the listener is refused or taken by something else, Windows' time is
/// used again until Aster is restarted: that is how it was before, never a player nobody hears.
fn listen() {
    unsafe {
        let class: Vec<u16> = "STATIC\0".encode_utf16().collect();
        let windows = [(); 2].map(|_| CreateWindowExW(0, class.as_ptr(), std::ptr::null(), 0, 0, 0, 0, 0, HWND_MESSAGE,
            std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null()));
        let close = || for window in windows { if !window.is_null() { DestroyWindow(window); } };
        // The window library asks for the same two devices at the start and nothing in Aster uses what it hears.
        if windows.iter().any(|window| window.is_null()) || SetTimer(windows[0], 1, 250, None) == 0 || !register(&devices(RIDEV_INPUTSINK, windows)) {
            crate::log::warn("player input: the keyboard and the mouse cannot be listened to, Windows' time is used");
            close();
            return;
        }
        if WANTED.load(Ordering::Acquire) { hear_the_player(); }
        let mut known = Vec::new();
        let mut message: MSG = std::mem::zeroed();
        while GetMessageW(&mut message, std::ptr::null_mut(), 0, 0) > 0 {
            if message.message == WM_INPUT && STEAM_CONTROLLER.load(Ordering::Acquire)
                && from_steam_controller(message.lParam as HRAWINPUT, &mut known) {
                crate::steam_haptics::heard_own_keys();
            } else if message.message == WM_INPUT && LISTENING.load(Ordering::Acquire)
                && (message.hwnd == windows[1] || touched(message.lParam as HRAWINPUT)) {
                KEYS.store(message.time, Ordering::Release);
                if !crate::guide::near_pad(message.time) { HANDS.store(message.time, Ordering::Release); }
            } else if message.message == WM_TIMER {
                if !still_ours(windows) {
                    LISTENING.store(false, Ordering::Release);
                    crate::log::warn("player input: the listener was taken, Windows' time is used");
                    close();
                    return;
                }
                let wanted = WANTED.load(Ordering::Acquire);
                if !wanted { leave_the_player(); } else if !LISTENING.load(Ordering::Acquire) { hear_the_player(); }
                if !wanted && !STEAM_CONTROLLER.load(Ordering::Acquire) { break; }
                // Windows may not give an ordinary program what is typed over one of an administrator: its own time there.
                if wanted && crate::app_controller::elevated(GetForegroundWindow()) {
                    let now = windows_time().unwrap_or(message.time);
                    KEYS.store(now, Ordering::Release);
                    if !crate::guide::near_pad(now) { HANDS.store(now, Ordering::Release); }
                }
            }
            DispatchMessageW(&message);
        }
        leave_the_player();
        register(&devices(RIDEV_REMOVE, [std::ptr::null_mut(); 2]));
        close();
        RUNNING.store(false, Ordering::Release);
    }
}

#[cfg(test)]
#[test]
fn the_later_of_two_touches_is_the_last_one() {
    assert_eq!(later(1_000, 1_016), 1_016);
    assert_eq!(later(1_016, 1_000), 1_016);
    assert_eq!(later(1_016, 1_016), 1_016);
    // GetTickCount starts again from zero after 49 days.
    assert_eq!(later(u32::MAX - 10, 20), 20);
    assert_eq!(later(20, u32::MAX - 10), 20);
}

#[cfg(test)]
#[test]
fn only_the_keyboard_and_the_mouse_of_a_steam_controller_of_2026_are_its_own() {
    assert!(steam_controller(r"\\?\HID#VID_28DE&PID_1304&MI_00#8&1&0&0000#{884b96c3-56ef-11d1-bc8c-00a0c91405dd}"));
    assert!(steam_controller(r"\\?\hid#{00001812-0000-1000-8000-00805f9b34fb}_dev_vid&000228de_pid&1303_rev&0001#9&1&0&0000#{378de44c-56ef-11d1-bc8c-00a0c91405dd}"));
    // The one of 2015, and a keyboard.
    assert!(!steam_controller(r"\\?\HID#VID_28DE&PID_1102&MI_00#8&1&0&0000") && !steam_controller(r"\\?\HID#VID_046D&PID_1304#8&1&0&0000"));
}

#[cfg(test)]
#[test]
fn a_wheel_with_no_mouse_behind_it_is_nobody() {
    const LEFT_DOWN: u32 = 1;
    assert!(!by_hand((0, 0), RI_MOUSE_WHEEL, false));
    assert!(!by_hand((0, 0), RI_MOUSE_HWHEEL, false));
    assert!(!by_hand((0, 0), 0, true));
    assert!(by_hand((0, 0), RI_MOUSE_WHEEL, true));
    assert!(by_hand((0, 0), LEFT_DOWN, false));
    assert!(by_hand((0, 0), LEFT_DOWN | RI_MOUSE_WHEEL, false));
    assert!(by_hand((1, 0), 0, true));
}
