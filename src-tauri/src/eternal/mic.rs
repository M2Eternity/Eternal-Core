//! Core 2.5.0 (his "Add all three", 22 Dec): the controller's mic and the mic mute shortcut.
//!
//! Mic switching: when a DualSense is plugged in by USB and its microphone shows up in Windows, it becomes the default
//! recording device (console, multimedia and communications), and the defaults it replaced are remembered; when it is
//! unplugged, those come back if they still exist. A mic he picks by hand while the DualSense is in wins: Core stops
//! managing until the next plug-in. The sound OUTPUT (render defaults) is never touched. Settings › Audio › "Use the
//! controller's mic when plugged in" (on by default; the page tells Rust through `core_mic_auto`, and nothing is switched
//! before it has).
//!
//! Mic mute: `toggle_mute` (the shortcut over games, from guide.rs) and the `core_mic_mute_toggle` command (Core's page)
//! mute or unmute the default recording device (and the default communications one when it differs), the one every app
//! uses: Windows has no per-app mic level. While muted, a device that becomes the default is muted too; an unmute clears
//! every device Core muted. A mute or unmute made elsewhere (Windows, the Control Center's Microphone menu) is followed.
//! Core's page shows a red "Mic muted" pill under the clock (`core-mic` event); over anything else a small click-through
//! badge window (`core-mic-badge`, index.html?overlay=core-mic) stays on top while muted.
//!
//! Every switch and every mute change is logged under `[core:mic]` (device names only).

use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

pub const BADGE: &str = "core-mic-badge";
const EVENT: &str = "core-mic";

/// What Core's page shows.
#[derive(Serialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MicStatus {
    pub muted: bool,
    /// The default recording device's name (None: no microphone).
    pub device: Option<String>,
    /// The controller's mic is the default because Core made it so.
    pub controller: bool,
}

/// The decisions, kept apart from Windows so they can be tested.
pub mod rules {
    /// The default recording device for each role: console, multimedia, communications.
    pub type Roles = [Option<String>; 3];

    pub fn same(a: Option<&str>, b: Option<&str>) -> bool {
        matches!((a, b), (Some(a), Some(b)) if a.eq_ignore_ascii_case(b))
    }

    #[derive(Clone, Debug, PartialEq, Default)]
    pub enum Switching {
        /// No controller mic, or not managing one.
        #[default]
        Idle,
        /// Core made the controller's mic the default and will put `previous` back when it goes.
        Managing { pad: String, previous: Roles },
        /// He picked another mic while it was in (or Windows refused): leave it until it's unplugged.
        HandsOff { pad: String },
    }

    #[derive(Clone, Debug, PartialEq)]
    pub enum Step {
        Nothing,
        /// Make the controller's mic the default for all three roles.
        Switch { pad: String },
        /// Put these back (a None role is left as Windows has it).
        Restore { roles: Roles },
        /// He picked this one by hand: stop managing.
        LetGo { picked: Option<String> },
        /// The controller left while Core wasn't managing it.
        Forget,
    }

    /// One look at the defaults. `pad`: the controller mic's id when one is in; `defaults`: now; `before`: the defaults
    /// the previous look saw (used when Windows already made the controller's mic the default by itself on plug-in);
    /// `available`: every active recording device; `enabled`: the setting (None until the page has said).
    pub fn switch_step(state: &Switching, pad: Option<&str>, defaults: &Roles, before: &Roles, available: &[String],
        enabled: Option<bool>) -> (Switching, Step) {
        let exists = |id: &Option<String>| id.as_deref().filter(|id| available.iter().any(|a| a.eq_ignore_ascii_case(id))).map(str::to_owned);
        let restore = |previous: &Roles, pad: &str| -> Roles {
            [0, 1, 2].map(|role| exists(&previous[role]).filter(|id| !id.eq_ignore_ascii_case(pad)))
        };
        let is_pad = |role: usize, pad: &str| same(defaults[role].as_deref(), Some(pad));
        match state {
            Switching::Idle => match (pad, enabled) {
                (Some(pad), Some(true)) => {
                    if is_pad(0, pad) && is_pad(2, pad) {
                        // Windows already made it the default: what was there before it came in goes back later.
                        let previous = [0, 1, 2].map(|role| before[role].clone().filter(|id| !id.eq_ignore_ascii_case(pad)));
                        (Switching::Managing { pad: pad.to_owned(), previous }, Step::Nothing)
                    } else {
                        let previous = [0, 1, 2].map(|role| defaults[role].clone().filter(|id| !id.eq_ignore_ascii_case(pad)));
                        (Switching::Managing { pad: pad.to_owned(), previous }, Step::Switch { pad: pad.to_owned() })
                    }
                }
                _ => (Switching::Idle, Step::Nothing),
            },
            Switching::Managing { pad: managed, previous } => {
                if !same(pad, Some(managed.as_str())) {
                    return (Switching::Idle, Step::Restore { roles: restore(previous, managed) });
                }
                if enabled == Some(false) {
                    return (Switching::Idle, Step::Restore { roles: restore(previous, managed) });
                }
                if !(is_pad(0, managed) && is_pad(2, managed)) {
                    let picked = if is_pad(0, managed) { defaults[2].clone() } else { defaults[0].clone() };
                    return (Switching::HandsOff { pad: managed.clone() }, Step::LetGo { picked });
                }
                (state.clone(), Step::Nothing)
            }
            Switching::HandsOff { pad: left } => {
                if same(pad, Some(left.as_str())) { (state.clone(), Step::Nothing) } else { (Switching::Idle, Step::Forget) }
            }
        }
    }

