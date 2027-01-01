// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! Read the Steam Controller's vendor collection into Aster's SDL instance.
//! No changes to the user's Steam Input profile. A receiver may expose
//! several empty slots, so attach a pad only on its first live report.
use std::collections::HashMap;
use std::ffi::{c_char, c_int, c_void, CStr, CString};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use windows_sys::Win32::Foundation::HMODULE;
use windows_sys::Win32::System::LibraryLoader::GetProcAddress;

const VALVE: u16 = 0x28de;
/// SDL_GAMEPAD_BUTTON_GUIDE.
const GUIDE: u32 = 1 << 5;
/// Sticks centred and triggers released: SDL's virtual joystick rests a trigger at the bottom of its range,
/// so a 0 there is a trigger pressed halfway.
const REST: [i16; 6] = [0, 0, 0, 0, i16::MIN, i16::MIN];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Report {
    buttons: u32,
    axes: [i16; 6],
}

/// How much of the pad Aster takes. While the pad is Steam's (pad_elsewhere), Aster watches only the Guide button,
/// what is pressed together with it, and the buttons Aster is waiting for over that program (`kept`).
#[derive(Default)]
struct Share {
    held_back: u32,
}

impl Share {
    fn take(&mut self, report: &Report, leave_to_steam: bool, kept: u32) -> Report {
        let guide = report.buttons & GUIDE != 0;
        let open = if !leave_to_steam || guide { u32::MAX } else { GUIDE | kept };
        // A button already down when its turn comes was meant for the program that was there: the A that closed
        // a game must not start it again, and what was held before the Guide button is no combination.
        self.held_back = report.buttons & (self.held_back | !open);
        let axes = match (leave_to_steam, guide) {
            (false, _) => report.axes,
            // The triggers are the volume. The sticks stay with the game.
            (true, true) => [0, 0, 0, 0, report.axes[4], report.axes[5]],
            (true, false) => REST,
        };
        Report { buttons: report.buttons & !self.held_back, axes }
    }
}

impl Report {
    /// Somebody is using it: a button, or a stick or trigger well off its rest.
    fn used(&self) -> bool {
        self.buttons != 0 || self.axes[..4].iter().any(|axis| axis.unsigned_abs() >= 8000)
            || self.axes[4..].iter().any(|axis| i32::from(*axis) - i32::from(i16::MIN) >= 16_000)
    }
}

#[test]
fn a_pad_left_on_the_table_is_not_in_use() {
    let report = |buttons, axes| Report { buttons, axes };
    assert!(!report(0, REST).used());
    assert!(!report(0, [900, -1200, 0, 0, i16::MIN + 400, i16::MIN]).used());
    assert!(report(1, REST).used());
    assert!(report(0, [0, i16::MIN, 0, 0, i16::MIN, i16::MIN]).used());
    assert!(report(0, [0, 0, 0, 0, i16::MIN, 0]).used());
}

fn parse(data: &[u8]) -> Option<Report> {
    // 0x47 has the same buttons, sticks and triggers in the same places.
    if data.len() < 18 || !matches!(data[0], 0x42 | 0x45 | 0x47) {
        return None;
    }
    // Wire bit for each SDL button through left paddle 2, in SDL order.
    let bits = u32::from_le_bytes([data[2], data[3], data[4], 0]);
    let map = [
        0, 1, 2, 3, 14, 16, 6, 15, 5, 19, 9, 13, 10, 12, 11, 4, 7, 17, 8, 18,
    ];
    let mut buttons = 0;
    for (index, bit) in map.into_iter().enumerate() {
        if bits & (1u32 << bit) != 0 {
            buttons |= 1 << index;
        }
    }
    let raw = |offset: usize| i16::from_le_bytes([data[offset], data[offset + 1]]);
    // SDL virtual joysticks expect the full signed range even for triggers.
    let trigger = |offset| (i32::from(raw(offset).max(0)) * 65535 / 32767 - 32768) as i16;
    Some(Report {
        buttons,
        axes: [
            raw(10),
            raw(12).saturating_neg(),
            raw(14),
            raw(16).saturating_neg(),
            trigger(6),
            trigger(8),
        ],
    })
}

