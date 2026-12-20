//! The performance overlay over a game (Core 1.4.0, T13Overlay): a see-through, click-through window that
//! never takes focus, drawn at the top left of the game's screen while the Performance widget's Select has
//! pinned it, as Aster's notices and button hints are drawn over games (app_hints.rs). It shows over
//! borderless and windowed games; exclusive full screen hides everything that isn't the game.
//!
//! Three levels (FPS only, Compact, Full) in three looks (Glass, OLED, Transparent); the page in the window
//! (src/eternal/perf/Overlay.tsx) draws them. Every second this side reads the figures (frame rate from
//! presentmon.rs, CPU/GPU/RAM from Aster's own system monitor, video memory from performance.rs) and
//! sends them to that window.

use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

pub const LABEL: &str = "core-perf-overlay";
const EVENT: &str = "core-perf-overlay";

#[derive(Deserialize, Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    pub on: bool,
    /// "fps" | "compact" | "full"
    pub level: String,
    /// "glass" | "oled" | "transparent"
    pub style: String,
    /// What Lossless Scaling and OptiScaler do for the game in front ("Frame gen ×2", "FSR 4 · Quality").
    pub lossless: Option<String>,
    pub opti: Option<String>,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct Frame {
    level: String,
    style: String,
    fps: Option<f64>,
    low: Option<f64>,
    frame_ms: Option<f64>,
    cpu: Option<f64>,
    gpu: Option<f64>,
    ram: Option<f64>,
    ram_used: Option<u64>,
    ram_total: Option<u64>,
    vram_used: Option<u64>,
    vram_total: Option<u64>,
    /// The last minute of frame rates, one a second, for the Full level's graph.
    history: Vec<f64>,
    lossless: Option<String>,
    opti: Option<String>,
    /// PresentMon isn't set up yet, or waits for the next sign-in.
    fps_note: Option<String>,
    /// The screen's height against 1080 lines, so the page draws at the board's size on any TV.
    scale: f64,
}

static OPTIONS: LazyLock<Mutex<Options>> = LazyLock::new(|| Mutex::new(Options::default()));
static LOOPING: AtomicBool = AtomicBool::new(false);
static SHOWN: AtomicU64 = AtomicU64::new(0);

pub fn set(app: &AppHandle, options: Options) {
    let on = options.on;
    if let Ok(mut current) = OPTIONS.lock() { *current = options; }
    if on && !LOOPING.swap(true, Ordering::SeqCst) {
        let app = app.clone();
        tauri::async_runtime::spawn(async move { run(app).await; LOOPING.store(false, Ordering::SeqCst); });
        crate::log::info("[core] performance overlay: pinned over games");
    }
    if !on { hide(app); }
}

fn options() -> Options { OPTIONS.lock().map(|options| options.clone()).unwrap_or_default() }

async fn run(app: AppHandle) {
    let mut history: Vec<f64> = Vec::new();
    let mut memory = sysinfo::System::new();
    loop {
        let options = options();
        if !options.on { hide(&app); break; }
        let front = game_in_front();
        let status = crate::eternal::presentmon::status();
        let reading = if status.ready { crate::eternal::presentmon::reading() } else { None };
        if let Some(reading) = &reading { history.push(reading.fps); }
        if history.len() > 60 { history.drain(..history.len() - 60); }
        match front {
            Some(hwnd) => {
                let glance = crate::system_monitor::system_monitor_glance().await.ok()
                    .and_then(|glance| serde_json::to_value(glance).ok());
                let number = |key: &str| glance.as_ref().and_then(|value| value.get(key)).and_then(|value| value.as_f64());
                memory.refresh_memory();
                let vram = crate::eternal::performance::video_memory();
                let frame = Frame {
                    level: options.level.clone(), style: options.style.clone(),
                    fps: reading.as_ref().map(|r| r.fps), low: reading.as_ref().map(|r| r.low), frame_ms: reading.as_ref().map(|r| r.frame_ms),
                    cpu: number("cpu"), gpu: number("gpu"), ram: number("memory"),
                    ram_used: Some(memory.used_memory()).filter(|used| *used > 0), ram_total: Some(memory.total_memory()).filter(|total| *total > 0),
                    vram_used: vram.used, vram_total: vram.total,
                    history: history.clone(),
                    lossless: options.lossless.clone(), opti: options.opti.clone(),
                    fps_note: if status.ready { None } else if status.approved { Some("FPS after a restart".into()) } else { Some("FPS needs a one-time approval".into()) },
                    scale: 1.0,
                };
                show(&app, hwnd, &options.level, frame);
            }
            None => hide(&app),
        }
        tokio::time::sleep(Duration::from_millis(1000)).await;
    }
}

