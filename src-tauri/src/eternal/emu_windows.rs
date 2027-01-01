//! Core 4.1.0 (tour items 5 and 43): the one owner of an emulator's windows. For an emulator with a full screen of its own
//! (emu_window_rules.rs has the list and every decision), Core's frame and fit code leaves its windows alone
//! (gaming_mode.rs and emulator_screen.rs ask `owns`), and this file looks at them for as long as the game runs: a title bar
//! or a menu gets that emulator's own full-screen key, held long enough, in that window, asked again with growing pauses.
//! Two-screen games (two_screen_games.rs) use the same looks and the same key for both windows.
//!
//! Never while the emulator isn't in front, never in a suspended one. Log prefix `[core:emuwindow]`.

use std::path::Path;

#[cfg(windows)]
pub(crate) use native::{front, owns, press_held, seat, seat_all, windows_of, Keeper, Watched};

/// An emulator game is about to start: its windows are this file's from their first moment until the emulator closes.
#[cfg(windows)]
pub fn begin(game: &str, preset: &str, binary: &Path, args: &[String]) { native::begin(game, preset, binary, args); }
#[cfg(not(windows))]
pub fn begin(_game: &str, _preset: &str, _binary: &Path, _args: &[String]) {}

/// The program names an emulator's windows can come from (Core's verified Cemu runs as its frame-ready copy).
pub(crate) fn programs(preset: &str, binary: &Path) -> Vec<String> {
    let mut names: Vec<String> = binary.file_name().map(|name| name.to_string_lossy().to_lowercase()).into_iter().collect();
    if preset == "cemu" { names.push("cemu-aster-frameready-2.6.exe".into()); }
    names
}

/// Xenia leaves full screen on a fast double click; its own option turns that off (Canary builds that have it: an unknown
/// option would stop Xenia from starting, so the program itself is asked first).
pub(crate) fn xenia_stays_full(binary: &Path, args: &mut Vec<String>) {
    const OPTION: &str = "disable_doubleclick_fullscreen";
    if args.iter().any(|arg| arg.trim_start_matches('-').starts_with(OPTION)) { return; }
    let Ok(program) = std::fs::read(binary) else { return };
    if has(&program, OPTION.as_bytes()) { args.insert(0, format!("--{OPTION}=true")); }
}

/// Pure: whether these bytes hold this name.
fn has(bytes: &[u8], name: &[u8]) -> bool {
    let first = name[0];
    let mut rest = bytes;
    while let Some(at) = rest.iter().position(|byte| *byte == first) {
        if rest[at..].starts_with(name) { return true; }
        rest = &rest[at + 1..];
    }
    false
}

#[cfg(windows)]
mod native {
    use super::super::emu_window_rules::{look, own, together, windowed, Area, Asks, Look, Own, Shape, Step, Toggle, HOLD};
    use std::collections::HashMap;
    use std::path::Path;
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use std::sync::Mutex;
    use std::time::{Duration, Instant};
    use windows_sys::Win32::Foundation::{HWND, LPARAM, POINT, RECT};
    use windows_sys::Win32::Graphics::Gdi::{ClientToScreen, GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{MapVirtualKeyW, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP,
        MAPVK_VK_TO_VSC, VK_F11, VK_MENU, VK_RETURN};
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    struct Session { number: u64, programs: Vec<String>, preset: String }
    static SESSIONS: Mutex<Vec<Session>> = Mutex::new(Vec::new());
    /// Process ids already looked up: (pid, is one of ours). Emptied whenever a session starts or ends.
    static KNOWN: Mutex<Vec<(u32, bool)>> = Mutex::new(Vec::new());
    static ANY: AtomicBool = AtomicBool::new(false);

    fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> { mutex.lock().unwrap_or_else(|error| error.into_inner()) }

    /// The one window the test below owns. Never its whole process: other tests have windows of their own in it.
    #[cfg(test)]
    pub(super) static TEST_WINDOW: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);

