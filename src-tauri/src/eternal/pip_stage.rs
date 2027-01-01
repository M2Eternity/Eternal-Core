//! Core 4.1.0 (drawing 109 M41Pip, review item 23: "No gap any more. The big picture itself shrinks into the corner").
//!
//! The small window plays the film in a player of its own, which needs a moment before its first frame; until 4.1.0 the game
//! came back with nothing in the corner for about half a second. Now Windows' own compositor shows Core's window, film and
//! all, as a live picture in a plain window over everything (DwmRegisterThumbnail, what Alt + Tab uses), and that picture
//! shrinks into the small window's place while the game comes back behind it. The film in Core's window keeps playing
//! meanwhile, so the picture never stops; the small window appears over it at its first frame, at the same second, and this
//! one goes.
//! Nothing is hooked, copied or read: Windows draws it. If Windows refuses, `begin` says false and the hand-over is the one
//! from before. The window goes by itself after eight seconds whatever happens.

#[cfg(windows)]
pub(crate) use win::{active, begin, end};

/// The picture's place at `t` (0 to 1) between the whole screen and the small window: quick to leave, long to settle
/// (pip.rs `glide_point`'s curve), size and place together.
pub fn between(from: [i32; 4], to: [i32; 4], t: f64) -> [i32; 4] {
    let k = 1.0 - (1.0 - t.clamp(0.0, 1.0)).powi(5);
    let mut out = [0; 4];
    for (side, value) in out.iter_mut().enumerate() { *value = (f64::from(from[side]) + f64::from(to[side] - from[side]) * k).round() as i32; }
    out
}

/// The part of a `width` x `height` picture to show at `k` of the way: all of it at first, and in the end only the middle that
/// has the small window's shape, so a film's black bars slide out of sight as it shrinks.
pub fn part(width: i32, height: i32, shape: f64, t: f64) -> [i32; 4] {
    let (w, h) = (f64::from(width), f64::from(height));
    let (mut cut_w, mut cut_h) = (w, h);
    if shape.is_finite() && shape > 0.2 && shape < 5.0 { if shape > w / h { cut_h = w / shape; } else { cut_w = h * shape; } }
    let k = 1.0 - (1.0 - t.clamp(0.0, 1.0)).powi(5);
    let (now_w, now_h) = (w + (cut_w - w) * k, h + (cut_h - h) * k);
    let (x, y) = ((w - now_w) / 2.0, (h - now_h) / 2.0);
    [x.round() as i32, y.round() as i32, (x + now_w).round() as i32, (y + now_h).round() as i32]
}

#[cfg(not(windows))]
pub(crate) fn begin(_: &tauri::AppHandle, _: u32) -> bool { false }
#[cfg(not(windows))]
pub(crate) fn end() {}
#[cfg(not(windows))]
pub(crate) fn active() -> bool { false }

#[cfg(windows)]
mod win {
    use super::{between, part};
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use std::time::{Duration, Instant};
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows_sys::Win32::Graphics::Dwm::{DwmFlush, DwmRegisterThumbnail, DwmUnregisterThumbnail, DwmUpdateThumbnailProperties,
        DWM_THUMBNAIL_PROPERTIES, DWM_TNP_OPACITY, DWM_TNP_RECTDESTINATION, DWM_TNP_RECTSOURCE, DWM_TNP_SOURCECLIENTAREAONLY, DWM_TNP_VISIBLE};
    use windows_sys::Win32::Graphics::Gdi::{GetStockObject, BLACK_BRUSH};
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    static ON: AtomicBool = AtomicBool::new(false);
    static OVER: AtomicBool = AtomicBool::new(false);
    static SERIAL: AtomicU64 = AtomicU64::new(0);
    const LONGEST: Duration = Duration::from_secs(8);

    pub(crate) fn active() -> bool { ON.load(Ordering::Acquire) }
    /// The small window shows its first frame (or the hand-over stopped): the picture goes a moment later, under it.
    pub(crate) fn end() { OVER.store(true, Ordering::Release); }