    #[derive(Clone, Copy, Debug, PartialEq)]
    pub enum MuteStep {
        Nothing,
        /// Core's mute is on and a new device became the default: mute it too.
        MuteNew,
        /// Someone else muted or unmuted the default: follow.
        Adopt(bool),
    }

    /// One look at the mute. `muted`: Core's state; `last_default`: the default the previous look saw.
    pub fn mute_step(muted: bool, last_default: Option<&str>, default: Option<&str>, default_muted: Option<bool>) -> MuteStep {
        let Some(default) = default else { return MuteStep::Nothing };
        match (muted, default_muted) {
            (true, Some(false)) if !same(last_default, Some(default)) => MuteStep::MuteNew,
            (true, Some(false)) => MuteStep::Adopt(false),
            (false, Some(true)) => MuteStep::Adopt(true),
            _ => MuteStep::Nothing,
        }
    }

    /// The USB vendor and product in a device id ("…USB#VID_054C&PID_0CE6&MI_00#…", any case).
    pub fn usb_ids(text: &str) -> Option<(u16, u16)> {
        let lower = text.to_ascii_lowercase();
        let hex = |key: &str| -> Option<u16> {
            let at = lower.find(key)? + key.len();
            let digits = lower.get(at..at + 4)?;
            u16::from_str_radix(digits, 16).ok()
        };
        Some((hex("vid_")?, hex("pid_")?))
    }

    /// Whether a recording device is a DualSense's own mic: by the USB ids of the adapter behind it when Windows gives
    /// them, by its name otherwise ("DualSense", or Sony's "Wireless Controller").
    pub fn controller_mic(name: &str, adapter: Option<&str>, is_dualsense: impl Fn(u16, u16) -> bool) -> bool {
        if let Some((vendor, product)) = adapter.and_then(usb_ids) { return is_dualsense(vendor, product); }
        let lower = name.to_ascii_lowercase();
        lower.contains("dualsense") || lower.contains("wireless controller")
    }
}

use rules::{MuteStep, Roles, Step, Switching};

#[derive(Default)]
struct State {
    switching: Switching,
    /// The defaults the last look saw.
    before: Roles,
    /// The setting; None until the page has said.
    enabled: Option<bool>,
    muted: bool,
    /// Every device Core muted, unmuted again on unmute.
    muted_ids: Vec<String>,
    status: MicStatus,
}

static STATE: Mutex<Option<State>> = Mutex::new(None);
static STARTED: AtomicBool = AtomicBool::new(false);
static BADGE_SHOWN: AtomicBool = AtomicBool::new(false);
static BADGE_TURN: AtomicU64 = AtomicU64::new(0);

fn with_state<T>(work: impl FnOnce(&mut State) -> T) -> T {
    let mut guard = STATE.lock().unwrap_or_else(|poison| poison.into_inner());
    work(guard.get_or_insert_with(State::default))
}

fn publish(app: &AppHandle, state: &mut State, status: MicStatus) {
    if state.status != status {
        state.status = status.clone();
        let _ = app.emit(EVENT, status);
    }
}