// SDL 3.2 SDL_hid_device_info and SDL_VirtualJoystickDesc.
#[repr(C)]
struct DeviceInfo {
    path: *const c_char,
    vendor: u16,
    product: u16,
    serial: *const u16,
    release: u16,
    manufacturer: *const u16,
    label: *const u16,
    page: u16,
    usage: u16,
    interface: [c_int; 4],
    bus: c_int,
    next: *const DeviceInfo,
}

#[repr(C)]
struct Description {
    version: u32,
    kind: u16,
    padding: u16,
    vendor: u16,
    product: u16,
    axes: u16,
    buttons: u16,
    reserved: [u16; 6],
    button_mask: u32,
    axis_mask: u32,
    name: *const c_char,
    touchpads: *const c_void,
    sensors: *const c_void,
    userdata: *mut c_void,
    callbacks: [*const c_void; 8],
}

type Handle = *mut c_void;
// Triton's setting 9 temporarily disables the firmware's desktop mappings.
// The hardware watchdog restores them when renewals stop. Never clear the
// user's mapping table, set trackpad modes, or restore factory defaults.
// Andrea, 21 Dec (point 280): always while Aster runs, on the desktop too, not only with Aster in
// front. Never while SteamlessController runs, nor in a game of Steam's: there the pad and its settings are theirs.
// 30 Dec: with Steam open too. It keeps them off the same way, and lets them go when it closes.
/// Andrea, 30 Dec: «non puoi continuare a spegnerlo ogni secondo invece di ogni 2 secondi?». SDL writes every three.
const QUIET: Duration = Duration::from_secs(1);
/// While a wave plays the pad may not take the setting: it is put off until this long after the last one.
const LATEST: Duration = Duration::from_secs(2);
/// After a refusal. It was 30 seconds at the first one, and the pad was a keyboard for all of them.
const AGAIN: Duration = Duration::from_millis(100);
/// After this many in a row, no more often than when it goes well. It never stops asking.
const REFUSALS: u32 = 20;
const LATER: Duration = QUIET;
/// No report for this long: the pad slept, or left and came back, and may have its keyboard again.
const PAUSE: Duration = Duration::from_millis(500);
/// After the last touch: a trackpad's pointer goes on by itself for a while.
const AFTER_USE: Duration = Duration::from_secs(3);
/// How often the programs are looked through for Steam: that costs far more than the setting.
const LOOK: Duration = Duration::from_secs(2);

/// Who manages the pad beside Aster. SteamlessController makes an Xbox pad of its own from it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
enum Owner {
    #[default]
    Nobody,
    Steam,
    Steamless,
}

/// The owner, looked up at most every two seconds and only with a pad there.
#[derive(Default)]
struct Manager {
    owner: Owner,
    check_after: Option<Instant>,
}

impl Manager {
    fn owner(&mut self, now: Instant, look: impl FnOnce() -> Owner) -> Owner {
        if self.check_after.is_none_or(|at| now >= at) {
            self.check_after = Some(now + LOOK);
            self.owner = look();
        }
        self.owner
    }
}

#[derive(Default)]
struct DesktopMapping {
    next: Option<Instant>,
    /// When the pad last took it.
    quiet: Option<Instant>,
    tried: Option<Instant>,
    /// The pad was a keyboard again: not even a wave is waited for.
    urgent: bool,
    /// A wave had the pad at the last look.
    wave: bool,
    refusals: u32,
    /// When the log last told of a refusal, and whether it still has to tell that it is over.
    told: Option<Instant>,
    owes: bool,
    told_heard: Option<Instant>,
}

impl DesktopMapping {
    /// The pad slept, or left and came back.
    fn again(&mut self) { self.next = None; }

    /// Its own keyboard or mouse was heard: at once, but not once for each of its words. For the log, now and then: how
    /// long after the last time the pad took the setting, in milliseconds.
    fn heard(&mut self, now: Instant) -> Option<u128> {
        if self.tried.is_none_or(|at| now.saturating_duration_since(at) >= AGAIN) { (self.next, self.urgent) = (None, true); }
        if self.told_heard.is_some_and(|at| now.saturating_duration_since(at) < Duration::from_secs(60)) { return None; }
        self.told_heard = Some(now);
        Some(self.quiet.map_or(0, |at| now.saturating_duration_since(at).as_millis()))
    }

