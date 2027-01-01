// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! Uses an installed libvirtualgamepad driver to expose one Xbox One controller for each player of an Aster launch.
//! The driver owns the child device for the lifetime of the client handle.

use crate::audio_devices::GameProcess;
use std::collections::HashMap;
use std::io;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};
use windows_sys::core::GUID;
use windows_sys::Win32::Devices::DeviceAndDriverInstallation::{
    CM_Get_Device_Interface_List_SizeW, CM_Get_Device_Interface_ListW,
};
use windows_sys::Win32::Foundation::{ERROR_BUSY, GENERIC_READ, GENERIC_WRITE, INVALID_HANDLE_VALUE};
use windows_sys::Win32::Storage::FileSystem::{CreateFileW, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING};
use windows_sys::Win32::System::IO::DeviceIoControl;

// Version 2 of the public interface in libvirtualgamepad/protocol.h.
const INTERFACE: GUID = GUID {
    data1: 0x27debbf5,
    data2: 0x1d1e,
    data3: 0x4e9c,
    data4: [0x90, 0x6d, 0xd1, 0x04, 0xb1, 0x41, 0x8b, 0x2b],
};
const PROTOCOL: u16 = 2;
const XBOX_ONE: u16 = 3;
const QUERY_DRIVER: u32 = 0x800;
const CREATE_CONTROLLER: u32 = 0x801;
const DESTROY_CONTROLLER: u32 = 0x802;
const SUBMIT_INPUT: u32 = 0x803;
const POLL_FEEDBACK: u32 = 0x804;
const XBOX_RUMBLE: u16 = 4;

/// What the game asked the Xbox pad to do: low and high motor, left and right trigger, each 0..=65535.
pub(crate) type Rumble = [u16; 4];

static REQUESTED: AtomicBool = AtomicBool::new(false);
static BRIDGE: LazyLock<Mutex<Bridge>> = LazyLock::new(Default::default);

#[derive(Clone, Copy, Default, PartialEq, Eq, Debug)]
pub(crate) struct XboxInput {
    buttons: u32,
    sticks: [i16; 4],
    triggers: [u8; 2],
}

impl XboxInput {
    pub(crate) fn from_sdl(button: impl Fn(i32) -> bool, axis: impl Fn(i32) -> i16) -> Self {
        // SDL button order through D-pad Right. Home belongs to Aster.
        let bits = [12, 13, 14, 15, 5, 0, 4, 6, 7, 8, 9, 0, 1, 2, 3];
        let mut buttons = 0;
        for (index, bit) in bits.into_iter().enumerate() {
            if index != 5 && button(index as i32) { buttons |= 1 << bit; }
        }
        let trigger = |index| ((u32::from(axis(index).max(0) as u16) * 255 + 16383) / 32767) as u8;
        Self {
            buttons,
            sticks: [axis(0), axis(1).saturating_neg(), axis(2), axis(3).saturating_neg()],
            triggers: [trigger(4), trigger(5)],
        }
    }

    fn request(self, id: u32) -> [u8; 28] {
        let mut bytes = header(Some(id));
        bytes[12..16].copy_from_slice(&self.buttons.to_le_bytes());
        for (bytes, axis) in bytes[16..24].chunks_exact_mut(2).zip(self.sticks) {
            bytes.copy_from_slice(&axis.to_le_bytes());
        }
        bytes[24..26].copy_from_slice(&self.triggers);
        bytes
    }

    fn at_rest(self) -> bool {
        self.buttons == 0 && self.triggers.iter().all(|trigger| *trigger <= 6)
            && self.sticks.iter().all(|axis| axis.unsigned_abs() <= 4096)
    }
}

fn header<const N: usize>(id: Option<u32>) -> [u8; N] {
    let mut bytes = [0; N];
    bytes[..4].copy_from_slice(&(N as u32).to_le_bytes());
    bytes[4..6].copy_from_slice(&PROTOCOL.to_le_bytes());
    if let Some(id) = id { bytes[8..12].copy_from_slice(&id.to_le_bytes()); }
    bytes
}

