//! Steam Controller: Windows only sees it as a game controller through Steam Input, so while Steam
//! is closed the pad does nothing in Core. Core looks for Valve's controller on USB or its dongle and,
//! when Steam isn't running, the frontend offers a one-line prompt to start Steam (in the background).

/// Valve's Steam Controller product ids. The 2015 controller: wired, wireless dongle, Bluetooth.
/// The 2026 controller, from SDL's list (src/joystick/usb_ids.h, "Triton"): wired 0x1302,
/// Bluetooth 0x1303, and its dongles 0x1304 and 0x1305. Steam Input's virtual pad (0x11ff) and
/// Valve's headsets and base stations are left out.
#[cfg(any(windows, test))]
const CONTROLLER_PRODUCTS: [u32; 7] = [0x1102, 0x1142, 0x1106, 0x1302, 0x1303, 0x1304, 0x1305];
#[cfg(any(windows, test))]
const VALVE: u32 = 0x28de;

#[cfg(any(windows, test))]
fn is_steam_controller(vendor: u32, product: u32) -> bool {
    vendor == VALVE && CONTROLLER_PRODUCTS.contains(&product)
}

/// Core 1.4.0, for the controller list (devices.rs): a Valve controller by its HID ids.
#[cfg(any(windows, test))]
pub(crate) fn is_valve_controller(vendor: u16, product: u16) -> bool { is_steam_controller(u32::from(vendor), u32::from(product)) }

/// Its name in the list: the 2026 controller ("Triton") or the original.
#[cfg(any(windows, test))]
pub(crate) fn name(product: u16) -> &'static str {
    if matches!(product, 0x1302..=0x1305) { "Steam Controller (2026)" } else { "Steam Controller" }
}

/// How it's connected, as the list says it: its wireless puck or dongle, Bluetooth, or a cable.
#[cfg(any(windows, test))]
pub(crate) fn connection(product: u16, bluetooth: bool) -> &'static str {
    if bluetooth || matches!(product, 0x1303 | 0x1106) { "bluetooth" } else if matches!(product, 0x1304 | 0x1305 | 0x1142) { "wireless" } else { "wired" }
}

/// Whether a Steam Controller is plugged in or paired (its HID interface is present).
#[cfg(windows)]
pub fn present() -> bool {
    use windows_sys::Win32::UI::Input::{GetRawInputDeviceInfoW, GetRawInputDeviceList, RAWINPUTDEVICELIST, RIDI_DEVICEINFO, RID_DEVICE_INFO, RIM_TYPEHID};
    let size = std::mem::size_of::<RAWINPUTDEVICELIST>() as u32;
    let mut count = 0;
    unsafe {
        if GetRawInputDeviceList(std::ptr::null_mut(), &mut count, size) == u32::MAX || count == 0 { return false; }
        let mut devices = vec![RAWINPUTDEVICELIST::default(); count as usize];
        let found = GetRawInputDeviceList(devices.as_mut_ptr(), &mut count, size);
        if found == u32::MAX { return false; }
        devices.iter().take(found as usize).filter(|dev| dev.dwType == RIM_TYPEHID).any(|dev| {
            let mut bytes = std::mem::size_of::<RID_DEVICE_INFO>() as u32;
            let mut info = RID_DEVICE_INFO { cbSize: bytes, ..Default::default() };
            if GetRawInputDeviceInfoW(dev.hDevice, RIDI_DEVICEINFO, (&mut info as *mut RID_DEVICE_INFO).cast(), &mut bytes) == u32::MAX { return false; }
            let hid = info.Anonymous.hid;
            is_steam_controller(hid.dwVendorId, hid.dwProductId)
        })
    }
}
#[cfg(not(windows))]
pub fn present() -> bool { false }

/// Steam's state for the prompt: a controller is there, and whether Steam runs.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ControllerState { pub present: bool, pub steam_running: bool }

pub fn state() -> ControllerState {
    let present = present();
    let steam_running = present && {
        let mut sys = sysinfo::System::new();
        crate::steam_install::steam_running(&mut sys)
    };
    ControllerState { present, steam_running }
}

/// Starts Steam in the background (`-silent`), as Aster does before launching a game.
pub fn start_steam() -> Result<(), String> {
    let client = crate::library::steam::steam_client().ok_or("Steam isn't installed")?;
    std::process::Command::new(client).arg("-silent").spawn().map(|_| ()).map_err(|error| format!("Couldn't start Steam: {error}"))
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_the_controller_counts() {
        assert!(super::is_steam_controller(0x28de, 0x1142));
        assert!(super::is_steam_controller(0x28de, 0x1302));
        assert!(!super::is_steam_controller(0x28de, 0x11ff));
        assert!(!super::is_steam_controller(0x045e, 0x1142));
    }
}