/// Starts the watcher (once): a look at the recording devices every 2 s, at the window in front every 0.5 s while muted.
pub fn start(app: &AppHandle) {
    if STARTED.swap(true, Ordering::SeqCst) { return; }
    let app = app.clone();
    let _ = std::thread::Builder::new().name("Core mic".into()).spawn(move || {
        #[cfg(windows)]
        let _com = platform::Com::join();
        let mut tick: u64 = 0;
        loop {
            if tick % 4 == 0 { look(&app); }
            let muted = with_state(|state| state.muted);
            badge(&app, muted && platform::other_window_in_front());
            tick = tick.wrapping_add(1);
            std::thread::sleep(Duration::from_millis(500));
        }
    });
}

/// The setting (Settings › Audio › "Use the controller's mic when plugged in").
pub fn set_auto(on: bool) {
    let changed = with_state(|state| { let changed = state.enabled != Some(on); state.enabled = Some(on); changed });
    if changed { crate::log::info(&format!("[core:mic] use the controller's mic when plugged in: {}", if on { "on" } else { "off" })); }
}

pub fn status() -> MicStatus { with_state(|state| state.status.clone()) }

fn look(app: &AppHandle) {
    let Some(seen) = platform::snapshot() else { return };
    with_state(|state| {
        let pad = seen.pad.as_ref().map(|(id, _)| id.as_str());
        let (next, step) = rules::switch_step(&state.switching, pad, &seen.defaults, &state.before, &seen.available, state.enabled);
        state.switching = next;
        let mut defaults = seen.defaults.clone();
        match step {
            Step::Nothing => {}
            Step::Switch { pad } => {
                let was = seen.name_of(seen.defaults[0].as_deref());
                let name = seen.name_of(Some(&pad));
                match platform::set_default(&pad, &[0, 1, 2]) {
                    Ok(()) => {
                        crate::log::info(&format!("[core:mic] {name} plugged in: it's the default recording device now (was {was}); sound output untouched"));
                        defaults = [Some(pad.clone()), Some(pad.clone()), Some(pad.clone())];
                    }
                    Err(error) => {
                        crate::log::warn(&format!("[core:mic] {name} plugged in, but Windows refused to make it the default ({error}); leaving it"));
                        state.switching = Switching::HandsOff { pad };
                    }
                }
            }
            Step::Restore { roles } => {
                let mut back = Vec::new();
                for (role, id) in roles.iter().enumerate() {
                    let Some(id) = id else { continue };
                    if platform::set_default(id, &[role]).is_ok() { defaults[role] = Some(id.clone()); back.push(seen.name_of(Some(id))); }
                }
                back.dedup();
                crate::log::info(&format!("[core:mic] the controller's mic {}: {}", if pad.is_some() { "is no longer managed" } else { "was unplugged" },
                    if back.is_empty() { "nothing to put back, Windows' own default stays".to_owned() } else { format!("back to {}", back.join(" and ")) }));
            }
            Step::LetGo { picked } => crate::log::info(&format!("[core:mic] {} was picked by hand while the controller was in; leaving it until the controller is plugged in again",
                seen.name_of(picked.as_deref()))),
            Step::Forget => crate::log::info("[core:mic] the controller's mic was unplugged (it wasn't Core's choice, nothing to put back)"),
        }
        // The mute follows the default device.
        let default = defaults[0].clone();
        let default_muted = if default == seen.defaults[0] { seen.default_muted } else { platform::is_muted(default.as_deref()) };
        match rules::mute_step(state.muted, state.before[0].as_deref(), default.as_deref(), default_muted) {
            MuteStep::Nothing => {}
            MuteStep::MuteNew => {
                for id in unique(&[default.clone(), defaults[2].clone()]) {
                    if platform::set_mute(&id, true).is_ok() && !state.muted_ids.iter().any(|known| known.eq_ignore_ascii_case(&id)) {
                        state.muted_ids.push(id.clone());
                    }
                }
                crate::log::info(&format!("[core:mic] the default mic changed to {} while muted: muted it too", seen.name_of(default.as_deref())));
            }
            MuteStep::Adopt(muted) => {
                state.muted = muted;
                if muted { state.muted_ids = default.iter().cloned().collect(); } else { state.muted_ids.clear(); }
                crate::log::info(&format!("[core:mic] {} was {} outside Core; following it", seen.name_of(default.as_deref()), if muted { "muted" } else { "unmuted" }));
            }
        }
        state.before = defaults.clone();
        let status = MicStatus {
            muted: state.muted && default.is_some(),
            device: default.as_deref().map(|id| seen.name_of(Some(id))),
            controller: matches!(&state.switching, Switching::Managing { pad, .. } if rules::same(default.as_deref(), Some(pad.as_str()))),
        };
        publish(app, state, status);
    });
}