    unsafe extern "system" fn proc(hwnd: HWND, message: u32, w: WPARAM, l: LPARAM) -> LRESULT {
        match message {
            WM_NCHITTEST => HTTRANSPARENT as LRESULT,
            WM_MOUSEACTIVATE => MA_NOACTIVATE as LRESULT,
            _ => unsafe { DefWindowProcW(hwnd, message, w, l) },
        }
    }

    fn rect_of(hwnd: HWND) -> Option<[i32; 4]> {
        let mut rect = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        (unsafe { GetWindowRect(hwnd, &mut rect) } != 0 && rect.right > rect.left && rect.bottom > rect.top).then_some([rect.left, rect.top, rect.right, rect.bottom])
    }

    /// Puts the live picture of Core's window over the screen and shrinks it to the small window's place over `ms`. True once it
    /// is on screen (so the game can come in front behind it). The small window must have been placed already. Blocking.
    pub(crate) fn begin(app: &tauri::AppHandle, ms: u32) -> bool {
        let Some(main) = crate::eternal::window_lookup::main_window(app).and_then(|window| window.hwnd().ok()).map(|hwnd| hwnd.0 as isize) else { return false };
        let pip = crate::eternal::pip::window_handle();
        if pip == 0 || ON.swap(true, Ordering::AcqRel) { return false; }
        OVER.store(false, Ordering::Release);
        let serial = SERIAL.fetch_add(1, Ordering::AcqRel) + 1;
        let (ready, shown) = std::sync::mpsc::channel();
        let made = std::thread::Builder::new().name("core-pip-stage".into()).spawn(move || {
            let result = unsafe { run(main as HWND, pip as HWND, ms, &ready) };
            if let Err(reason) = result { crate::log::info(&format!("[core:pip] the big picture can't shrink by itself here ({reason}); handed over as before")); let _ = ready.send(false); }
            if SERIAL.load(Ordering::Acquire) == serial { ON.store(false, Ordering::Release); }
        }).is_ok();
        if !made { ON.store(false, Ordering::Release); return false; }
        shown.recv_timeout(Duration::from_millis(600)).unwrap_or_else(|_| { end(); false })
    }