    /// `ours`: the pad is Aster's now; the first look at one that is writes at once.
    /// `playing`: a wave has the pad. What the log has to say, if anything: refused, or taken again.
    fn refresh(&mut self, now: Instant, ours: bool, playing: bool, send: impl FnOnce(&[u8; 64]) -> c_int) -> Option<bool> {
        if !ours { (self.next, self.quiet, self.urgent) = (None, None, false); }
        // The answer to a write is not proof that the pad did it: after a wave the setting always goes again.
        if std::mem::replace(&mut self.wave, playing) && !playing { self.next = None; }
        if !ours || self.next.is_some_and(|at| now < at)
            || playing && !self.urgent && self.quiet.is_some_and(|at| now.saturating_duration_since(at) < LATEST) {
            return None;
        }
        let mut feature = [0; 64];
        // Report ID, set settings, payload size, setting number, little-endian OFF.
        feature[..6].copy_from_slice(&[1, 0x87, 3, 9, 0, 0]);
        let began = Instant::now();
        let taken = send(&feature) == feature.len() as c_int;
        (self.tried, self.urgent) = (Some(now), false);
        if taken {
            (self.next, self.quiet, self.refusals) = (Some(now + QUIET), Some(now), 0);
            return std::mem::take(&mut self.owes).then_some(true);
        }
        self.refusals += 1;
        self.next = Some(now + if self.refusals < REFUSALS { AGAIN.max(began.elapsed() * 4) } else { LATER });
        if self.refusals != 1 || self.told.is_some_and(|at| now.saturating_duration_since(at) < Duration::from_secs(60)) { return None; }
        (self.told, self.owes) = (Some(now), true);
        Some(false)
    }
}

#[derive(Default)]
struct Kept {
    ours: AtomicBool,
    /// The last report, in uptime milliseconds.
    live: AtomicU64,
    again: AtomicBool,
    gone: AtomicBool,
}

type Open = unsafe extern "C" fn(*const c_char) -> Handle;
type SendFeature = unsafe extern "C" fn(Handle, *const u8, usize) -> c_int;
type Close = unsafe extern "C" fn(Handle);

/// Keeps the pad's own keyboard and mouse off, from its first report to its last. On a thread, a clock and a handle of its
/// own: a receiver slow to answer never holds back the reading of the buttons, and nothing else in Aster holds it back.
struct Keeper { kept: Arc<Kept>, thread: std::thread::Thread }

impl Keeper {
    fn start(open: Open, send: SendFeature, close: Close, path: &[u8], product: u16) -> Option<Self> {
        let path = CString::new(path).ok()?;
        let kept = Arc::new(Kept::default());
        let told = kept.clone();
        let made = std::thread::Builder::new().name("steam-controller-quiet".into())
            .spawn(move || unsafe { keep_quiet(open, send, close, &path, product, &told) }).ok()?;
        Some(Self { kept, thread: made.thread().clone() })
    }

    /// With every report.
    fn look(&self, ours: bool) {
        let now = super::uptime_ms();
        let paused = now.saturating_sub(self.kept.live.swap(now, Ordering::AcqRel)) > PAUSE.as_millis() as u64;
        if paused { self.kept.again.store(true, Ordering::Release); }
        if self.kept.ours.swap(ours, Ordering::AcqRel) != ours || paused { self.thread.unpark(); }
    }
}

impl Drop for Keeper {
    fn drop(&mut self) {
        self.kept.gone.store(true, Ordering::Release);
        self.thread.unpark();
    }
}