fn unique(ids: &[Option<String>]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for id in ids.iter().flatten() {
        if !out.iter().any(|known| known.eq_ignore_ascii_case(id)) { out.push(id.clone()); }
    }
    out
}

/// Mutes or unmutes the default recording device; the answer is the new state.
fn toggle_now(app: &AppHandle) -> Result<MicStatus, String> {
    #[cfg(windows)]
    let _com = platform::Com::join();
    let seen = platform::snapshot().ok_or("The microphone isn't available")?;
    let default = seen.defaults[0].clone().ok_or("There's no microphone")?;
    with_state(|state| {
        if state.muted {
            let mut ids = unique(&[Some(default.clone()), seen.defaults[2].clone()]);
            for id in &state.muted_ids { if !ids.iter().any(|known| known.eq_ignore_ascii_case(id)) { ids.push(id.clone()); } }
            for id in ids.iter().filter(|id| seen.available.iter().any(|a| a.eq_ignore_ascii_case(id))) { let _ = platform::set_mute(id, false); }
            state.muted = false;
            state.muted_ids.clear();
            crate::log::info(&format!("[core:mic] unmuted {}", seen.name_of(Some(&default))));
        } else {
            platform::set_mute(&default, true).map_err(|_| "Couldn't mute the microphone".to_owned())?;
            state.muted_ids = vec![default.clone()];
            if let Some(comms) = seen.defaults[2].clone().filter(|id| !id.eq_ignore_ascii_case(&default)) {
                if platform::set_mute(&comms, true).is_ok() { state.muted_ids.push(comms); }
            }
            state.muted = true;
            crate::log::info(&format!("[core:mic] muted {}", seen.name_of(Some(&default))));
        }
        state.before = seen.defaults.clone();
        let status = MicStatus { muted: state.muted, device: Some(seen.name_of(Some(&default))), controller: state.status.controller };
        publish(app, state, status.clone());
        Ok(status)
    })
}

/// The mic mute shortcut: mutes or unmutes the default recording device. Returns at once; the work runs on its own
/// thread (the controls worker calls this from guide.rs over games).
pub fn toggle_mute(app: &AppHandle) {
    let app = app.clone();
    let _ = std::thread::Builder::new().name("Core mic mute".into()).spawn(move || {
        if let Err(error) = toggle_now(&app) { crate::log::warn(&format!("[core:mic] mute shortcut: {error}")); }
        let muted = with_state(|state| state.muted);
        badge(&app, muted && platform::other_window_in_front());
    });
}

/// Core's page: the mute shortcut, and the mic's state.
#[tauri::command]
pub async fn core_mic_mute_toggle(app: AppHandle) -> Result<MicStatus, String> {
    let handle = app.clone();
    let status = tauri::async_runtime::spawn_blocking(move || toggle_now(&handle)).await.map_err(|_| "Couldn't change the microphone".to_owned())??;
    Ok(status)
}

#[tauri::command]
pub fn core_mic_state() -> MicStatus { status() }

#[tauri::command]
pub fn core_mic_auto(on: bool) { set_auto(on); }

/// The badge over games: shown while muted and another program's window is in front.
fn badge(app: &AppHandle, show: bool) {
    if BADGE_SHOWN.load(Ordering::Relaxed) == show { return; }
    BADGE_SHOWN.store(show, Ordering::Relaxed);
    let turn = BADGE_TURN.fetch_add(1, Ordering::Relaxed) + 1;
    platform::badge(app, show, turn);
}