fn unavailable(detail: &'static str) -> io::Error { io::Error::new(io::ErrorKind::Unsupported, detail) }

fn send(handle: &OwnedHandle, function: u32, input: &[u8], output: &mut [u8]) -> io::Result<usize> {
    let code = (0x22u32 << 16) | (3 << 14) | (function << 2);
    let mut written = 0;
    let ok = unsafe { DeviceIoControl(handle.as_raw_handle(), code, input.as_ptr().cast(), input.len() as u32,
        if output.is_empty() { null_mut() } else { output.as_mut_ptr().cast() }, output.len() as u32, &mut written, null_mut()) };
    if ok == 0 { Err(io::Error::last_os_error()) } else { Ok(written as usize) }
}

struct XboxDevice {
    handle: OwnedHandle,
    id: u32,
    last: XboxInput,
}

trait Controller: Sized {
    fn open() -> io::Result<Self>;
    fn feedback(&self) -> Option<Rumble>;
    /// True only when a new, non-neutral report was sent.
    fn update(&mut self, input: XboxInput) -> io::Result<bool>;
}

impl Controller for XboxDevice {
    fn open() -> io::Result<Self> {
        let mut size = 0;
        let status = unsafe { CM_Get_Device_Interface_List_SizeW(&mut size, &INTERFACE, null(), 0) };
        if status != 0 || !(2..=32768).contains(&size) { return Err(unavailable("virtual gamepad driver not found")); }
        let mut paths = vec![0u16; size as usize];
        if unsafe { CM_Get_Device_Interface_ListW(&INTERFACE, null(), paths.as_mut_ptr(), size, 0) } != 0 || paths[0] == 0 {
            return Err(unavailable("virtual gamepad device interface unavailable"));
        }
        let handle = unsafe { CreateFileW(paths.as_ptr(), GENERIC_READ | GENERIC_WRITE,
            FILE_SHARE_READ | FILE_SHARE_WRITE, null(), OPEN_EXISTING, 0, null_mut()) };
        if handle == INVALID_HANDLE_VALUE { return Err(io::Error::last_os_error()); }
        let handle = unsafe { OwnedHandle::from_raw_handle(handle) };
        let mut capability = [0u8; 28];
        let size = send(&handle, QUERY_DRIVER, &header::<8>(None), &mut capability)?;
        if size != capability.len() || u32::from_le_bytes(capability[..4].try_into().unwrap()) != size as u32
            || u16::from_le_bytes([capability[4], capability[5]]) != PROTOCOL
            || u16::from_le_bytes([capability[8], capability[9]]) > PROTOCOL
            || u16::from_le_bytes([capability[10], capability[11]]) < PROTOCOL
            || u32::from_le_bytes(capability[12..16].try_into().unwrap()) & (1 << (XBOX_ONE - 1)) == 0
            || u32::from_le_bytes(capability[16..20].try_into().unwrap()) & 1 == 0 {
            return Err(unavailable("virtual gamepad driver does not support Xbox One"));
        }
        let slots = u32::from_le_bytes(capability[20..24].try_into().unwrap());
        if !(1..=64).contains(&slots) { return Err(unavailable("invalid virtual gamepad slot count")); }
        let mut seed = [0u8; 4];
        getrandom::getrandom(&mut seed).map_err(|error| io::Error::other(error.to_string()))?;
        let start = u32::from_le_bytes(seed) % slots;
        for offset in 0..slots {
            let id = (start + offset) % slots;
            let mut create = header::<16>(Some(id));
            create[12..14].copy_from_slice(&XBOX_ONE.to_le_bytes());
            match send(&handle, CREATE_CONTROLLER, &create, &mut []) {
                Ok(_) => return Ok(Self { handle, id, last: XboxInput::default() }),
                Err(error) if error.raw_os_error() == Some(ERROR_BUSY as i32) => continue,
                Err(error) => return Err(error),
            }
        }
        Err(io::Error::from_raw_os_error(ERROR_BUSY as i32))
    }

    /// The game's newest vibration request, if one arrived since the last call. The driver answers at once:
    /// «no more items» when nothing is new.
    fn feedback(&self) -> Option<Rumble> {
        let mut event = [0u8; 48];
        let size = send(&self.handle, POLL_FEEDBACK, &header::<12>(Some(self.id)), &mut event).ok()?;
        (size == event.len() && u16::from_le_bytes([event[12], event[13]]) == XBOX_RUMBLE
            && u16::from_le_bytes([event[14], event[15]]) == 8)
            .then(|| std::array::from_fn(|index| u16::from_le_bytes([event[16 + index * 2], event[17 + index * 2]])))
    }

    fn update(&mut self, input: XboxInput) -> io::Result<bool> {
        if input == self.last { return Ok(false); }
        // Before the report: Windows stamps its own last-input time when the driver delivers it.
        crate::guide::note_virtual_pad_report();
        send(&self.handle, SUBMIT_INPUT, &input.request(self.id), &mut [])?;
        crate::guide::note_virtual_pad_report();
        self.last = input;
        Ok(!input.at_rest())
    }
}

impl Drop for XboxDevice {
    fn drop(&mut self) {
        let _ = self.update(XboxInput::default());
        let _ = send(&self.handle, DESTROY_CONTROLLER, &header::<12>(Some(self.id)), &mut []);
    }
}

struct Session {
    // A setup may outlast the abandoned-launch timeout. Only its own watcher
    // can keep the idle slot alive until the game confirms its renderer.
    launch: std::sync::Weak<()>,
    requested_at: Instant,
    renderer: Option<GameProcess>,
    /// The game runs although its window was never confirmed: the session lasts as long as the game.
    kept: bool,
    /// Turned on by the player over a game in progress: it ends with that game, whenever the game was launched.
    live: bool,
    /// Started through Steam, which gives the game its own controller.
    steam: bool,
    /// Only the Steam Controller plays through it: the game goes on seeing every other pad as it is.
    only_steam: bool,
    submitted: bool,
}

/// The pad the game sees: the Xbox One one, or the Xbox 360 one the player chose for this game.
enum Pad {
    One(XboxDevice),
    Classic(crate::xbox360_pad::Pad),
}

impl Controller for Pad {
    fn open() -> io::Result<Self> {
        if crate::xbox360_pad::wanted() { crate::xbox360_pad::Pad::open().map(Self::Classic) } else { XboxDevice::open().map(Self::One) }
    }

    fn feedback(&self) -> Option<Rumble> {
        match self {
            Self::One(pad) => pad.feedback(),
            // The 360 pad has two motors of eight bits and none in the triggers.
            Self::Classic(pad) => pad.rumble().map(|[large, small]| [u16::from(large) * 257, u16::from(small) * 257, 0, 0]),
        }
    }

    fn update(&mut self, input: XboxInput) -> io::Result<bool> {
        match self {
            Self::One(pad) => pad.update(input),
            Self::Classic(pad) => {
                // Core 3.5.0 (code check N0718): like the Xbox One pad, nothing is noted for a tick that sends nothing.
                if !pad.would_change(input.buttons as u16, input.sticks, input.triggers) { return Ok(false); }
                crate::guide::note_virtual_pad_report();
                // The low sixteen bits are XInput's own, the same on both pads.
                let changed = pad.submit(input.buttons as u16, input.sticks, input.triggers)?;
                crate::guide::note_virtual_pad_report();
                Ok(changed && !input.at_rest())
            }
        }
    }
}

/// XInput has four players.
const SEATS: usize = 4;

/// A real pad to turn into an Xbox one. `key` is its serial number, or the path it is connected at, and is the same when
/// it comes back; `id` is a new one each time. Two pads of one model differ in both.
pub(crate) struct Source<'a, F> {
    pub(crate) id: u32,
    pub(crate) key: &'a str,
    pub(crate) read: F,
}

/// One player: the virtual pad and the real one that moves it.
struct Seat<D> {
    device: Option<D>,
    /// The real pad while it is connected.
    holder: Option<u32>,
    /// The last real pad seated here, by its key: it finds its place again.
    key: Option<String>,
    owner: Option<(GameProcess, u32)>,
    rumble: Rumble,
}

impl<D> Default for Seat<D> {
    fn default() -> Self { Self { device: None, holder: None, key: None, owner: None, rumble: Rumble::default() } }
}

impl<D> Seat<D> {
    fn take(&mut self, id: u32, key: &str) {
        self.holder = Some(id);
        self.key = Some(key.to_owned());
    }
}

struct Bridge<D = Pad> {
    sessions: HashMap<String, Session>,
    seats: [Seat<D>; SEATS],
    /// By real pad, seated or not.
    gates: HashMap<u32, InputGate>,
    retry_after: Option<Instant>,
    told: Option<&'static str>,
}

impl<D> Default for Bridge<D> {
    fn default() -> Self {
        Self { sessions: HashMap::new(), seats: Default::default(), gates: HashMap::new(), retry_after: None, told: None }
    }
}

#[derive(Default)]
struct InputGate {
    owner: Option<(GameProcess, u32)>,
    held_buttons: u32,
    held_triggers: [bool; 2],
    held_sticks: [bool; 2],
}

impl InputGate {
    fn released(&self) -> bool {
        self.held_buttons == 0 && !self.held_sticks.contains(&true) && !self.held_triggers.contains(&true)
    }