unsafe fn keep_quiet(open: Open, send: SendFeature, close: Close, path: &CStr, product: u16, kept: &Kept) {
    let mut mapping = DesktopMapping::default();
    let mut handle: Handle = std::ptr::null_mut();
    let mut heard = crate::steam_haptics::own_keys();
    while !kept.gone.load(Ordering::Acquire) {
        let (now, ours) = (Instant::now(), kept.ours.load(Ordering::Acquire));
        if kept.again.swap(false, Ordering::AcqRel) { mapping.again(); }
        if std::mem::replace(&mut heard, crate::steam_haptics::own_keys()) != heard && ours {
            crate::steam_haptics::make_room();
            if let Some(ms) = mapping.heard(now) {
                crate::log::warn(&format!("Steam Controller {product:04x}: its own keyboard or mouse was on again, {ms} ms after it was last kept off"));
            }
        }
        let mut error = std::io::Error::from_raw_os_error(0);
        let said = mapping.refresh(now, ours, crate::steam_haptics::playing(), |report| {
            if handle.is_null() { handle = open(path.as_ptr()); }
            if handle.is_null() {
                error = std::io::Error::last_os_error();
                return -1;
            }
            let _wire = crate::steam_haptics::wire();
            let sent = send(handle, report.as_ptr(), report.len());
            error = std::io::Error::last_os_error();
            sent
        });
        if mapping.refusals != 0 && !handle.is_null() {
            // The next try has a fresh one.
            close(handle);
            handle = std::ptr::null_mut();
        }
        match said {
            Some(false) => crate::log::warn(&format!("Steam Controller {product:04x}: its own keyboard and mouse could not be kept off, trying again: {error}")),
            Some(true) => crate::log::info(&format!("Steam Controller {product:04x}: its own keyboard and mouse are off again")),
            None => {}
        }
        crate::steam_haptics::quieted(mapping.quiet);
        std::thread::park_timeout(Duration::from_millis(10));
    }
    if !handle.is_null() { close(handle); }
}

/// Somebody has this pad in hand: any button, the touch of a grip, a stick or a trackpad, a stick or a trigger moved.
/// The touch comes before the press.
fn in_hand(report: &[u8]) -> bool {
    if report.len() < 18 || !matches!(report[0], 0x42 | 0x45 | 0x47) { return false; }
    let axis = |at: usize| i16::from_le_bytes([report[at], report[at + 1]]);
    report[2..6].iter().any(|bits| *bits != 0) || [6, 8].into_iter().any(|at| axis(at) >= 1500)
        || [10, 12, 14, 16].into_iter().any(|at| axis(at).unsigned_abs() >= 5000)
}

/// When a pad was last in somebody's hands.
#[derive(Default)]
struct Use { last: Option<Instant> }

impl Use {
    fn note(&mut self, now: Instant) { self.last = Some(now); }
    fn recent(&self, now: Instant) -> bool { self.last.is_some_and(|at| now.saturating_duration_since(at) < AFTER_USE) }
}

#[test]
fn a_hand_on_the_pad_counts_before_any_press() {
    let mut report = [0u8; 54];
    report[0] = 0x42;
    assert!(!in_hand(&report));
    report[1] = 0x7f;
    report[10..12].copy_from_slice(&900i16.to_le_bytes());
    report[12..14].copy_from_slice(&(-1200i16).to_le_bytes());
    assert!(!in_hand(&report), "a counter and a worn stick are no hand");
    report[5] = 0x10;
    assert!(in_hand(&report), "the right grip");
    report[5] = 0;
    report[16..18].copy_from_slice(&i16::MIN.to_le_bytes());
    assert!(in_hand(&report));
    assert!(!in_hand(&report[..17]) && !in_hand(&[0x43; 54]));
    let (mut used, now) = (Use::default(), Instant::now());
    assert!(!used.recent(now));
    used.note(now);
    assert!(used.recent(now + Duration::from_millis(2900)) && !used.recent(now + AFTER_USE));
}

// Allow another controller manager to own the device. An incomplete process
// snapshot is not evidence that Steam is absent.
fn controller_manager() -> Owner {
    use windows_sys::Win32::{
        Foundation::{CloseHandle, GetLastError, ERROR_NO_MORE_FILES, INVALID_HANDLE_VALUE},
        System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS},
    };
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot.is_null() || snapshot == INVALID_HANDLE_VALUE {
            return Owner::Steam;
        }
        let mut entry = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut owner = Owner::Steam;
        let mut steam = false;
        if Process32FirstW(snapshot, &mut entry) != 0 {
            loop {
                let name = &entry.szExeFile[..entry.szExeFile.iter().position(|&n| n == 0).unwrap_or(entry.szExeFile.len())];
                let is = |exe: &str| name.len() == exe.len() && name.iter().zip(exe.bytes())
                    .all(|(&wide, byte)| wide <= 127 && (wide as u8).eq_ignore_ascii_case(&byte));
                if is("SteamlessController.exe") {
                    owner = Owner::Steamless;
                    break;
                }
                steam |= is("steam.exe");
                if Process32NextW(snapshot, &mut entry) == 0 {
                    if !steam && GetLastError() == ERROR_NO_MORE_FILES { owner = Owner::Nobody; }
                    break;
                }
            }
        }
        CloseHandle(snapshot);
        owner
    }
}