#[cfg(windows)]
mod platform {
    use super::rules::{self, Roles};
    use super::{BADGE, BADGE_TURN};
    use std::ffi::c_void;
    use std::ptr::null;
    use std::sync::atomic::Ordering;
    use tauri::{AppHandle, Manager};
    use windows::core::{GUID, HRESULT, IUnknown, IUnknown_Vtbl, Interface, PCWSTR, PWSTR};
    use windows::Win32::Foundation::PROPERTYKEY;
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{eCapture, eCommunications, eConsole, eMultimedia, ERole, IDeviceTopology, IMMDevice,
        IMMDeviceEnumerator, IPart, MMDeviceEnumerator, DEVICE_STATE_ACTIVE};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
        COINIT_MULTITHREADED, STGM_READ};
    use windows::Win32::System::Com::StructuredStorage::{PropVariantClear, PropVariantToStringAlloc};

    const ROLES: [ERole; 3] = [eConsole, eMultimedia, eCommunications];
    const FRIENDLY_NAME: PROPERTYKEY = PROPERTYKEY { fmtid: GUID::from_u128(0xa45c254e_df1c_4efd_8020_67d146a850e0), pid: 14 };
    const POLICY_CLASS: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

    pub struct Com(bool);
    impl Com {
        pub fn join() -> Self { Self(unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok()) }
    }
    impl Drop for Com {
        fn drop(&mut self) { if self.0 { unsafe { CoUninitialize() }; } }
    }

    // Windows' PolicyConfig, as audio_devices.rs uses it, for one role at a time (the defaults he had can differ by role).
    #[repr(C)]
    struct PolicyVtable {
        base: IUnknown_Vtbl,
        unused: [usize; 10],
        set_default_endpoint: unsafe extern "system" fn(*mut c_void, PCWSTR, ERole) -> HRESULT,
    }
    #[repr(transparent)]
    #[derive(Clone)]
    struct PolicyConfig(IUnknown);
    unsafe impl Interface for PolicyConfig {
        type Vtable = PolicyVtable;
        const IID: GUID = GUID::from_u128(0xf8679f50_850a_41cf_9c72_430f290290c8);
    }

    pub struct Snapshot {
        /// The controller's mic (id, name), when one is in.
        pub pad: Option<(String, String)>,
        pub defaults: Roles,
        pub default_muted: Option<bool>,
        pub available: Vec<String>,
        names: Vec<(String, String)>,
    }

    impl Snapshot {
        pub fn name_of(&self, id: Option<&str>) -> String {
            let Some(id) = id else { return "no microphone".into() };
            self.names.iter().find(|(known, _)| known.eq_ignore_ascii_case(id)).map(|(_, name)| name.clone())
                .unwrap_or_else(|| "a microphone that's gone".into())
        }
    }

    fn take_string(value: PWSTR) -> Option<String> {
        if value.is_null() { return None; }
        unsafe {
            let text = value.to_string().ok();
            CoTaskMemFree(Some(value.0.cast()));
            text.filter(|text| !text.trim().is_empty())
        }
    }

    fn device_id(device: &IMMDevice) -> Option<String> { take_string(unsafe { device.GetId().ok()? }) }

    fn name(device: &IMMDevice) -> Option<String> {
        unsafe {
            let store = device.OpenPropertyStore(STGM_READ).ok()?;
            let mut property = store.GetValue(&FRIENDLY_NAME).ok()?;
            let value = PropVariantToStringAlloc(&property).ok().and_then(take_string);
            let _ = PropVariantClear(&mut property);
            value
        }
    }

    /// The id of the adapter behind an endpoint (the USB device's interface: "…usb#vid_054c&pid_0ce6…").
    fn adapter(device: &IMMDevice) -> Option<String> {
        unsafe {
            let topology: IDeviceTopology = device.Activate(CLSCTX_ALL, None).ok()?;
            let connector = topology.GetConnector(0).ok()?;
            let other = connector.GetConnectedTo().ok()?;
            let part: IPart = other.cast().ok()?;
            let owner = part.GetTopologyObject().ok()?;
            take_string(owner.GetDeviceId().ok()?)
        }
    }

    fn muted(device: &IMMDevice) -> Option<bool> {
        unsafe {
            let volume: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None).ok()?;
            Some(volume.GetMute().ok()?.as_bool())
        }
    }

    fn enumerator() -> Option<IMMDeviceEnumerator> { unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }.ok() }

    fn device(list: &IMMDeviceEnumerator, id: &str) -> Option<IMMDevice> {
        if id.is_empty() || id.len() > 1024 || id.contains('\0') { return None; }
        let wide: Vec<u16> = id.encode_utf16().chain([0]).collect();
        unsafe { list.GetDevice(PCWSTR(wide.as_ptr())) }.ok()
    }

    pub fn snapshot() -> Option<Snapshot> {
        let _com = Com::join();
        let list = enumerator()?;
        let mut names = Vec::new();
        let mut pad = None;
        unsafe {
            let collection = list.EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE).ok()?;
            for index in 0..collection.GetCount().unwrap_or(0) {
                let Ok(item) = collection.Item(index) else { continue };
                let Some(id) = device_id(&item) else { continue };
                let label = name(&item).unwrap_or_else(|| "a microphone".into());
                if pad.is_none() && rules::controller_mic(&label, adapter(&item).as_deref(),
                    |vendor, product| crate::eternal::pads::identify(vendor, product, "").kind == "dualsense") {
                    pad = Some((id.clone(), label.clone()));
                }
                names.push((id, label));
            }
        }
        let defaults: Roles = ROLES.map(|role| unsafe { list.GetDefaultAudioEndpoint(eCapture, role) }.ok().and_then(|device| device_id(&device)));
        let default_muted = unsafe { list.GetDefaultAudioEndpoint(eCapture, eConsole) }.ok().and_then(|device| muted(&device));
        let available = names.iter().map(|(id, _)| id.clone()).collect();
        Some(Snapshot { pad, defaults, default_muted, available, names })
    }

    pub fn is_muted(id: Option<&str>) -> Option<bool> {
        let _com = Com::join();
        let list = enumerator()?;
        muted(&device(&list, id?)?)
    }

    /// Makes `id` the default recording device for the given roles (0 console, 1 multimedia, 2 communications).
    pub fn set_default(id: &str, roles: &[usize]) -> Result<(), String> {
        let _com = Com::join();
        let list = enumerator().ok_or("no audio devices")?;
        device(&list, id).ok_or("the device is gone")?;
        let policy: PolicyConfig = unsafe { CoCreateInstance(&POLICY_CLASS, None, CLSCTX_ALL) }.map_err(|_| "no policy interface".to_owned())?;
        let wide: Vec<u16> = id.encode_utf16().chain([0]).collect();
        for role in roles {
            let Some(role) = ROLES.get(*role) else { continue };
            unsafe { (policy.vtable().set_default_endpoint)(policy.as_raw(), PCWSTR(wide.as_ptr()), *role).ok() }
                .map_err(|error| format!("{:#010x}", error.code().0 as u32))?;
        }
        Ok(())
    }

    pub fn set_mute(id: &str, on: bool) -> Result<(), String> {
        let _com = Com::join();
        let list = enumerator().ok_or("no audio devices")?;
        let target = device(&list, id).ok_or("the device is gone")?;
        unsafe {
            let volume: IAudioEndpointVolume = target.Activate(CLSCTX_ALL, None).map_err(|_| "no volume control".to_owned())?;
            volume.SetMute(on, null()).map_err(|error| format!("{:#010x}", error.code().0 as u32))
        }
    }

    /// Another program's window is in front (a game, the desktop's apps): not one of Core's.
    pub fn other_window_in_front() -> bool {
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};
        let hwnd = unsafe { GetForegroundWindow() };
        if hwnd.is_null() { return false; }
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
        pid != 0 && pid != std::process::id()
    }

    /// Shows or hides the badge: a small, see-through, click-through window that never takes focus, top centre of the
    /// screen the front window is on (64 × 64 at 1080p, scaled to the screen).
    pub fn badge(app: &AppHandle, show: bool, turn: u64) {
        use tauri::{WebviewUrl, WebviewWindowBuilder};
        use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE,
            HWND_TOPMOST, SWP_NOACTIVATE, SWP_SHOWWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT};
        let bounds = show.then(|| unsafe {
            let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..MONITORINFO::default() };
            (GetMonitorInfoW(MonitorFromWindow(GetForegroundWindow(), MONITOR_DEFAULTTONEAREST), &mut info) != 0).then_some(info.rcMonitor)
        }).flatten();
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            if BADGE_TURN.load(Ordering::Relaxed) != turn { return; }
            let Some(bounds) = bounds else {
                if let Some(window) = handle.get_webview_window(BADGE) { let _ = window.hide(); }
                if !show { crate::log::info("[core:mic] badge over games: hidden"); }
                return;
            };
            let (width, height) = (bounds.right - bounds.left, bounds.bottom - bounds.top);
            if width <= 0 || height <= 0 { return; }
            let scale = f64::from(height) / 1080.0;
            let size = (64.0 * scale).round() as i32;
            let (x, y) = (bounds.left + (width - size) / 2, bounds.top + (20.0 * scale).round() as i32);
            let window = handle.get_webview_window(BADGE).or_else(|| {
                let mut builder = WebviewWindowBuilder::new(&handle, BADGE, WebviewUrl::App("index.html?overlay=core-mic".into()))
                    .title("Core").visible(false).focused(false).focusable(false).decorations(false)
                    .transparent(true).resizable(false).skip_taskbar(true).shadow(false)
                    .data_directory(crate::paths::get().main_webview().to_path_buf());
                // Windows sharing a WebView2 profile need the same browser options (app_hints.rs, perf_overlay.rs).
                if let Some(args) = handle.config().app.windows.iter().find(|window| window.label == "main")
                    .and_then(|window| window.additional_browser_args.as_deref()) {
                    builder = builder.additional_browser_args(args);
                }
                builder.build().map_err(|error| crate::log::warn(&format!("[core:mic] badge window unavailable ({error})"))).ok()
            });
            let Some(window) = window else { return };
            let _ = window.set_ignore_cursor_events(true);
            let placed = window.hwnd().is_ok_and(|hwnd| unsafe {
                let style = GetWindowLongPtrW(hwnd.0, GWL_EXSTYLE);
                SetWindowLongPtrW(hwnd.0, GWL_EXSTYLE, style | (WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT) as isize);
                SetWindowPos(hwnd.0, HWND_TOPMOST, x, y, size, size, SWP_NOACTIVATE | SWP_SHOWWINDOW) != 0
            });
            if placed { crate::log::info("[core:mic] badge over games: shown"); }
        });
    }
}