    // Keep only controls that were held across the handoff muted until they return to rest.
    // A held accelerator must not also block steering or a fresh press of another button.
    fn input(&mut self, owner: (GameProcess, u32), mut input: XboxInput) -> XboxInput {
        let entering = self.owner != Some(owner);
        if entering {
            self.owner = Some(owner);
            self.held_buttons = input.buttons;
            self.held_sticks = [true; 2];
            self.held_triggers = [true; 2];
        }
        self.held_buttons &= input.buttons;
        input.buttons &= !self.held_buttons;
        for index in 0..2 {
            if self.held_triggers[index] {
                self.held_triggers[index] = input.triggers[index] > 6;
                input.triggers[index] = 0;
            }
            if self.held_sticks[index] {
                let pair = &mut input.sticks[index * 2..index * 2 + 2];
                self.held_sticks[index] = pair.iter().any(|axis| axis.unsigned_abs() > 4096);
                pair.fill(0);
            }
        }
        input
    }
}

impl<D: Controller> Bridge<D> {
    fn devices(&self) -> usize { self.seats.iter().filter(|seat| seat.device.is_some()).count() }

    /// At least so many virtual pads, one more at each call: making one takes a moment, and this is the loop that reads the pads.
    fn ensure_devices(&mut self, now: Instant, count: usize) {
        if self.devices() >= count.min(SEATS) || self.retry_after.is_some_and(|retry| retry > now) { return; }
        let Some(free) = self.seats.iter().position(|seat| seat.device.is_none()) else { return; };
        match D::open() {
            Ok(device) => {
                crate::log::info(&format!("virtual Xbox pad: created for player {}", free + 1));
                self.seats[free].device = Some(device);
                self.retry_after = None;
                self.told = None;
            }
            Err(error) => {
                if self.retry_after.is_none() { crate::log::warn(&format!("DualSense Xbox One compatibility unavailable: {error}")); }
                self.retry_after = Some(now + Duration::from_secs(10));
            }
        }
    }

    fn plays(&self, front: GameProcess) -> bool {
        self.devices() != 0 && self.sessions.values().any(|session| !session.steam && session.renderer == Some(front))
    }

    /// `owns` answers for a session whose window was never confirmed.
    fn emulator(&self, front: GameProcess, owns: impl Fn(&str) -> bool) -> bool {
        self.sessions.iter().any(|(id, session)| id.starts_with("custom:emu-") && session.only_steam
            && (session.renderer == Some(front) || session.renderer.is_none() && session.kept && owns(id)))
    }

    /// Whether only the Steam Controller becomes an Xbox pad now. With no game of these in front, nobody's pad is
    /// made for a game that did not ask for it.
    fn only_steam(&self, front: Option<GameProcess>) -> bool {
        front.and_then(|front| self.sessions.values().find(|session| session.renderer == Some(front)))
            .map_or_else(|| self.sessions.values().all(|session| session.only_steam), |session| session.only_steam)
    }

    /// The Xbox pad turned on over a game in progress. False where the game has one already: a pad made only for
    /// the Steam Controller then serves the others too, if they asked.
    fn turn_on(&mut self, id: &str, launched_at: Instant, renderer: Option<GameProcess>, only_steam: bool) -> bool {
        if let Some(session) = self.sessions.get_mut(id) {
            // A game started elsewhere may go on in another process than its first window.
            if session.live && renderer.is_some() { session.renderer = renderer; }
            if session.only_steam && !only_steam {
                session.only_steam = false;
                // The other pads come in: whoever plays first is the first player, not the Steam Controller used before.
                for seat in &mut self.seats { (seat.holder, seat.key) = (None, None); }
            }
            return false;
        }
        self.sessions.insert(id.to_owned(), Session {
            launch: std::sync::Weak::new(), requested_at: launched_at, renderer, kept: true, live: true,
            steam: id.starts_with("steam:"), only_steam, submitted: false,
        });
        self.retry_after = None;
        self.ensure_devices(Instant::now(), 1);
        true
    }

    /// And turned off. `steam_controller`: one is in the hand, and keeps the pad that Aster alone can give it.
    fn turn_off(&mut self, id: &str, steam_controller: bool) -> bool {
        let Some(session) = self.sessions.get_mut(id) else { return false; };
        if steam_controller && !session.steam {
            if !std::mem::replace(&mut session.only_steam, true) {
                // The first place is free again, or the Steam Controller would stay the second player of nobody.
                for seat in &mut self.seats { (seat.holder, seat.key) = (None, None); }
            }
            return false;
        }
        self.sessions.remove(id);
        self.settle();
        true
    }

    fn settle(&mut self) {
        if self.sessions.is_empty() {
            self.seats = Default::default();
            self.gates.clear();
            self.retry_after = None;
            self.told = None;
        }
    }

    fn finish(&mut self, id: &str, requested_at: Instant, waiting_only: bool) {
        let Some(session) = self.sessions.get(id) else { return; };
        let other_launch = session.requested_at != requested_at && !(session.live && !waiting_only);
        if other_launch || waiting_only && (session.renderer.is_some() || session.kept) { return; }
        self.sessions.remove(id);
        self.settle();
    }
}

pub(crate) fn requested() -> bool { REQUESTED.load(Ordering::Acquire) }

/// The game in front has an Xbox pad of Aster's and was not started through Steam: a Steam Controller plays
/// there through Aster, whether Steam is open or not.
pub(crate) fn plays(front: Option<GameProcess>) -> bool {
    front.filter(|_| requested()).is_some_and(|front| BRIDGE.lock().unwrap_or_else(|error| error.into_inner()).plays(front))
}

/// Of the pads connected, only the Steam Controller plays through Aster in the game in front.
pub(crate) fn only_steam_controller(front: Option<GameProcess>) -> bool {
    requested() && BRIDGE.lock().unwrap_or_else(|error| error.into_inner()).only_steam(front)
}

/// An emulated game has an Xbox pad of Aster's, from its launch to its end.
pub(crate) fn emulating() -> bool {
    requested() && BRIDGE.lock().unwrap_or_else(|error| error.into_inner()).sessions.keys().any(|id| id.starts_with("custom:emu-"))
}

/// A virtual pad exists.
pub(crate) fn made() -> bool { requested() && BRIDGE.lock().unwrap_or_else(|error| error.into_inner()).devices() != 0 }

/// An emulated game has no program of its own in the library, so nothing says it is in front: its session knows the
/// emulator that shows it. Only where the Steam Controller alone plays through Aster.
pub(crate) fn emulator_in_front(pid: u32) -> Option<GameProcess> {
    if pid == 0 || !requested() { return None; }
    let front = GameProcess { pid, created: crate::launch_curtain::live_process_creation(pid)? };
    BRIDGE.lock().unwrap_or_else(|error| error.into_inner())
        .emulator(front, |id| crate::launcher::current_game_audio_process(id, front)).then_some(front)
}

// A game may enumerate XInput only at startup. Never claim an idle slot ahead
// of an existing controller. Unknown driver errors are not evidence of absence.
fn reserve_before_launch(connected: bool, other_pad: bool, mut vacant: impl FnMut(u32) -> bool) -> bool {
    connected || (!other_pad && (0..4).all(&mut vacant))
}