    /// Whether this window, of this process, is this file's: Core's fit and frame code then leaves it as it is.
    pub(crate) fn owns(hwnd: isize, pid: u32) -> bool {
        #[cfg(test)]
        if hwnd != 0 && TEST_WINDOW.load(Ordering::Acquire) == hwnd { return true; }
        let _ = hwnd;
        if !ANY.load(Ordering::Acquire) || pid == 0 { return false; }
        if let Some((_, ours)) = lock(&KNOWN).iter().find(|(known, _)| *known == pid) { return *ours; }
        let Some(program) = crate::launcher::exe_of(pid).and_then(|path| Path::new(&path).file_name().map(|name| name.to_string_lossy().to_lowercase()))
            else { return false };
        let ours = lock(&SESSIONS).iter().any(|session| session.programs.contains(&program));
        let mut known = lock(&KNOWN);
        if known.len() > 256 { known.clear(); }
        known.push((pid, ours));
        ours
    }

    fn pid_of(hwnd: HWND) -> u32 { let mut pid = 0u32; unsafe { GetWindowThreadProcessId(hwnd, &mut pid) }; pid }

    /// The visible top-level windows with a title of these processes, in z-order: (window, owned, title).
    pub(crate) fn windows_of(pids: &[u32]) -> Vec<(HWND, bool, String)> {
        unsafe extern "system" fn each(hwnd: HWND, data: LPARAM) -> i32 {
            let list = unsafe { &mut *(data as *mut Vec<HWND>) };
            list.push(hwnd);
            1
        }
        let mut all: Vec<HWND> = Vec::new();
        unsafe { EnumWindows(Some(each), &mut all as *mut _ as LPARAM) };
        all.into_iter().filter(|hwnd| unsafe { IsWindowVisible(*hwnd) } != 0 && pids.contains(&pid_of(*hwnd))).map(|hwnd| {
            let owned = unsafe { !GetWindow(hwnd, GW_OWNER).is_null() };
            let mut title = [0u16; 256];
            let len = unsafe { InternalGetWindowText(hwnd, title.as_mut_ptr(), title.len() as i32) }.max(0) as usize;
            (hwnd, owned, String::from_utf16_lossy(&title[..len]))
        }).filter(|(_, _, title)| !title.is_empty()).collect()
    }

    /// A window's shape now; None while it's gone, hidden or minimized.
    pub(super) fn shape(hwnd: HWND) -> Option<Shape> {
        unsafe {
            if IsWindow(hwnd) == 0 || IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 { return None; }
            let (mut window, mut client, mut origin) = (RECT::default(), RECT::default(), POINT::default());
            if GetWindowRect(hwnd, &mut window) == 0 || GetClientRect(hwnd, &mut client) == 0 || ClientToScreen(hwnd, &mut origin) == 0 { return None; }
            let style = GetWindowLongPtrW(hwnd, GWL_STYLE) as u32;
            Some(Shape {
                window: Area { left: window.left, top: window.top, right: window.right, bottom: window.bottom },
                client: Area { left: origin.x, top: origin.y, right: origin.x + client.right, bottom: origin.y + client.bottom },
                caption: style & WS_CAPTION == WS_CAPTION,
                menu: !GetMenu(hwnd).is_null(),
            })
        }
    }