#[cfg(not(windows))]
mod platform {
    use super::rules::Roles;
    use tauri::AppHandle;
    pub struct Snapshot { pub pad: Option<(String, String)>, pub defaults: Roles, pub default_muted: Option<bool>, pub available: Vec<String> }
    impl Snapshot { pub fn name_of(&self, _: Option<&str>) -> String { String::new() } }
    pub fn snapshot() -> Option<Snapshot> { None }
    pub fn is_muted(_: Option<&str>) -> Option<bool> { None }
    pub fn set_default(_: &str, _: &[usize]) -> Result<(), String> { Err("not on this system".into()) }
    pub fn set_mute(_: &str, _: bool) -> Result<(), String> { Err("not on this system".into()) }
    pub fn other_window_in_front() -> bool { false }
    pub fn badge(_: &AppHandle, _: bool, _: u64) {}
}

#[cfg(test)]
mod tests {
    use super::rules::*;

    fn roles(a: &str, b: &str, c: &str) -> Roles { [Some(a.into()), Some(b.into()), Some(c.into())] }
    fn all(list: &[&str]) -> Vec<String> { list.iter().map(|id| id.to_string()).collect() }

    #[test]
    fn plug_in_switches_and_remembers() {
        let (state, step) = switch_step(&Switching::Idle, Some("ds"), &roles("usb", "usb", "headset"), &roles("usb", "usb", "headset"),
            &all(&["usb", "headset", "ds"]), Some(true));
        assert_eq!(step, Step::Switch { pad: "ds".into() });
        assert_eq!(state, Switching::Managing { pad: "ds".into(), previous: roles("usb", "usb", "headset") });
    }