pub(crate) fn prepare(id: &str, requested_at: Instant, connected: bool, idle: bool, steam: bool, only_steam: bool, launch: std::sync::Weak<()>) {
    use windows::Win32::UI::Input::XboxController::{XInputGetCapabilities, XINPUT_CAPABILITIES, XINPUT_FLAG};
    // Raw Input can see a DualSense before SDL can open it. Only discount that
    // specific fallback. Another SDL pad or an uncertain XInput slot still wins.
    let other_pad = crate::guide::sdl_pad_connected()
        || (crate::guide::gamepad_connected() && !crate::guide::xbox_bridge_pad_connected());
    let reserve = (connected || idle) && reserve_before_launch(connected, other_pad, |slot| {
        let status = unsafe { XInputGetCapabilities(slot, XINPUT_FLAG(0), &mut XINPUT_CAPABILITIES::default()) };
        status == windows_sys::Win32::Foundation::ERROR_DEVICE_NOT_CONNECTED
    });
    let mut bridge = BRIDGE.lock().unwrap_or_else(|error| error.into_inner());
    if bridge.sessions.get(id).is_some_and(|old| old.requested_at >= requested_at) { return; }
    bridge.sessions.insert(id.to_owned(), Session { launch, requested_at, renderer: None, kept: false, live: false, steam, only_steam, submitted: false });
    REQUESTED.store(true, Ordering::Release);
    // Older games enumerate XInput when they start; create the idle pad before spawning them.
    if reserve { bridge.ensure_devices(Instant::now(), 1); }
    else if bridge.devices() == 0 {
        crate::log::info(if !idle && !connected { "virtual Xbox pad: made when a controller arrives" } else if other_pad { "virtual Xbox pad: reservation skipped, another controller present" }
            else { "virtual Xbox pad: reservation skipped, XInput bus not confirmed vacant" });
    }
}

pub(crate) fn confirm(id: &str, requested_at: Instant, renderer: GameProcess) {
    crate::eternal::control::confirm(id, requested_at, renderer); // Core 2.0.0: Core Control's session follows this one
    if !requested() { return; }
    let mut bridge = BRIDGE.lock().unwrap_or_else(|error| error.into_inner());
    if let Some(session) = bridge.sessions.get_mut(id).filter(|session| session.requested_at == requested_at) {
        session.renderer = Some(renderer);
    }
}

/// The launch window gave up on a game that is running: the pad stays until the game's session ends.
pub(crate) fn keep(id: &str, requested_at: Instant) {
    crate::eternal::control::keep(id, requested_at); // Core 2.0.0
    if !requested() { return; }
    let mut bridge = BRIDGE.lock().unwrap_or_else(|error| error.into_inner());
    if let Some(session) = bridge.sessions.get_mut(id).filter(|session| session.requested_at == requested_at) {
        session.kept = true;
    }
}

/// The player turned the Xbox pad on over the game in progress, or a Steam Controller arrived in it (`only_steam`).
/// It lasts as long as the game, or until turned off.
pub(crate) fn start_live(id: &str, launched_at: Instant, renderer: Option<GameProcess>, only_steam: bool) {
    let mut bridge = BRIDGE.lock().unwrap_or_else(|error| error.into_inner());
    if !bridge.turn_on(id, launched_at, renderer, only_steam) { return; }
    REQUESTED.store(true, Ordering::Release);
    crate::log::info(&format!("virtual Xbox pad: turned on during {id}, steam_controller_only={only_steam}"));
}

pub(crate) fn stop_live(id: &str, steam_controller: bool) {
    if !requested() { return; }
    let mut bridge = BRIDGE.lock().unwrap_or_else(|error| error.into_inner());
    if !bridge.turn_off(id, steam_controller) { return; }
    if bridge.sessions.is_empty() { REQUESTED.store(false, Ordering::Release); }
    crate::log::info(&format!("virtual Xbox pad: turned off during {id}"));
}

pub(crate) fn end(id: &str, requested_at: Instant) {
    finish(id, requested_at, false);
}

pub(crate) fn cancel_waiting(id: &str, requested_at: Instant) {
    finish(id, requested_at, true);
}

fn finish(id: &str, requested_at: Instant, waiting_only: bool) {
    crate::eternal::control::finish(id, requested_at, waiting_only); // Core 2.0.0
    if !requested() { return; }
    let mut bridge = BRIDGE.lock().unwrap_or_else(|error| error.into_inner());
    bridge.finish(id, requested_at, waiting_only);
    if bridge.sessions.is_empty() { REQUESTED.store(false, Ordering::Release); }
}

// Diagnostic states never include buttons, axis positions or device identifiers.
fn pad_state(confirmed: bool, foreground: bool, active: bool, released: bool) -> &'static str {
    if !confirmed { "waiting for a confirmed renderer" }
    else if !foreground { "no eligible game in front" }
    else if !active { "another renderer is in front" }
    else if !released { "input active except controls held on return" }
    else { "input gate open" }
}

/// Andrea, 14 Dec: «vibrazioni perse» with the DualSense shown as an Xbox pad. Returns what the game wants each
/// real pad to do now, for the caller to play on it; all zero while the game is not in front.
/// `sources` are all the real pads to turn into Xbox ones, the one in use first.
pub(crate) fn update<F: FnOnce() -> XboxInput>(now: Instant, foreground: Option<GameProcess>, sources: Vec<Source<'_, F>>) -> Vec<(u32, Rumble)> {
    if !requested() { return Vec::new(); }
    // A game whose window was never confirmed: it is the one in front that belongs to it. Core 3.4.0: looked at
    // again whenever another window comes in front (a launcher or splash taken first, a game that restarted itself
    // as a new process), and asked of the launcher with the bridge's lock let go, so neither waits on the other.
    static LAST_FRONT: Mutex<Option<GameProcess>> = Mutex::new(None);
    if let Some(front) = foreground {
        let changed = LAST_FRONT.lock().map(|mut last| last.replace(front) != Some(front)).unwrap_or(true);
        let unbound: Vec<(String, Instant)> = BRIDGE.lock().unwrap_or_else(|error| error.into_inner()).sessions.iter()
            .filter(|(_, session)| session.kept && (session.renderer.is_none() || (changed && session.renderer != Some(front))))
            .map(|(id, session)| (id.clone(), session.requested_at)).collect();
        let belongs: Vec<(String, Instant)> = unbound.into_iter()
            .filter(|(id, _)| crate::launcher::current_game_audio_process(id, front)).collect();
        if !belongs.is_empty() {
            let mut bridge = BRIDGE.lock().unwrap_or_else(|error| error.into_inner());
            for (id, requested_at) in belongs {
                if let Some(session) = bridge.sessions.get_mut(&id).filter(|session| session.kept && session.requested_at == requested_at) {
                    if session.renderer.is_some() { crate::log::info(&format!("[core:pad] the game's window changed; the virtual pad follows it ({id})")); }
                    session.renderer = Some(front);
                }
            }
        }
    } else if let Ok(mut last) = LAST_FRONT.lock() { *last = None; }
    let mut bridge = BRIDGE.lock().unwrap_or_else(|error| error.into_inner());
    let rumble = bridge.tick(now, foreground, sources);
    if bridge.sessions.is_empty() { REQUESTED.store(false, Ordering::Release); }
    rumble
}