    unsafe fn run(main: HWND, pip: HWND, ms: u32, ready: &std::sync::mpsc::Sender<bool>) -> Result<(), &'static str> {
        unsafe {
            if IsWindowVisible(main) == 0 || IsIconic(main) != 0 { return Err("Core's window isn't on screen"); }
            let from = rect_of(main).ok_or("Core's window has no place")?;
            let module = GetModuleHandleW(std::ptr::null());
            let class: Vec<u16> = "CorePipStage\0".encode_utf16().collect();
            let wanted = WNDCLASSW { style: 0, lpfnWndProc: Some(proc), cbClsExtra: 0, cbWndExtra: 0, hInstance: module, hIcon: std::ptr::null_mut(),
                hCursor: std::ptr::null_mut(), hbrBackground: GetStockObject(BLACK_BRUSH) as _, lpszMenuName: std::ptr::null(), lpszClassName: class.as_ptr() };
            RegisterClassW(&wanted); // already registered: the same class serves
            let stage = CreateWindowExW(WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT, class.as_ptr(), class.as_ptr(), WS_POPUP,
                from[0], from[1], from[2] - from[0], from[3] - from[1], std::ptr::null_mut(), std::ptr::null_mut(), module, std::ptr::null());
            if stage.is_null() { return Err("no window"); }
            let mut picture = 0isize;
            if DwmRegisterThumbnail(stage, main, &mut picture) < 0 || picture == 0 { DestroyWindow(stage); return Err("Windows gave no live picture"); }
            let (width, height) = (from[2] - from[0], from[3] - from[1]);
            let show = |place: [i32; 4], source: [i32; 4], opacity: u8| {
                let properties = DWM_THUMBNAIL_PROPERTIES {
                    dwFlags: DWM_TNP_RECTDESTINATION | DWM_TNP_RECTSOURCE | DWM_TNP_OPACITY | DWM_TNP_VISIBLE | DWM_TNP_SOURCECLIENTAREAONLY,
                    rcDestination: RECT { left: 0, top: 0, right: place[2] - place[0], bottom: place[3] - place[1] },
                    rcSource: RECT { left: source[0], top: source[1], right: source[2], bottom: source[3] }, opacity, fVisible: 1, fSourceClientAreaOnly: 1 };
                DwmUpdateThumbnailProperties(picture, &properties) >= 0
            };
            let ok = show(from, [0, 0, width, height], 255);
            if ok {
                // Under the small window from the start, over everything else.
                SetWindowPos(stage, HWND_TOPMOST, from[0], from[1], width, height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
                SetWindowPos(pip, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
                DwmFlush();
                DwmFlush();
            }
            let _ = ready.send(ok);
            let began = Instant::now();
            let mut gone: Option<Instant> = None;
            let (mut frames, mut slow) = (0u32, 0u32);
            let mut last = Instant::now();
            while ok {
                let mut message: MSG = std::mem::zeroed();
                while PeekMessageW(&mut message, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 { DispatchMessageW(&message); }
                // The small window's place is read each time: it may still take the film's shape, or a calmer corner.
                let Some(to) = rect_of(pip) else { break }; // it was closed
                let t = if ms == 0 { 1.0 } else { began.elapsed().as_secs_f64() * 1000.0 / f64::from(ms) };
                let place = between(from, to, t);
                let source = part(width, height, f64::from(to[2] - to[0]) / f64::from(to[3] - to[1]), t);
                SetWindowPos(stage, HWND_TOPMOST, place[0], place[1], place[2] - place[0], place[3] - place[1], SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOREDRAW);
                if !show(place, source, 255) { break; }
                if OVER.load(Ordering::Acquire) && t >= 1.0 && gone.is_none() { gone = Some(Instant::now()); }
                if gone.is_some_and(|at| at.elapsed() > Duration::from_millis(120)) || began.elapsed() > LONGEST { break; }
                DwmFlush(); // once per picture of the screen
                if t < 1.0 { frames += 1; if last.elapsed() > Duration::from_millis(34) { slow += 1; } }
                last = Instant::now();
            }
            DwmUnregisterThumbnail(picture);
            DestroyWindow(stage);
            if !ok { return Err("Windows wouldn't draw it"); }
            crate::log::info(&format!("[core:pip] the big picture shrank into its corner: {frames} frames in {ms} ms, {slow} slow; gone after {} ms", began.elapsed().as_millis()));
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_starts_as_the_whole_screen_and_ends_as_the_small_window() {
        let (from, to) = ([0, 0, 3840, 2160], [2500, 48, 3792, 775]);
        assert_eq!(between(from, to, 0.0), from);
        assert_eq!(between(from, to, 1.0), to);
        assert_eq!(between(from, to, 4.0), to);
        let half = between(from, to, 0.5);
        assert!(half[0] > 1250 && half[0] < 2500, "past the middle: quick to leave");
        for t in 0..100 { let now = between(from, to, f64::from(t) / 100.0); assert!(now[2] > now[0] && now[3] > now[1]); }
    }

    #[test]
    fn a_wide_films_bars_slide_out_of_sight() {
        assert_eq!(part(3840, 2160, 16.0 / 9.0, 1.0), [0, 0, 3840, 2160]);
        assert_eq!(part(3840, 2160, 2.4, 0.0), [0, 0, 3840, 2160]);
        assert_eq!(part(3840, 2160, 2.4, 1.0), [0, 280, 3840, 1880]);
        assert_eq!(part(3840, 2160, f64::NAN, 1.0), [0, 0, 3840, 2160]);
    }
}