    #[test]
    fn nothing_before_the_page_says_or_when_off() {
        let none = switch_step(&Switching::Idle, Some("ds"), &roles("usb", "usb", "usb"), &roles("usb", "usb", "usb"), &all(&["usb", "ds"]), None);
        assert_eq!(none, (Switching::Idle, Step::Nothing));
        let off = switch_step(&Switching::Idle, Some("ds"), &roles("usb", "usb", "usb"), &roles("usb", "usb", "usb"), &all(&["usb", "ds"]), Some(false));
        assert_eq!(off, (Switching::Idle, Step::Nothing));
    }

    #[test]
    fn windows_already_chose_it_keeps_what_was_before() {
        let (state, step) = switch_step(&Switching::Idle, Some("DS"), &roles("ds", "ds", "ds"), &roles("usb", "usb", "usb"),
            &all(&["usb", "ds"]), Some(true));
        assert_eq!(step, Step::Nothing);
        assert_eq!(state, Switching::Managing { pad: "DS".into(), previous: roles("usb", "usb", "usb") });
    }

    #[test]
    fn unplug_puts_back_what_still_exists() {
        let managing = Switching::Managing { pad: "ds".into(), previous: roles("usb", "usb", "headset") };
        let (state, step) = switch_step(&managing, None, &roles("usb", "usb", "usb"), &roles("ds", "ds", "ds"), &all(&["usb"]), Some(true));
        assert_eq!(state, Switching::Idle);
        assert_eq!(step, Step::Restore { roles: [Some("usb".into()), Some("usb".into()), None] });
    }