struct Slot {
    keeper: Option<Keeper>,
    motion: crate::steam_motion::Sensors,
    share: Share,
    hid: Handle,
    product: u16,
    active: Option<(u32, Handle, Report, Instant)>,
}

pub(super) fn start(module: HMODULE) {
    if !crate::eternal::aster_guards::ASTER_STEAM_PAD_READER { return; } // Core 4.1.0
    // The input loop keeps SDL loaded for the life of Aster. Keep HID path
    // enumeration, slow receiver opens and Bluetooth reads off that loop.
    let address = module as usize;
    let _ = std::thread::Builder::new()
        .name("steam-controller".into())
        .spawn(move || unsafe {
            run(address as HMODULE);
        });
}

unsafe fn run(module: HMODULE) -> Option<()> {
    macro_rules! sdl {
        ($name:literal, $ty:ty) => {
            std::mem::transmute::<unsafe extern "system" fn() -> isize, $ty>(GetProcAddress(
                module,
                concat!($name, "\0").as_ptr(),
            )?)
        };
    }
    let init = sdl!("SDL_hid_init", unsafe extern "C" fn() -> c_int);
    let change = sdl!("SDL_hid_device_change_count", unsafe extern "C" fn() -> u32);
    let enumerate = sdl!(
        "SDL_hid_enumerate",
        unsafe extern "C" fn(u16, u16) -> *const DeviceInfo
    );
    let free = sdl!(
        "SDL_hid_free_enumeration",
        unsafe extern "C" fn(*const DeviceInfo)
    );
    let open = sdl!(
        "SDL_hid_open_path",
        unsafe extern "C" fn(*const c_char) -> Handle
    );
    let read = sdl!(
        "SDL_hid_read_timeout",
        unsafe extern "C" fn(Handle, *mut u8, usize, c_int) -> c_int
    );
    let send = GetProcAddress(module, c"SDL_hid_send_feature_report".as_ptr().cast())
        .map(|symbol| std::mem::transmute::<unsafe extern "system" fn() -> isize, SendFeature>(symbol));
    let close = sdl!("SDL_hid_close", unsafe extern "C" fn(Handle));
    if let Some(write) = GetProcAddress(module, c"SDL_hid_write".as_ptr().cast()) {
        crate::steam_haptics::start(open, std::mem::transmute::<unsafe extern "system" fn() -> isize, unsafe extern "C" fn(Handle, *const u8, usize) -> c_int>(write), close);
    }
    let attach = sdl!(
        "SDL_AttachVirtualJoystick",
        unsafe extern "C" fn(*const Description) -> u32
    );
    let detach = sdl!(
        "SDL_DetachVirtualJoystick",
        unsafe extern "C" fn(u32) -> bool
    );
    let joystick = sdl!("SDL_OpenJoystick", unsafe extern "C" fn(u32) -> Handle);
    let release = sdl!("SDL_CloseJoystick", unsafe extern "C" fn(Handle));
    let button = sdl!(
        "SDL_SetJoystickVirtualButton",
        unsafe extern "C" fn(Handle, c_int, bool) -> bool
    );
    let axis = sdl!(
        "SDL_SetJoystickVirtualAxis",
        unsafe extern "C" fn(Handle, c_int, i16) -> bool
    );
    let lock = sdl!("SDL_LockJoysticks", unsafe extern "C" fn());
    let unlock = sdl!("SDL_UnlockJoysticks", unsafe extern "C" fn());
    if init() != 0 {
        return None;
    }
    let mut slots = HashMap::<Vec<u8>, Slot>::new();
    let mut generation = None;
    let mut scan = Instant::now();
    let mut retry = false;
    let mut manager = Manager::default();
    let mut hands = Use::default();
    loop {
        if Instant::now() >= scan {
            scan = Instant::now() + Duration::from_secs(1);
            let current = change();
            if generation != Some(current) || retry || current == 0 {
                retry = false;
                generation = Some(current);
                let first = enumerate(VALVE, 0);
                let mut ptr = first;
                while let Some(info) = ptr.as_ref() {
                    ptr = info.next;
                    if info.vendor != VALVE
                        || !(0x1302..=0x1305).contains(&info.product)
                        || (info.page, info.usage) != (0xff00, 1)
                        || info.path.is_null()
                    {
                        continue;
                    }
                    let path = CStr::from_ptr(info.path).to_bytes();
                    if slots.contains_key(path) {
                        continue;
                    }
                    super::note_native_pad(info.product, info.release, info.bus);
                    let hid = open(info.path);
                    if hid.is_null() {
                        retry = true;
                        continue;
                    }
                    slots.insert(
                        path.to_vec(),
                        Slot {
                            keeper: None,
                            motion: Default::default(),
                            share: Share::default(),
                            hid,
                            product: info.product,
                            active: None,
                        },
                    );
                }
                if !first.is_null() {
                    free(first);
                }
            }
        }
        let owner = if slots.is_empty() { Owner::Nobody } else { manager.owner(Instant::now(), controller_manager) };
        let steam = owner != Owner::Nobody;
        super::STEAMLESS_MANAGES_PAD.store(owner == Owner::Steamless, std::sync::atomic::Ordering::Release);
        super::STEAM_MANAGES_PAD.store(steam, std::sync::atomic::Ordering::Release);
        let leave_to_steam = steam && super::pad_elsewhere();
        let kept = super::PAD_KEPT.load(std::sync::atomic::Ordering::Acquire);
        // Only in an emulated game that Aster gave this pad's Xbox stand-in to.
        let motion = crate::steam_motion::active();
        slots.retain(|path, slot| {
            let mut raw = [0; 128];
            let mut state = None;
            let mut connected = true;
            for _ in 0..32 {
                let count = read(slot.hid, raw.as_mut_ptr(), raw.len(), 0);
                if count <= 0 {
                    connected = count == 0;
                    break;
                }
                if let Some(sample) = motion.then(|| slot.motion.take(&raw[..count as usize], Instant::now())).flatten() {
                    crate::steam_motion::publish(&sample);
                }
                if in_hand(&raw[..count as usize]) { hands.note(Instant::now()); }
                crate::steam_haptics::heard(path, &raw[..count as usize]);
                if let Some(report) = parse(&raw[..count as usize]) {
                    state = Some(report);
                }
            }
            if !connected
                || state.is_none()
                    && slot
                        .active
                        .as_ref()
                        .is_some_and(|entry| entry.3.elapsed() > Duration::from_secs(1))
            {
                slot.keeper = None;
                slot.share = Share::default();
                if let Some((id, pad, _, _)) = slot.active.take() {
                    crate::steam_haptics::gone(id);
                    release(pad);
                    detach(id);
                }
                if !connected {
                    close(slot.hid);
                    retry = true;
                    return false;
                }
            }
            let Some(state) = state else {
                return true;
            };
            // Steam open or not: the sensors are no part of its layouts, and one that uses them has them on already. Nothing
            // is written while the pad is Steam's, in a game of its own.
            let ours = owner != Owner::Steamless && !leave_to_steam;
            if let Some(send) = send {
                // From the first live report, before anything reads this pad.
                if slot.keeper.is_none() { slot.keeper = Keeper::start(open, send, close, path, slot.product); }
                if let Some(keeper) = &slot.keeper { keeper.look(ours); }
                // Not in the middle of another write: the next look comes in a moment.
                if let Some(_wire) = crate::steam_haptics::free_wire().filter(|_| ours) {
                    slot.motion.switch(Instant::now(), motion, |report| send(slot.hid, report.as_ptr(), report.len()));
                }
            }
            if leave_to_steam && state.used() { super::STEAM_CONTROLLER_PRESSED.store(true, std::sync::atomic::Ordering::Release); }
            let state = slot.share.take(&state, leave_to_steam, kept);
            let (id, pad) = if let Some((id, pad, last, at)) = slot.active.as_mut() {
                *at = Instant::now();
                if *last == state {
                    return true;
                }
                (*id, *pad)
            } else {
                let mut desc: Description = std::mem::zeroed();
                desc.version = std::mem::size_of::<Description>() as u32;
                desc.kind = 1;
                desc.vendor = VALVE;
                desc.product = slot.product;
                desc.axes = 6;
                desc.buttons = 20;
                desc.button_mask = 0xfffff;
                desc.axis_mask = 0x3f;
                desc.name = c"Steam Controller".as_ptr();
                let id = attach(&desc);
                if id == 0 {
                    return true;
                }
                let pad = joystick(id);
                if pad.is_null() {
                    detach(id);
                    return true;
                }
                crate::steam_haptics::here(id, path, slot.product);
                (id, pad)
            };
            lock();
            for index in 0..20 {
                button(pad, index, state.buttons & (1 << index) != 0);
            }
            for (index, value) in state.axes.iter().enumerate() {
                axis(pad, index as c_int, *value);
            }
            unlock();
            slot.active = Some((id, pad, state, Instant::now()));
            true
        });
        // Only while somebody uses it: a word from its own keyboard or mouse then means that they are back.
        crate::person_input::hear_steam_controller(!slots.is_empty() && hands.recent(Instant::now()));
        crate::steam_keys::keep_out(owner == Owner::Steam && !leave_to_steam && !slots.is_empty() && hands.recent(Instant::now()));
        let ms = if slots.is_empty() {
            500
        } else if slots.values().all(|slot| slot.active.is_none()) {
            50
        } else {
            4
        };
        std::thread::sleep(Duration::from_millis(ms));
    }
}