impl<D: Controller> Bridge<D> {
    /// Who sits where. A pad keeps its player for the whole game and finds it again when it comes back. One never seated
    /// takes the first free place when it is used, so a pad picked up in place of one that went off goes on as that player.
    fn seat(&mut self, connected: &[(u32, &str)]) {
        for seat in &mut self.seats {
            if seat.holder.is_some_and(|holder| connected.iter().all(|(id, _)| *id != holder)) { seat.holder = None; }
        }
        for (id, key) in connected.iter().filter(|(_, key)| !key.is_empty()) {
            if self.seats.iter().any(|seat| seat.holder == Some(*id)) { continue; }
            if let Some(seat) = self.seats.iter_mut().find(|seat| seat.holder.is_none() && seat.key.as_deref() == Some(*key)) { seat.take(*id, key); }
        }
        // The pad that started the game is the first player, without waiting for a press.
        if let Some((id, key)) = connected.first().filter(|_| self.seats.iter().all(|seat| seat.key.is_none())) { self.seats[0].take(*id, key); }
    }

    fn tick<F: FnOnce() -> XboxInput>(&mut self, now: Instant, foreground: Option<GameProcess>, sources: Vec<Source<'_, F>>) -> Vec<(u32, Rumble)> {
        self.sessions.retain(|_, session| session.renderer.is_some() || session.kept
            || now.saturating_duration_since(session.requested_at) < Duration::from_secs(180) || session.launch.strong_count() != 0);
        self.settle();
        if self.sessions.is_empty() { return Vec::new(); }

        // The game owns the virtual pads. An SDL rescan, temporary disconnect or Alt+Tab
        // only parks them at neutral, even when the game cannot enumerate a replacement.
        // Each connected pad has one from the start: some games look for pads only once.
        self.ensure_devices(now, sources.len());
        let connected: Vec<(u32, &str)> = sources.iter().map(|source| (source.id, source.key)).collect();
        self.seat(&connected);
        if self.devices() == 0 { return Vec::new(); }
        let active = foreground.filter(|front| self.sessions.values().any(|session| session.renderer == Some(*front)));
        self.gates.retain(|id, _| active.is_some() && connected.iter().any(|(known, _)| known == id));
        let mut inputs = [XboxInput::default(); SEATS];
        if let Some(renderer) = active {
            for Source { id, key, read } in sources {
                let input = self.gates.entry(id).or_default().input((renderer, id), read());
                let mut at = self.seats.iter().position(|seat| seat.holder == Some(id));
                if at.is_none() && !input.at_rest() {
                    at = self.seats.iter().position(|seat| seat.holder.is_none() && seat.device.is_some());
                    if let Some(at) = at {
                        self.seats[at].take(id, key);
                        crate::log::info(&format!("virtual Xbox pad: another controller plays as player {}", at + 1));
                    }
                }
                if let Some(at) = at { inputs[at] = input; }
            }
        }
        let state = if connected.is_empty() { "physical pad unavailable, virtual slot idle" } else {
            pad_state(active.is_some() || self.sessions.values().any(|session| session.renderer.is_some()),
                foreground.is_some(), active.is_some(), self.gates.values().all(InputGate::released))
        };
        if self.told != Some(state) {
            self.told = Some(state);
            crate::log::info(&format!("virtual Xbox pad: {state}"));
        }
        let mut wanted = Vec::new();
        for (seat, input) in self.seats.iter_mut().zip(inputs) {
            let owner = active.zip(seat.holder);
            let previous = std::mem::replace(&mut seat.owner, owner);
            let Some(device) = seat.device.as_mut() else { seat.rumble = Rumble::default(); continue; };
            match device.update(input) {
                Err(error) => {
                    crate::log::warn(&format!("DualSense Xbox One input interrupted: {error}"));
                    seat.device = None;
                    seat.owner = None;
                    seat.rumble = Rumble::default();
                    // What is held now stays out of the pad made next.
                    if let Some(holder) = seat.holder { self.gates.remove(&holder); }
                    self.retry_after = Some(now + Duration::from_secs(1));
                    continue;
                }
                Ok(true) if active.is_some() => {
                    if let Some(session) = self.sessions.values_mut().find(|session| session.renderer == active && !session.submitted) {
                        session.submitted = true;
                        crate::log::info(&format!("virtual Xbox pad: first non-neutral report accepted by driver elapsed_ms={}",
                            now.saturating_duration_since(session.requested_at).as_millis()));
                    }
                }
                Ok(_) => {}
            }
            // Poll while parked, too. Never renew a previous game's vibration after the handoff.
            let feedback = device.feedback();
            if owner.is_none() || previous != owner {
                seat.rumble = Rumble::default();
            } else if let Some(rumble) = feedback { seat.rumble = rumble; }
            if let Some(holder) = seat.holder { wanted.push((holder, seat.rumble)); }
        }
        wanted
    }
}