    #[test]
    fn his_own_pick_wins_until_the_next_plug_in() {
        let managing = Switching::Managing { pad: "ds".into(), previous: roles("usb", "usb", "usb") };
        let (state, step) = switch_step(&managing, Some("ds"), &roles("headset", "headset", "ds"), &roles("ds", "ds", "ds"),
            &all(&["usb", "headset", "ds"]), Some(true));
        assert_eq!(state, Switching::HandsOff { pad: "ds".into() });
        assert_eq!(step, Step::LetGo { picked: Some("headset".into()) });
        // Still in: left alone, even though it isn't the default.
        let (state, step) = switch_step(&state, Some("ds"), &roles("headset", "headset", "headset"), &roles("headset", "headset", "headset"),
            &all(&["usb", "headset", "ds"]), Some(true));
        assert_eq!((state.clone(), step), (Switching::HandsOff { pad: "ds".into() }, Step::Nothing));
        // Unplugged: nothing put back (his pick stays), then the next plug-in switches again.
        let (state, step) = switch_step(&state, None, &roles("headset", "headset", "headset"), &roles("headset", "headset", "headset"),
            &all(&["usb", "headset"]), Some(true));
        assert_eq!((state.clone(), step), (Switching::Idle, Step::Forget));
        let (_, step) = switch_step(&state, Some("ds"), &roles("headset", "headset", "headset"), &roles("headset", "headset", "headset"),
            &all(&["usb", "headset", "ds"]), Some(true));
        assert_eq!(step, Step::Switch { pad: "ds".into() });
    }

    #[test]
    fn turning_it_off_puts_back() {
        let managing = Switching::Managing { pad: "ds".into(), previous: roles("usb", "usb", "usb") };
        let (state, step) = switch_step(&managing, Some("ds"), &roles("ds", "ds", "ds"), &roles("ds", "ds", "ds"), &all(&["usb", "ds"]), Some(false));
        assert_eq!(state, Switching::Idle);
        assert_eq!(step, Step::Restore { roles: roles("usb", "usb", "usb") });
    }

    #[test]
    fn mute_follows_the_default() {
        // Muted, and a new default arrives unmuted: mute it too.
        assert_eq!(mute_step(true, Some("usb"), Some("ds"), Some(false)), MuteStep::MuteNew);
        // Muted, same device, someone unmuted it outside Core: follow.
        assert_eq!(mute_step(true, Some("usb"), Some("usb"), Some(false)), MuteStep::Adopt(false));
        // Not muted, the default is muted (Windows, the Control Center): follow.
        assert_eq!(mute_step(false, Some("usb"), Some("usb"), Some(true)), MuteStep::Adopt(true));
        assert_eq!(mute_step(true, Some("usb"), Some("usb"), Some(true)), MuteStep::Nothing);
        assert_eq!(mute_step(false, Some("usb"), Some("usb"), Some(false)), MuteStep::Nothing);
        assert_eq!(mute_step(true, Some("usb"), None, None), MuteStep::Nothing);
    }

    #[test]
    fn which_mic_is_the_controllers() {
        let sony = |vendor: u16, product: u16| vendor == 0x054c && matches!(product, 0x0ce6 | 0x0df2);
        assert_eq!(usb_ids(r"{2}.\\?\usb#vid_054c&pid_0ce6&mi_00#8&2f1a#{6994ad04}\wavein"), Some((0x054c, 0x0ce6)));
        assert_eq!(usb_ids(r"USB\VID_054C&PID_0DF2&MI_00"), Some((0x054c, 0x0df2)));
        assert_eq!(usb_ids("HDAUDIO\\FUNC_01"), None);
        assert!(controller_mic("Headset Microphone (Wireless Controller)", Some(r"\\?\usb#vid_054c&pid_0ce6&mi_00#x"), sony));
        // A DualShock 4 says "Wireless Controller" too: its ids decide.
        assert!(!controller_mic("Headset Microphone (Wireless Controller)", Some(r"\\?\usb#vid_054c&pid_09cc&mi_00#x"), sony));
        // Without ids, the name.
        assert!(controller_mic("Microphone (DualSense Wireless Controller)", None, sony));
        assert!(!controller_mic("Microphone (USB Audio Device)", None, sony));
        assert!(!controller_mic("Microphone (Realtek Audio)", Some(r"{2}.\\?\hdaudio#func_01&ven_10ec"), sony));
    }
}