#[test]
fn receiver_reports_do_not_create_pads_and_both_transports_map_to_sdl() {
    assert!(parse(&[0x42; 17]).is_none());
    assert!(parse(&[0; 64]).is_none());
    for id in [0x42, 0x45, 0x47] {
        let mut bytes = [0; 64];
        bytes[..5].copy_from_slice(&[id, 0xff, 0x41, 0x40, 0x01]);
        bytes[8..10].copy_from_slice(&i16::MAX.to_le_bytes());
        bytes[12..14].copy_from_slice(&i16::MIN.to_le_bytes());
        let report = parse(&bytes).unwrap();
        assert_eq!(report.buttons, 0x71);
        assert_eq!(report.axes, [0, i16::MAX, 0, 0, i16::MIN, i16::MAX]);
    }
}

#[test]
fn desktop_mapping_only_renews_a_temporary_triton_setting() {
    let now = Instant::now();
    let mut mapping = DesktopMapping::default();
    let mut writes = Vec::new();
    for ms in (0..3000).step_by(4) {
        if ms == 2000 { mapping.again(); }
        mapping.refresh(now + Duration::from_millis(ms), !(1600..1800).contains(&ms), false, |report| {
            assert_eq!(report[..6], [1, 0x87, 3, 9, 0, 0]);
            assert!(report[6..].iter().all(|&b| b == 0));
            writes.push(ms);
            64
        });
    }
    // At once when the pad comes back from a game of Steam's, and after a pause in its reports.
    assert_eq!(writes, [0, 1000, 1800, 2000]);
}