    fn screen_of(hwnd: HWND) -> Option<Area> {
        let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        if unsafe { GetMonitorInfoW(MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST), &mut info) } == 0 { return None; }
        let m = info.rcMonitor;
        Some(Area { left: m.left, top: m.top, right: m.right, bottom: m.bottom })
    }

    /// Brings a window in front; whether it is.
    pub(crate) fn front(hwnd: HWND) -> bool {
        unsafe {
            if GetForegroundWindow() == hwnd { return true; }
            if IsIconic(hwnd) != 0 { ShowWindowAsync(hwnd, SW_RESTORE); }
            SetForegroundWindow(hwnd);
        }
        std::thread::sleep(Duration::from_millis(120));
        unsafe { GetForegroundWindow() == hwnd }
    }

    fn key(code: u16, up: bool) -> INPUT {
        let scan = unsafe { MapVirtualKeyW(u32::from(code), MAPVK_VK_TO_VSC) } as u16;
        INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: code, wScan: scan, dwFlags: if up { KEYEVENTF_KEYUP } else { 0 },
            time: 0, dwExtraInfo: crate::steam_keys::OURS } } }
    }

    /// Keys pressed together and held long enough for an emulator that looks at them once per picture.
    pub(crate) fn press_held(codes: &[u16]) {
        let down: Vec<INPUT> = codes.iter().map(|code| key(*code, false)).collect();
        let up: Vec<INPUT> = codes.iter().rev().map(|code| key(*code, true)).collect();
        let size = std::mem::size_of::<INPUT>() as i32;
        unsafe { SendInput(down.len() as u32, down.as_ptr(), size) };
        std::thread::sleep(HOLD);
        unsafe { SendInput(up.len() as u32, up.as_ptr(), size) };
    }

    /// The window inside this one that takes its keys: Cemu listens on the picture, the largest one inside.
    fn key_target(hwnd: HWND) -> HWND {
        unsafe extern "system" fn each(hwnd: HWND, data: LPARAM) -> i32 {
            let best = unsafe { &mut *(data as *mut (HWND, i64)) };
            let mut rect = RECT::default();
            if unsafe { IsWindowVisible(hwnd) != 0 && GetClientRect(hwnd, &mut rect) != 0 } {
                let area = i64::from(rect.right) * i64::from(rect.bottom);
                if area > 0 && area >= best.1 { *best = (hwnd, area); }
            }
            1
        }
        let mut best: (HWND, i64) = (hwnd, 0);
        unsafe { EnumChildWindows(hwnd, Some(each), &mut best as *mut _ as LPARAM) };
        best.0
    }

    /// The emulator's full-screen key for this one window. By its own messages where it reads them (the key can't land in the
    /// other window, and nothing has to be in front); by the keyboard otherwise, and only once the window is in front.
    fn press_for(hwnd: HWND, own: Own, attempt: usize) -> bool {
        let Some(toggle) = own.toggle else { return false };
        if own.posts && attempt % 2 == 1 {
            let target = key_target(hwnd);
            let scan = (unsafe { MapVirtualKeyW(u32::from(VK_F11), MAPVK_VK_TO_VSC) } as isize) << 16;
            if unsafe { PostMessageW(target, WM_KEYDOWN, VK_F11 as usize, 1 | scan) } == 0 { return false; }
            std::thread::sleep(HOLD);
            return unsafe { PostMessageW(target, WM_KEYUP, VK_F11 as usize, 1 | scan | 0xC000_0000_isize) } != 0;
        }
        for _ in 0..4 {
            if front(hwnd) {
                press_held(match toggle { Toggle::F11 => &[VK_F11], Toggle::AltEnter => &[VK_MENU, VK_RETURN] });
                return true;
            }
            std::thread::sleep(Duration::from_millis(200));
        }
        false
    }

    fn place(hwnd: HWND, area: &Area) {
        unsafe { SetWindowPos(hwnd, std::ptr::null_mut(), area.left, area.top, area.right - area.left, area.bottom - area.top,
            SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS) };
    }

    fn look_at(hwnd: HWND, area: &Area) -> Option<Look> { shape(hwnd).map(|shape| look(&shape, area)) }

    /// Puts a window on its screen and waits until it has stayed there: an emulator takes the screen its window was on a moment
    /// ago for its full screen. Whether it settled.
    fn settle(hwnd: HWND, area: &Area, stop: &dyn Fn() -> bool) -> bool {
        let started = Instant::now();
        let mut there: Option<Instant> = None;
        while started.elapsed() < Duration::from_secs(3) && !stop() {
            match look_at(hwnd, area) {
                None => return false,
                Some(Look::Elsewhere) => { there = None; place(hwnd, area); }
                Some(_) => if there.get_or_insert_with(Instant::now).elapsed() >= Duration::from_millis(400) { return true; },
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        false
    }

    fn wait_full(hwnd: HWND, area: &Area) -> Option<Look> {
        let started = Instant::now();
        loop {
            let now = look_at(hwnd, area);
            if matches!(now, None | Some(Look::Full)) || started.elapsed() > Duration::from_millis(1500) { return now; }
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    /// One window on its screen and full screen there, in at most three tries: placed, settled, its own key, then looked at.
    /// Answers how it ended up (None: it closed).
    pub(crate) fn seat(name: &str, hwnd: HWND, area: &Area, own: Own, stop: &dyn Fn() -> bool) -> Option<Look> {
        let mut now = look_at(hwnd, area)?;
        for attempt in 1..=3 {
            if now == Look::Full || stop() { break; }
            // Full screen on the wrong screen: out of it first, a move doesn't count while it's full screen.
            if now == Look::Elsewhere && shape(hwnd).is_some_and(|shape| !shape.caption) {
                press_for(hwnd, own, attempt);
                std::thread::sleep(Duration::from_millis(300));
            }
            if !settle(hwnd, area, stop) { crate::log::warn(&format!("[core:emuwindow] {name}: it doesn't stay on its screen (try {attempt})")); }
            let pressed = press_for(hwnd, own, attempt);
            now = wait_full(hwnd, area)?;
            crate::log::info(&format!("[core:emuwindow] {name}: full screen {} (try {attempt}): {}",
                if pressed { "asked" } else { "not asked, another window stayed in front" }, now.words()));
        }
        // Never left on the other screen, whatever it did.
        if now == Look::Elsewhere && !stop() { place(hwnd, area); std::thread::sleep(Duration::from_millis(300)); now = look_at(hwnd, area)?; }
        Some(now)
    }

    /// Two windows that one key turns together (melonDS): both placed and settled, then one press, again only while neither is
    /// full screen. Answers how each ended up.
    pub(crate) fn seat_all(name: &str, windows: &[(HWND, Area)], own: Own, stop: &dyn Fn() -> bool) -> Vec<Look> {
        let looks = || windows.iter().filter_map(|(hwnd, area)| look_at(*hwnd, area)).collect::<Vec<_>>();
        let mut now = looks();
        for attempt in 1..=3 {
            if !together(&now) || stop() { break; }
            for (hwnd, area) in windows { place(*hwnd, area); settle(*hwnd, area, stop); }
            let pressed = press_for(windows[0].0, own, attempt);
            for (hwnd, area) in windows { wait_full(*hwnd, area); }
            now = looks();
            crate::log::info(&format!("[core:emuwindow] {name}: full screen {} (try {attempt}): {}", if pressed { "asked for both windows" } else { "not asked, another window stayed in front" },
                now.iter().map(|look| look.words()).collect::<Vec<_>>().join("; ")));
        }
        now
    }

    pub(crate) struct Watched { pub hwnd: HWND, pub area: Area, pub name: &'static str }

    /// Looks at an emulator's windows for as long as its game runs.
    pub(crate) struct Keeper { name: String, own: Own, one_key: bool, grace: Duration, started: Instant, asks: HashMap<isize, (Asks, Option<Look>)> }

    impl Keeper {
        /// `one_key`: the emulator's key turns all its windows at once.
        pub(crate) fn new(name: &str, own: Own, one_key: bool, grace: Duration) -> Keeper {
            Keeper { name: name.to_owned(), own, one_key, grace, started: Instant::now(), asks: HashMap::new() }
        }

        /// One look at every window. `first` comes back in front when a key had to go to another one.
        pub(crate) fn look(&mut self, windows: &[Watched], first: HWND) {
            self.asks.retain(|hwnd, _| windows.iter().any(|window| window.hwnd as isize == *hwnd));
            let in_front = unsafe { GetForegroundWindow() };
            // A dialog or a menu of the emulator, Core's own panel, another app: nothing is pressed.
            let ready = !crate::guide::presented() && windows.iter().any(|window| window.hwnd == in_front);
            let now = self.started.elapsed();
            let looks: Vec<Look> = windows.iter().filter_map(|window| look_at(window.hwnd, &window.area)).collect();
            for window in windows {
                let Some(look) = look_at(window.hwnd, &window.area) else { continue };
                let (asks, said) = self.asks.entry(window.hwnd as isize).or_default();
                let step = asks.step(now, look, ready, self.grace);
                // Every change is in the log once: what was found, in words.
                if *said != Some(look) && (look == Look::Full || step != Step::Nothing) {
                    crate::log::info(&format!("[core:emuwindow] {}, {}: {}", self.name, window.name, look.words()));
                    *said = Some(look);
                }
                match step {
                    Step::Nothing => {}
                    Step::GiveUp if self.own.toggle.is_none() => {}
                    Step::GiveUp => crate::log::warn(&format!("[core:emuwindow] {}, {}: {} after every ask; Core stops asking", self.name, window.name, look.words())),
                    Step::Ask(_) if self.own.toggle.is_none() => {} // only looked at: it has no key to press here
                    Step::Ask(number) if self.one_key => {
                        if !together(&looks) { continue; }
                        let pressed = press_for(first, self.own, number);
                        crate::log::info(&format!("[core:emuwindow] {}: full screen asked again for every window ({number}, pressed={pressed})", self.name));
                        return;
                    }
                    Step::Ask(number) => {
                        if look == Look::Elsewhere {
                            seat(&format!("{}, {}", self.name, window.name), window.hwnd, &window.area, self.own, &|| false);
                        } else {
                            let pressed = press_for(window.hwnd, self.own, number);
                            crate::log::info(&format!("[core:emuwindow] {}, {}: full screen asked again ({number}, pressed={pressed})", self.name, window.name));
                        }
                        if window.hwnd != first { front(first); }
                        return; // one thing at a time: the next look sees what it did
                    }
                }
            }
        }

        pub(crate) fn placed(&mut self, hwnd: HWND, full: bool) { self.asks.entry(hwnd as isize).or_default().0.placed(full); }
    }

    /// The window that stands for the game: one in full screen, else the largest. Never a dialog, a tool or a splash.
    fn game_window(pids: &[u32]) -> Option<(HWND, Area)> {
        let mut best: Option<(HWND, Area, i64)> = None;
        for (hwnd, owned, _) in windows_of(pids) {
            if owned { continue; }
            let (Some(shape), Some(screen)) = (shape(hwnd), screen_of(hwnd)) else { continue };
            let style = unsafe { GetWindowLongPtrW(hwnd, GWL_STYLE) } as u32;
            let ex = unsafe { GetWindowLongPtrW(hwnd, GWL_EXSTYLE) } as u32;
            if style & WS_DISABLED != 0 || ex & (WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_DLGMODALFRAME) != 0 || crate::in_game::kept_window(hwnd) { continue; }
            let (width, height) = (shape.window.right - shape.window.left, shape.window.bottom - shape.window.top);
            if width < 320 || height < 180 { continue; }
            if look(&shape, &screen) == Look::Full { return Some((hwnd, screen)); }
            let size = i64::from(width) * i64::from(height);
            if best.as_ref().is_none_or(|(_, _, largest)| size > *largest) { best = Some((hwnd, screen, size)); }
        }
        best.map(|(hwnd, screen, _)| (hwnd, screen))
    }

    fn finish(number: u64) {
        let mut sessions = lock(&SESSIONS);
        sessions.retain(|session| session.number != number);
        ANY.store(!sessions.is_empty(), Ordering::Release);
        drop(sessions);
        lock(&KNOWN).clear();
    }

    fn register(preset: &str, programs: Vec<String>) -> u64 {
        static NUMBER: AtomicU64 = AtomicU64::new(1);
        let number = NUMBER.fetch_add(1, Ordering::Relaxed);
        let mut sessions = lock(&SESSIONS);
        sessions.retain(|session| session.preset != preset); // one watch for each emulator: the newest launch's
        sessions.push(Session { number, programs, preset: preset.to_owned() });
        ANY.store(true, Ordering::Release);
        drop(sessions);
        lock(&KNOWN).clear();
        number
    }

    pub(super) fn begin(game: &str, preset: &str, binary: &Path, args: &[String]) {
        let program = binary.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
        // The others keep Core's own fit, and are only looked at: a bar that shows is in the log, with its emulator's name.
        let (own, programs) = match own(preset, &program) { Some(own) => (own, super::programs(preset, binary)), None => (Own { toggle: None, posts: false }, Vec::new()) };
        let looked_at = super::programs(preset, binary);
        if windowed(args) {
            crate::log::info(&format!("[core:emuwindow] {preset}: started in a window by its own options; left as it is"));
            return;
        }
        let number = register(preset, programs);
        let (game, preset) = (game.to_owned(), preset.to_owned());
        let spawned = std::thread::Builder::new().name("Core emulator window".into()).spawn(move || {
            let started = Instant::now();
            let mut keeper = Keeper::new(&preset, own, false, Duration::from_secs(5));
            let (mut pids, mut read, mut seen, mut gone): (Vec<u32>, Option<Instant>, bool, Option<Instant>) = (Vec::new(), None, false, None);
            loop {
                std::thread::sleep(Duration::from_millis(500));
                if !lock(&SESSIONS).iter().any(|session| session.number == number) { return; } // a newer launch has the watch
                if read.is_none_or(|read| read.elapsed() >= Duration::from_secs(2)) {
                    pids = looked_at.iter().flat_map(|program| crate::eternal::procs::pids_named(program)).collect();
                    read = Some(Instant::now());
                    if pids.is_empty() {
                        if if seen { gone.get_or_insert_with(Instant::now).elapsed() > Duration::from_secs(8) } else { started.elapsed() > Duration::from_secs(180) } { break; }
                    } else { seen = true; gone = None; }
                }
                // Both windows of a two-screen game are looked at by that game's own watch (two_screen_games.rs).
                if crate::eternal::two_screen_games::watches(&game) { continue; }
                // A suspended game keeps its windows; asking them anything would hang.
                let awake: Vec<u32> = pids.iter().copied().filter(|pid| !crate::eternal::resume::parked_pid(*pid)).collect();
                if awake.is_empty() { continue; }
                let Some((hwnd, area)) = game_window(&awake) else { continue };
                keeper.look(&[Watched { hwnd, area, name: "the game's window" }], hwnd);
            }
            finish(number);
        });
        if spawned.is_err() { finish(number); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn xenias_double_click_option_goes_in_only_where_the_program_has_it() {
        let dir = std::env::temp_dir().join(format!("core-xenia-option-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (new, old) = (dir.join("xenia_canary.exe"), dir.join("xenia.exe"));
        std::fs::write(&new, b"MZ..ddisable_doubleclick_fullscreen\0..").unwrap();
        std::fs::write(&old, b"MZ..disable_double..").unwrap();
        let mut args = vec!["game.iso".to_owned()];
        xenia_stays_full(&old, &mut args);
        assert_eq!(args, ["game.iso"]);
        xenia_stays_full(&new, &mut args);
        xenia_stays_full(&new, &mut args);
        assert_eq!(args, ["--disable_doubleclick_fullscreen=true", "game.iso"]);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn cemus_frame_ready_copy_is_the_same_emulator() {
        assert_eq!(programs("cemu", Path::new("Cemu.exe")), ["cemu.exe", "cemu-aster-frameready-2.6.exe"]);
        assert_eq!(programs("xenia", Path::new("xenia_canary.exe")), ["xenia_canary.exe"]);
    }

    /// Items 5 and 43 on a real window: a title bar, a menu, opened on one "screen" (the left half of this one), for the
    /// other. It fills the half its middle is on when its F11 comes up, as Cemu does, while Core's fit code works beside it.
    #[cfg(windows)]
    #[test]
    fn a_real_window_with_a_bar_goes_full_screen_on_its_own_screen_and_core_leaves_its_frame() {
        use super::super::emu_window_rules::{look, Area, Look, Own, Toggle};
        use std::sync::atomic::{AtomicBool, Ordering};
        use std::sync::{mpsc, Arc};
        use std::time::{Duration, Instant};
        use windows_sys::Win32::Foundation::HWND;
        use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
        use windows_sys::Win32::UI::WindowsAndMessaging::*;

        const LEFT: Area = Area { left: 0, top: 0, right: 500, bottom: 560 };
        const RIGHT: Area = Area { left: 500, top: 0, right: 1000, bottom: 560 };
        unsafe extern "system" fn procedure(hwnd: HWND, message: u32, w: usize, l: isize) -> isize {
            unsafe {
                if message == WM_KEYUP && w == 0x7A {
                    let framed = GetWindowLongPtrW(hwnd, GWL_STYLE) as u32 & WS_CAPTION == WS_CAPTION;
                    let mut rect = Default::default();
                    GetWindowRect(hwnd, &mut rect);
                    let half = if (rect.left + rect.right) / 2 < 500 { LEFT } else { RIGHT };
                    if framed {
                        SetMenu(hwnd, std::ptr::null_mut());
                        SetWindowLongPtrW(hwnd, GWL_STYLE, (WS_POPUP | WS_VISIBLE) as isize);
                        SetWindowPos(hwnd, std::ptr::null_mut(), half.left, half.top, half.right - half.left, half.bottom - half.top, SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
                    } else {
                        SetWindowLongPtrW(hwnd, GWL_STYLE, (WS_OVERLAPPEDWINDOW | WS_VISIBLE) as isize);
                        SetMenu(hwnd, menu());
                        SetWindowPos(hwnd, std::ptr::null_mut(), half.left + 20, half.top + 20, 420, 380, SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
                    }
                    return 0;
                }
                DefWindowProcW(hwnd, message, w, l)
            }
        }
        unsafe fn menu() -> HMENU {
            unsafe {
                let menu = CreateMenu();
                AppendMenuW(menu, MF_STRING, 1, windows_sys::core::w!("File"));
                menu
            }
        }
        let (tx, rx) = mpsc::channel::<isize>();
        let done = Arc::new(AtomicBool::new(false));
        let pump_done = done.clone();
        let pump = std::thread::spawn(move || unsafe {
            let class = WNDCLASSW { lpfnWndProc: Some(procedure), hInstance: GetModuleHandleW(std::ptr::null()),
                lpszClassName: windows_sys::core::w!("CoreEmuWindowTest"), ..std::mem::zeroed() };
            RegisterClassW(&class);
            let hwnd = CreateWindowExW(WS_EX_NOACTIVATE, windows_sys::core::w!("CoreEmuWindowTest"), windows_sys::core::w!("GamePad View"),
                WS_OVERLAPPEDWINDOW | WS_VISIBLE, 20, 20, 420, 380, std::ptr::null_mut(), menu(), GetModuleHandleW(std::ptr::null()), std::ptr::null());
            tx.send(hwnd as isize).unwrap();
            let mut message: MSG = std::mem::zeroed();
            while !pump_done.load(Ordering::Relaxed) {
                while PeekMessageW(&mut message, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 { TranslateMessage(&message); DispatchMessageW(&message); }
                std::thread::sleep(Duration::from_millis(5));
            }
            DestroyWindow(hwnd);
        });
        let handle = rx.recv_timeout(Duration::from_secs(5)).expect("the test window opens");
        let now = |area: &Area| native::shape(handle as HWND).map(|shape| look(&shape, area));
        let framed = native::shape(handle as HWND).expect("a shape");
        assert!(framed.caption && framed.menu, "{framed:?}");
        assert_eq!(now(&RIGHT), Some(Look::Elsewhere), "it opened on the other screen");

        let me = std::process::id();
        assert!(!owns(handle, me));
        native::TEST_WINDOW.store(handle, Ordering::Release);
        assert!(owns(handle, me) && !owns(0, me));
        // The screen-filling code runs beside it all along, and never touches it.
        let filler_done = done.clone();
        let filler = std::thread::spawn(move || {
            let mut touched = false;
            while !filler_done.load(Ordering::Relaxed) { touched |= crate::gaming_mode::fit_now(handle, me, true); std::thread::sleep(Duration::from_millis(20)); }
            touched
        });
        let own = Own { toggle: Some(Toggle::F11), posts: true };
        let started = Instant::now();
        let ended = seat("test", handle as HWND, &RIGHT, own, &|| false);
        let stays = (0..6).all(|_| { std::thread::sleep(Duration::from_millis(50)); now(&RIGHT) == Some(Look::Full) });
        done.store(true, Ordering::Relaxed);
        let touched = filler.join().unwrap();
        pump.join().unwrap();
        native::TEST_WINDOW.store(0, Ordering::Release);
        assert_eq!(ended, Some(Look::Full));
        assert!(stays, "it stays full screen on its own screen");
        assert!(!touched, "Core's fit code touched a window that isn't its own");
        assert!(started.elapsed() < Duration::from_secs(5));
    }
}