/// The window in front, when it's a game's (not Core's, not the desktop's).
#[cfg(windows)]
fn game_in_front() -> Option<isize> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};
    let hwnd = unsafe { GetForegroundWindow() };
    if hwnd.is_null() { return None; }
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
    if pid == 0 || pid == std::process::id() { return None; }
    let presenting = crate::eternal::presentmon::status().ready
        && crate::eternal::presentmon::reading().is_some_and(|reading| reading.pid == pid);
    (presenting || crate::launcher::window_game_id(pid).is_some()).then_some(hwnd as isize)
}
#[cfg(not(windows))]
fn game_in_front() -> Option<isize> { None }

#[cfg(windows)]
fn show(app: &AppHandle, front: isize, level: &str, mut frame: Frame) {
    use tauri::{WebviewUrl, WebviewWindowBuilder};
    use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE,
        HWND_TOPMOST, SWP_NOACTIVATE, SWP_SHOWWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT};
    let bounds = unsafe {
        let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..MONITORINFO::default() };
        if GetMonitorInfoW(MonitorFromWindow(front as _, MONITOR_DEFAULTTONEAREST), &mut info) == 0 { return; }
        info.rcMonitor
    };
    let (width, height) = (bounds.right - bounds.left, bounds.bottom - bounds.top);
    if height <= 0 || width <= 0 { return; }
    frame.scale = f64::from(height) / 1080.0;
    // Room for the level at the top left; the rest of the window is see-through and lets the pointer through.
    let (share_w, share_h) = match level { "full" => (0.24, 0.52), "compact" => (0.42, 0.14), _ => (0.16, 0.14) };
    let (w, h) = ((width as f64 * share_w) as i32, (height as f64 * share_h) as i32);
    let shown = SHOWN.fetch_add(1, Ordering::Relaxed) + 1;
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if SHOWN.load(Ordering::Relaxed) != shown { return; }
        let window = handle.get_webview_window(LABEL).or_else(|| {
            let mut builder = WebviewWindowBuilder::new(&handle, LABEL, WebviewUrl::App("index.html?overlay=core-perf".into()))
                .title("Core").visible(false).focused(false).focusable(false).decorations(false)
                .transparent(true).resizable(false).skip_taskbar(true).shadow(false)
                .data_directory(crate::paths::get().main_webview().to_path_buf());
            // Windows sharing a WebView2 profile need the same browser options (app_hints.rs).
            if let Some(args) = handle.config().app.windows.iter().find(|window| window.label == "main")
                .and_then(|window| window.additional_browser_args.as_deref()) {
                builder = builder.additional_browser_args(args);
            }
            builder.build().map_err(|error| crate::log::warn(&format!("[core] performance overlay: window unavailable ({error})"))).ok()
        });
        let Some(window) = window else { return };
        let _ = window.set_ignore_cursor_events(true);
        let placed = window.hwnd().is_ok_and(|hwnd| unsafe {
            let style = GetWindowLongPtrW(hwnd.0, GWL_EXSTYLE);
            SetWindowLongPtrW(hwnd.0, GWL_EXSTYLE, style | (WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT) as isize);
            SetWindowPos(hwnd.0, HWND_TOPMOST, bounds.left, bounds.top, w, h, SWP_NOACTIVATE | SWP_SHOWWINDOW) != 0
        });
        if !placed { return; }
        let _ = window.emit_to(LABEL, EVENT, frame);
    });
}
#[cfg(not(windows))]
fn show(_app: &AppHandle, _front: isize, _level: &str, _frame: Frame) {}

fn hide(app: &AppHandle) {
    let shown = SHOWN.fetch_add(1, Ordering::Relaxed) + 1;
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if SHOWN.load(Ordering::Relaxed) != shown { return; }
        if let Some(window) = handle.get_webview_window(LABEL) { let _ = window.hide(); }
    });
}
