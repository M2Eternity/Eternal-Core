//! Core 1.4.0, picture in picture (board T13Pip). A video playing in Core shrinks into a small window that
//! stays above the game in a corner and never takes the focus, so the controller stays with the game. The page
//! (src/eternal/media/pip.ts) decides what plays there; this module only places the window and listens for
//! View + Menu (touchpad + Options on a PlayStation pad) while a game is in front, when Core's page can't hear
//! the pad, to bring the video back to full screen.

use serde::Deserialize;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager};

pub(crate) const LABEL: &str = "core-pip";
static OPEN: AtomicBool = AtomicBool::new(false);
static CHORD: AtomicBool = AtomicBool::new(false);

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "kebab-case")]
pub enum Corner { TopLeft, TopRight, BottomLeft, BottomRight }

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Size { Small, Medium, Large }

impl Size {
    /// The window's share of the screen's width.
    fn share(self) -> f64 { match self { Size::Small => 0.24, Size::Medium => 0.33, Size::Large => 0.45 } }
}

pub(crate) fn is_open() -> bool { OPEN.load(Ordering::Acquire) }

/// Every tick of the controller loop: View and Menu held together on any pad. While the window is up and a
/// game is in front, the press asks Core's page to bring the video back.
pub(crate) fn pad(app: &AppHandle, chord: bool) {
    if CHORD.swap(chord, Ordering::AcqRel) == chord || !chord { return; }
    // Over an emulator with Core's shortcut scheme, View + Menu is Select + Start: Core's in-game menu has it.
    if is_open() && !super::procs::core_in_front() && !crate::emulators::core_hotkeys::menu_chord_applies(app) {
        crate::log::info("pip: View + Menu over the game");
        let _ = app.emit_to("main", "core-pip-chord", ());
    }
}

/// Opens (or moves) the window over the screen of the window in front.
pub(crate) fn place(app: &AppHandle, corner: Corner, size: Size) -> Result<(), String> {
    #[cfg(windows)]
    {
        use tauri::{WebviewUrl, WebviewWindowBuilder};
        use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos,
            GWL_EXSTYLE, HWND_TOPMOST, SWP_NOACTIVATE, SWP_SHOWWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW};
        let handle = app.clone();
        let (sender, receiver) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let result = (|| {
                // The screen the game (or Core) is on; the work area keeps it clear of a taskbar on a desktop.
                let (bounds, work) = unsafe {
                    let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..MONITORINFO::default() };
                    if GetMonitorInfoW(MonitorFromWindow(GetForegroundWindow(), MONITOR_DEFAULTTONEAREST), &mut info) == 0 {
                        return Err("No screen to show it on".to_owned());
                    }
                    (info.rcMonitor, info.rcWork)
                };
                let _ = bounds;
                let screen_w = (work.right - work.left) as f64;
                let width = (screen_w * size.share()).round() as i32;
                let height = (width as f64 * 9.0 / 16.0).round() as i32;
                let margin = (screen_w * 0.0125).round() as i32;
                let x = match corner { Corner::TopLeft | Corner::BottomLeft => work.left + margin, _ => work.right - margin - width };
                let y = match corner { Corner::TopLeft | Corner::TopRight => work.top + margin, _ => work.bottom - margin - height };
                let window = match handle.get_webview_window(LABEL) {
                    Some(window) => window,
                    None => {
                        let mut builder = WebviewWindowBuilder::new(&handle, LABEL, WebviewUrl::App("index.html?overlay=core-pip".into()))
                            .title("Core").visible(false).focused(false).focusable(false).decorations(false)
                            .transparent(true).resizable(false).skip_taskbar(true).shadow(false).always_on_top(true)
                            .data_directory(crate::paths::get().main_webview().to_path_buf());
                        if let Some(args) = handle.config().app.windows.iter().find(|window| window.label == "main")
                            .and_then(|window| window.additional_browser_args.as_deref()) {
                            builder = builder.additional_browser_args(args);
                        }
                        builder.build().map_err(|error| format!("The window didn't open ({error})"))?
                    }
                };
                let hwnd = window.hwnd().map_err(|_| "The window didn't open".to_owned())?;
                unsafe {
                    let style = GetWindowLongPtrW(hwnd.0, GWL_EXSTYLE);
                    SetWindowLongPtrW(hwnd.0, GWL_EXSTYLE, style | (WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW) as isize);
                    if SetWindowPos(hwnd.0, HWND_TOPMOST, x, y, width, height, SWP_NOACTIVATE | SWP_SHOWWINDOW) == 0 {
                        return Err("The window couldn't be placed".to_owned());
                    }
                }
                OPEN.store(true, Ordering::Release);
                Ok(())
            })();
            let _ = sender.send(result);
        }).map_err(|_| "The window didn't open".to_owned())?;
        receiver.recv_timeout(std::time::Duration::from_secs(5)).map_err(|_| "The window didn't open".to_owned())?
    }
    #[cfg(not(windows))]
    { let _ = (app, corner, size); Err("Picture in picture needs Windows".into()) }
}

/// Takes the window away (its page has already stopped the video); with `front`, Core comes back in front for
/// the video to carry on full screen.
pub(crate) fn close(app: &AppHandle, front: bool) {
    OPEN.store(false, Ordering::Release);
    if let Some(window) = app.get_webview_window(LABEL) { let _ = window.destroy(); }
    if front { crate::launcher::to_front(app); }
}