#[test]
fn a_keyboard_heard_again_is_answered_at_once_but_not_for_every_word() {
    let now = Instant::now();
    let mut mapping = DesktopMapping::default();
    let (mut writes, mut told) = (Vec::new(), Vec::new());
    for ms in (0..1000).step_by(4) {
        let at = now + Duration::from_millis(ms);
        // A trackpad moved from 300 to 450 ms, in the middle of a wave.
        if (300..450).contains(&ms) { told.extend(mapping.heard(at)); }
        mapping.refresh(at, true, ms >= 200, |_| { writes.push(ms); 64 });
    }
    assert_eq!((writes, told), (vec![0, 300, 400], vec![300]));
}

#[test]
fn desktop_mapping_waits_for_a_wave_but_never_as_long_as_the_watchdog() {
    let now = Instant::now();
    let mut mapping = DesktopMapping::default();
    let mut writes = Vec::new();
    for ms in (0..3800).step_by(4) {
        mapping.refresh(now + Duration::from_millis(ms), true, !(1400..1500).contains(&ms), |_| { writes.push(ms); 64 });
    }
    // As soon as the wave is over, or two seconds after the last one.
    assert_eq!(writes, [0, 1400, 3400]);
}

#[test]
fn desktop_mapping_backs_off_on_unsupported_handles() {
    for size in [-1, 0, 63] {
        let now = Instant::now();
        let mut mapping = DesktopMapping::default();
        // Asked again almost at once, and told of once.
        let step = AGAIN * 2;
        for times in 0..REFUSALS {
            let mut wrote = false;
            let said = mapping.refresh(now + step * times, true, false, |_| { wrote = true; size });
            assert!(wrote);
            assert_eq!(said, (times == 0).then_some(false));
        }
        let last = now + step * (REFUSALS - 1);
        for times in 1..5 {
            assert_eq!(mapping.refresh(last + step * times, true, false, |_| panic!("retried without backoff")), None);
        }
        assert_eq!(mapping.refresh(last + LATER, true, false, |_| 64), Some(true));
        // The next refusal so soon is not told of again, nor is its end.
        for times in 1..5 { mapping.refresh(last + LATER + step * times, true, false, |_| panic!("too soon")); }
        assert_eq!(mapping.refresh(last + LATER + QUIET, true, false, |_| size), None);
        assert_eq!(mapping.refresh(last + LATER + QUIET + step, true, false, |_| 64), None);
    }
}