/// The DualSense output that makes a trigger vibrate with this strength (0 = at rest): its «vibration» trigger
/// effect on all ten zones. `right` picks the trigger. 47 bytes, the pad's effect state as SDL takes it.
pub(crate) fn trigger_effect(left: u16, right: u16) -> [u8; 47] {
    fn effect(strength: u16) -> [u8; 11] {
        if strength == 0 { return [0x05, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; }
        let level = (u32::from(strength) * 7 / 65535).min(7);
        let force = (0..10).fold(0u32, |all, zone| all | level << (3 * zone));
        let force = force.to_le_bytes();
        [0x26, 0xff, 0x03, force[0], force[1], force[2], force[3], 0, 0, 40, 0]
    }
    let mut state = [0u8; 47];
    state[0] = 0x04 | 0x08;
    state[10..21].copy_from_slice(&effect(right));
    state[21..32].copy_from_slice(&effect(left));
    state
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    const FIRST: GameProcess = GameProcess { pid: 1, created: 10 };
    const SECOND: GameProcess = GameProcess { pid: 2, created: 20 };
    const VIBRATION: Rumble = [400, 200, 300, 100];

    #[derive(Default)]
    struct TestPad {
        slot: u32,
        last: XboxInput,
        feedback: Cell<Option<Rumble>>,
        failed: bool,
    }

    impl Controller for TestPad {
        fn open() -> io::Result<Self> { Ok(Self::default()) }
        fn feedback(&self) -> Option<Rumble> { self.feedback.take() }
        fn update(&mut self, input: XboxInput) -> io::Result<bool> {
            if self.failed { return Err(io::Error::other("test disconnect")); }
            let sent = self.last != input;
            self.last = input;
            Ok(sent && !input.at_rest())
        }
    }

    impl Bridge<TestPad> {
        fn first(&self) -> &TestPad { self.seats[0].device.as_ref().unwrap() }

        fn one<F: FnOnce() -> XboxInput>(&mut self, now: Instant, foreground: Option<GameProcess>, source: Option<(u32, F)>) -> Rumble {
            let sources = source.into_iter().map(|(id, read)| Source { id, key: "pad", read }).collect();
            self.tick(now, foreground, sources).first().map_or([0; 4], |(_, rumble)| *rumble)
        }

        /// The pads connected, each with its serial number and what it holds down; then what each virtual pad says.
        fn all(&mut self, now: Instant, pads: &[(u32, &str, XboxInput)]) -> [Option<XboxInput>; 4] {
            let sources = pads.iter().map(|&(id, key, input)| Source { id, key, read: move || input }).collect();
            self.tick(now, Some(FIRST), sources);
            std::array::from_fn(|at| self.seats[at].device.as_ref().map(|pad| pad.last))
        }
    }

    fn game(now: Instant, renderer: GameProcess) -> Session {
        Session { launch: std::sync::Weak::new(), requested_at: now, renderer: Some(renderer), kept: false, live: false, steam: false, only_steam: false, submitted: false }
    }

    fn playing(now: Instant) -> Bridge<TestPad> {
        let mut bridge = Bridge::<TestPad>::default();
        bridge.sessions.insert("first".into(), game(now, FIRST));
        bridge.one(now, Some(FIRST), Some((1, XboxInput::default)));
        // A reopened device would have a different slot, even if its first report is neutral.
        bridge.seats[0].device.as_mut().unwrap().slot = 3;
        bridge
    }

    fn pressed() -> XboxInput { XboxInput { buttons: 1 << 12, ..Default::default() } }

    #[test]
    fn late_dualsense_reserves_only_an_empty_bus_and_releases_at_exit() {
        assert!(reserve_before_launch(true, true, |_| panic!()));
        assert!(!reserve_before_launch(false, true, |_| panic!()));
        for busy in 0..4 {
            assert!(!reserve_before_launch(false, false, |slot| slot != busy));
        }
        let start = Instant::now();
        let mut bridge = Bridge::<TestPad>::default();
        bridge.sessions.insert("late".into(), game(start, FIRST));
        if reserve_before_launch(false, false, |_| true) { bridge.ensure_devices(start, 1); }
        bridge.seats[0].device.as_mut().unwrap().slot = 7;
        let mut now = start;
        for id in [42, 77] {
            now += Duration::from_secs(3600);
            let off = None::<(u32, fn() -> XboxInput)>;
            assert_eq!(bridge.one(now, Some(FIRST), off), [0; 4]);
            assert_eq!(bridge.first().last, XboxInput::default());
            bridge.one(now, Some(FIRST), Some((id, pressed)));
            assert_eq!(bridge.first().last, XboxInput::default());
            bridge.one(now, Some(FIRST), Some((id, XboxInput::default)));
            bridge.one(now, Some(FIRST), Some((id, pressed)));
            assert_eq!(bridge.first().last, pressed());
            assert_eq!(bridge.first().slot, 7);
        }
        bridge.finish("late", start, false);
        bridge.one(now, Some(FIRST), Some((77, pressed)));
        assert!(bridge.devices() == 0 && bridge.gates.is_empty());
    }

    #[test]
    fn long_setup_keeps_the_same_slot_until_renderer_exit() {
        let start = Instant::now();
        let lease = std::sync::Arc::new(());
        let mut bridge = playing(start);
        bridge.sessions.insert("first".into(), Session {
            launch: std::sync::Arc::downgrade(&lease), renderer: None, ..game(start, FIRST)
        });
        let now = start + Duration::from_secs(265);
        bridge.one(now, None, Some((1, pressed)));
        assert_eq!(bridge.first().slot, 3);
        bridge.sessions.get_mut("first").unwrap().renderer = Some(FIRST);
        drop(lease);
        for away in [None, Some(SECOND), None].into_iter().cycle().take(12) {
            bridge.one(now, away, Some((1, pressed)));
            assert_eq!(bridge.first().last, XboxInput::default());
            bridge.one(now, Some(FIRST), Some((1, XboxInput::default)));
            bridge.one(now, Some(FIRST), Some((1, pressed)));
            assert_eq!(bridge.first().last, pressed());
            assert_eq!(bridge.first().slot, 3);
        }
        bridge.finish("first", start, false);
        assert!(bridge.devices() == 0);
    }

    #[test]
    fn focus_returns_after_an_app_or_an_unconverted_game_without_reenumeration() {
        let now = Instant::now();
        let mut bridge = playing(now);
        for away in [None, Some(SECOND), Some(GameProcess { pid: FIRST.pid, created: 999 })] {
            bridge.first().feedback.set(Some(VIBRATION));
            assert_eq!(bridge.one(now, Some(FIRST), Some((1, pressed))), VIBRATION);
            assert_eq!(bridge.first().last, pressed());
            assert_eq!(bridge.one(now, away, Some((1, || -> XboxInput { panic!("read while parked") }))), [0; 4]);
            assert_eq!(bridge.first().last, XboxInput::default());
            bridge.one(now, Some(FIRST), Some((1, pressed)));
            assert_eq!(bridge.first().last, XboxInput::default());
            bridge.one(now, Some(FIRST), Some((1, XboxInput::default)));
            assert_eq!(bridge.one(now, Some(FIRST), Some((1, pressed))), [0; 4]);
            assert_eq!(bridge.first().last, pressed());
            assert_eq!(bridge.first().slot, 3);
        }
    }

    #[test]
    fn unplug_and_reconnect_with_a_new_sdl_id_keep_the_virtual_slot() {
        let now = Instant::now();
        let mut bridge = playing(now);
        bridge.one(now, Some(FIRST), Some((1, pressed)));
        let later = now + Duration::from_secs(3600);
        for time in [now, later] {
            bridge.first().feedback.set(Some(VIBRATION));
            assert_eq!(bridge.one(time, Some(FIRST), None::<(u32, fn() -> XboxInput)>), [0; 4]);
            assert_eq!(bridge.first().last, XboxInput::default());
        }
        bridge.one(later, Some(FIRST), Some((12, pressed)));
        assert_eq!(bridge.first().last, XboxInput::default());
        bridge.one(later, Some(FIRST), Some((12, XboxInput::default)));
        bridge.one(later, Some(FIRST), Some((12, pressed)));
        assert_eq!(bridge.first().slot, 3);
        assert_eq!(bridge.first().last, pressed());
        bridge.finish("first", now, false);
        assert!(bridge.devices() == 0 && bridge.gates.is_empty());
    }

    #[test]
    fn a_held_trigger_or_stick_does_not_lock_unrelated_controls() {
        let mut gate = InputGate::default();
        let owner = (FIRST, 1);
        let held = XboxInput { buttons: 4, sticks: [0, -18000, 0, 0], triggers: [200, 0] };
        assert_eq!(gate.input(owner, held), XboxInput::default());
        let next = XboxInput { buttons: 5, sticks: [8000, -18000, 19000, 0], triggers: [200, 130] };
        assert_eq!(gate.input(owner, next), XboxInput { buttons: 1, sticks: [0, 0, 19000, 0], triggers: [0, 130] });
        assert!(!gate.released());
        gate.input(owner, XboxInput { sticks: [4096, -4096, 0, 0], triggers: [6, 0], ..Default::default() });
        assert!(gate.released());
        assert_eq!(gate.input(owner, held), held);
        assert_eq!(gate.input((FIRST, 8), held), XboxInput::default());
    }

    #[test]
    fn switching_between_converted_games_cannot_carry_controls_or_rumble() {
        let now = Instant::now();
        let mut bridge = playing(now);
        bridge.sessions.insert("second".into(), game(now, SECOND));
        bridge.first().feedback.set(Some(VIBRATION));
        assert_eq!(bridge.one(now, Some(FIRST), Some((1, pressed))), VIBRATION);
        bridge.first().feedback.set(Some(VIBRATION));
        assert_eq!(bridge.one(now, Some(SECOND), Some((1, pressed))), [0; 4]);
        assert_eq!(bridge.first().last, XboxInput::default());
        bridge.finish("first", now, false);
        bridge.one(now, Some(SECOND), Some((1, XboxInput::default)));
        bridge.first().feedback.set(Some(VIBRATION));
        assert_eq!(bridge.one(now, Some(SECOND), Some((1, pressed))), VIBRATION);
        assert_eq!(bridge.first().slot, 3);
        assert_eq!(bridge.first().last, pressed());
        bridge.finish("second", now, false);
        assert!(bridge.devices() == 0);
        assert_eq!(bridge.seats[0].rumble, [0; 4]);
    }

    #[test]
    fn a_steam_controller_plays_through_aster_only_in_a_game_with_its_pad_not_started_through_steam() {
        let now = Instant::now();
        let mut bridge = Bridge::<TestPad>::default();
        bridge.sessions.insert("epic:1".into(), game(now, FIRST));
        // The pad could not be made: the game is better off with what Steam sends.
        assert!(!bridge.plays(FIRST));
        bridge.ensure_devices(now, 1);
        bridge.sessions.insert("steam:2".into(), Session { steam: true, ..game(now, SECOND) });
        assert!(bridge.plays(FIRST) && !bridge.plays(SECOND));
    }

    #[test]
    fn a_pad_made_for_the_steam_controller_leaves_the_others_to_the_game() {
        let now = Instant::now();
        let mut bridge = Bridge::<TestPad>::default();
        bridge.sessions.insert("epic:1".into(), Session { only_steam: true, ..game(now, FIRST) });
        assert!(bridge.only_steam(Some(FIRST)) && bridge.only_steam(None));
        // Another game, open behind it, turns every pad into an Xbox one.
        bridge.sessions.insert("epic:2".into(), game(now, SECOND));
        assert!(bridge.only_steam(Some(FIRST)) && !bridge.only_steam(Some(SECOND)) && !bridge.only_steam(None));
    }

    #[test]
    fn an_emulator_is_in_front_only_for_the_steam_controller_and_only_with_its_own_process() {
        let now = Instant::now();
        let mut bridge = Bridge::<TestPad>::default();
        let emulated = |only_steam, renderer, kept| Session { only_steam, renderer, kept, ..game(now, FIRST) };
        bridge.sessions.insert("custom:emu-1".into(), emulated(true, Some(FIRST), false));
        assert!(bridge.emulator(FIRST, |_| false));
        assert!(!bridge.emulator(SECOND, |_| true) && !bridge.emulator(GameProcess { pid: FIRST.pid, created: 999 }, |_| true));
        // Its window not confirmed yet, or never: then what runs for that game counts.
        bridge.sessions.insert("custom:emu-1".into(), emulated(true, None, false));
        assert!(!bridge.emulator(FIRST, |_| true));
        bridge.sessions.insert("custom:emu-1".into(), emulated(true, None, true));
        assert!(bridge.emulator(FIRST, |id| id == "custom:emu-1") && !bridge.emulator(FIRST, |_| false));
        // Turned on by hand for the other pads, and a game of the PC: as before.
        bridge.sessions.insert("custom:emu-1".into(), emulated(false, Some(FIRST), true));
        bridge.sessions.insert("epic:1".into(), emulated(true, Some(SECOND), true));
        assert!(!bridge.emulator(FIRST, |_| true) && !bridge.emulator(SECOND, |_| true));
    }

    #[test]
    fn turning_the_xbox_pad_on_and_off_in_a_game_never_takes_it_from_the_steam_controller() {
        let now = Instant::now();
        let mut bridge = Bridge::<TestPad>::default();
        // The Steam Controller arrives in the game, then the player wants the DualSense as an Xbox pad too.
        assert!(bridge.turn_on("epic:1", now, Some(FIRST), true));
        assert!(bridge.plays(FIRST) && bridge.only_steam(Some(FIRST)));
        // The game goes on in another process, and is played with the Steam Controller there.
        assert!(!bridge.turn_on("epic:1", now, Some(SECOND), true) && bridge.plays(SECOND) && !bridge.plays(FIRST));
        assert!(!bridge.turn_on("epic:1", now, Some(FIRST), true));
        bridge.all(now, &[(4, "", pressed())]);
        assert!(!bridge.turn_on("epic:1", now, Some(FIRST), false));
        assert!(!bridge.only_steam(Some(FIRST)));
        // A Steam Controller that comes back does not undo that choice.
        assert!(!bridge.turn_on("epic:1", now, Some(FIRST), true));
        assert!(!bridge.only_steam(Some(FIRST)));
        let rest = XboxInput::default();
        for _ in 0..2 { bridge.all(now, &[(8, "dualsense", rest), (4, "", rest)]); }
        assert_eq!(bridge.all(now, &[(8, "dualsense", rest), (4, "", pressed())]), [Some(rest), Some(pressed()), None, None]);
        // Off again: the Steam Controller alone, and first.
        assert!(!bridge.turn_off("epic:1", true));
        assert!(bridge.only_steam(Some(FIRST)));
        assert_eq!(bridge.all(now, &[(4, "", pressed())]), [Some(pressed()), Some(rest), None, None]);
        // With no Steam Controller, off is off. In a game of Steam's it always is.
        assert!(bridge.turn_off("epic:1", false) && bridge.devices() == 0);
        assert!(bridge.turn_on("steam:2", now, Some(SECOND), false) && bridge.turn_off("steam:2", true));
        assert!(!bridge.turn_off("steam:2", true));
    }

    #[test]
    fn a_background_session_survives_cancel_and_stale_end_but_an_abandoned_launch_expires() {
        let now = Instant::now();
        let mut bridge = Bridge::<TestPad>::default();
        bridge.sessions.insert("slow".into(), Session { renderer: None, kept: true, ..game(now, FIRST) });
        bridge.sessions.insert("pending".into(), Session { renderer: None, ..game(now, SECOND) });
        bridge.finish("slow", now, true);
        bridge.finish("slow", now - Duration::from_secs(1), false);
        bridge.one(now + Duration::from_secs(181), None, Some((1, pressed)));
        assert!(bridge.sessions.contains_key("slow") && !bridge.sessions.contains_key("pending"));
        assert_eq!(bridge.first().last, XboxInput::default());
        bridge.finish("slow", now, false);
        assert!(bridge.devices() == 0);
    }

    #[test]
    fn only_a_driver_failure_reopens_the_device_and_neutralizes_held_input() {
        let now = Instant::now();
        let mut bridge = playing(now);
        bridge.seats[0].device.as_mut().unwrap().failed = true;
        assert_eq!(bridge.one(now, Some(FIRST), Some((1, pressed))), [0; 4]);
        bridge.one(now + Duration::from_millis(999), Some(FIRST), Some((1, pressed)));
        assert!(bridge.devices() == 0);
        bridge.one(now + Duration::from_secs(1), Some(FIRST), Some((1, pressed)));
        assert_eq!(bridge.first().last, XboxInput::default());
    }

    #[test]
    fn two_pads_of_one_model_are_two_players_and_each_feels_its_own_vibration() {
        let now = Instant::now();
        let (rest, b) = (XboxInput::default(), XboxInput { buttons: 1 << 13, ..Default::default() });
        let mut bridge = Bridge::<TestPad>::default();
        bridge.sessions.insert("first".into(), game(now, FIRST));
        // The second in the list was connected first; the one in use comes first and is player one.
        for _ in 0..2 { bridge.all(now, &[(8, "two", rest), (4, "one", rest)]); }
        assert_eq!(bridge.devices(), 2);
        assert_eq!(bridge.all(now, &[(8, "two", pressed()), (4, "one", b)]), [Some(pressed()), Some(b), None, None]);
        // The order of the list says nothing any more.
        assert_eq!(bridge.all(now, &[(4, "one", b), (8, "two", rest)]), [Some(rest), Some(b), None, None]);
        bridge.seats[1].device.as_ref().unwrap().feedback.set(Some(VIBRATION));
        let read = || rest;
        let wanted = bridge.tick(now, Some(FIRST), vec![Source { id: 8, key: "two", read }, Source { id: 4, key: "one", read }]);
        assert_eq!(wanted, [(8, [0; 4]), (4, VIBRATION)]);
        // Player one goes off and comes back, connected anew: the same player, and player two never moved.
        assert_eq!(bridge.all(now, &[(4, "one", b)]), [Some(rest), Some(b), None, None]);
        bridge.all(now, &[(4, "one", b), (12, "two", rest)]);
        assert_eq!(bridge.all(now, &[(4, "one", b), (12, "two", pressed())]), [Some(pressed()), Some(b), None, None]);
        bridge.finish("first", now, false);
        assert!(bridge.devices() == 0 && bridge.seats.iter().all(|seat| seat.holder.is_none() && seat.key.is_none()));
    }

    #[test]
    fn two_pads_off_together_come_back_each_as_the_same_player() {
        let now = Instant::now();
        let rest = XboxInput::default();
        let mut bridge = Bridge::<TestPad>::default();
        bridge.sessions.insert("first".into(), game(now, FIRST));
        for _ in 0..2 { bridge.all(now, &[(1, "dualsense", rest), (2, "steam", rest)]); }
        assert_eq!(bridge.all(now, &[(1, "dualsense", rest), (2, "steam", pressed())])[..2], [Some(rest), Some(pressed())]);
        bridge.all(now, &[]);
        // The second is back first, under a new number: it does not take the place of the first.
        bridge.all(now, &[(7, "steam", rest)]);
        assert_eq!(bridge.all(now, &[(7, "steam", pressed())])[..2], [Some(rest), Some(pressed())]);
    }

    #[test]
    fn a_pad_joins_during_the_game_and_a_spare_one_goes_on_for_one_that_went_off() {
        let now = Instant::now();
        let rest = XboxInput::default();
        let mut bridge = playing(now);
        // It has its virtual pad at once, and takes it with the first press, which the game gets.
        assert_eq!(bridge.all(now, &[(1, "pad", rest), (2, "spare", rest)])[..3], [Some(rest), Some(rest), None]);
        assert_eq!(bridge.seats[1].holder, None);
        // The first runs out of charge before the spare was ever used: the spare is player one.
        bridge.all(now, &[(2, "spare", rest)]);
        assert_eq!(bridge.all(now, &[(2, "spare", pressed())])[..2], [Some(pressed()), Some(rest)]);
        // Back again, its place is taken: it plays as the second.
        bridge.all(now, &[(2, "spare", rest), (3, "pad", rest)]);
        assert_eq!(bridge.all(now, &[(2, "spare", rest), (3, "pad", pressed())])[..2], [Some(rest), Some(pressed())]);
        // No more than four, and two pads that tell nothing of themselves are still two.
        let many: Vec<_> = (10..16).map(|id| (id, "", pressed())).collect();
        for _ in 0..6 { bridge.all(now, &many); }
        assert_eq!(bridge.devices(), 4);
    }

    #[test]
    fn distinguishes_input_ownership_from_delivery() {
        assert_eq!(pad_state(false, false, false, false), "waiting for a confirmed renderer");
        assert_eq!(pad_state(true, false, false, false), "no eligible game in front");
        assert_eq!(pad_state(true, true, false, true), "another renderer is in front");
        assert_eq!(pad_state(true, true, true, false), "input active except controls held on return");
        assert_eq!(pad_state(true, true, true, true), "input gate open");
    }

    #[test]
    fn maps_face_dpad_and_axes_and_leaves_home_with_aster() {
        let axes = [1000, i16::MIN, -600, i16::MAX, -15, 32767];
        let input = XboxInput::from_sdl(|button| matches!(button, 0 | 5 | 12 | 14), |axis| axes[axis as usize]);
        assert_eq!(input.buttons, (1 << 12) | (1 << 1) | (1 << 3));
        assert_eq!(input.sticks, [1000, i16::MAX, -600, -32767]);
        assert_eq!(input.triggers, [0, 255]);
        let request = input.request(0x1234);
        assert_eq!(&request[..12], &[28, 0, 0, 0, 2, 0, 0, 0, 0x34, 0x12, 0, 0]);
        assert_eq!(&request[24..], &[0, 255, 0, 0]);
    }
}