#[test]
fn a_program_played_through_steam_leaves_aster_only_the_guide_button_and_its_combinations() {
    let axes = [100, -200, 300, -400, 500, -600];
    let report = |buttons| Report { buttons, axes };
    let mut share = Share::default();
    assert_eq!(share.take(&report(0x3f), false, 0), report(0x3f));
    assert_eq!(share.take(&report(0b01), true, 0), Report { buttons: 0, axes: REST });
    // The Guide button with A still down: A is the game's. B and the triggers after it are Aster's.
    let chord = |buttons| Report { buttons, axes: [0, 0, 0, 0, 500, -600] };
    assert_eq!(share.take(&report(GUIDE | 0b01), true, 0), chord(GUIDE));
    assert_eq!(share.take(&report(GUIDE | 0b11), true, 0), chord(GUIDE | 0b10));
    assert_eq!(share.take(&report(GUIDE), true, 0), chord(GUIDE));
    assert_eq!(share.take(&report(GUIDE | 0b01), true, 0), chord(GUIDE | 0b01));
    // Let go first, the Guide button takes the rest with it.
    assert_eq!(share.take(&report(0b01), true, 0), Report { buttons: 0, axes: REST });
}

#[test]
fn a_button_kept_for_aster_counts_only_when_pressed_anew() {
    let report = |buttons| Report { buttons, axes: REST };
    let mut share = Share::default();
    // B down in the game when the assistant arrives.
    assert_eq!(share.take(&report(0b10), true, 0).buttons, 0);
    assert_eq!(share.take(&report(0b10), true, 0b10).buttons, 0);
    assert_eq!(share.take(&report(0b00), true, 0b10).buttons, 0);
    // The B that sends it away, and nothing else of the pad.
    assert_eq!(share.take(&report(0b11), true, 0b10).buttons, 0b10);
    // Sent away, with B still down.
    assert_eq!(share.take(&report(0b10), true, 0).buttons, 0);
    assert_eq!(share.take(&report(0b10), false, 0).buttons, 0);
}

#[test]
fn a_button_held_since_the_game_is_not_a_press_in_aster() {
    let report = |buttons| Report { buttons, axes: REST };
    let mut share = Share::default();
    share.take(&report(0b01), true, 0);
    // Aster is in front again with A still down; B is a press of its own.
    assert_eq!(share.take(&report(0b01), false, 0).buttons, 0);
    assert_eq!(share.take(&report(0b11), false, 0).buttons, 0b10);
    // Let go once, A works again.
    assert_eq!(share.take(&report(0b00), false, 0).buttons, 0);
    assert_eq!(share.take(&report(0b01), false, 0).buttons, 0b01);
}

#[test]
fn steam_is_looked_up_every_two_seconds_at_most() {
    let now = Instant::now();
    let mut manager = Manager::default();
    assert_eq!(manager.owner(now, || Owner::Nobody), Owner::Nobody);
    assert_eq!(manager.owner(now + Duration::from_millis(1999), || panic!("looked up again too soon")), Owner::Nobody);
    assert_eq!(manager.owner(now + LOOK, || Owner::Steam), Owner::Steam);
    assert_eq!(manager.owner(now + LOOK * 2, || Owner::Nobody), Owner::Nobody);
}
