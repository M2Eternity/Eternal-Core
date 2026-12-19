//! The installed Radeon driver, and AMD Software to update it. Core never downloads or installs
//! drivers. AMD publishes no API for its latest driver, so Core doesn't guess one: it shows the
//! installed version and opens AMD Software, which checks for updates itself.

use serde::Serialize;

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Driver {
    /// The card, as the driver names it (e.g. "AMD Radeon RX 7900 XTX").
    pub name: String,
    /// AMD Software's own version (e.g. "24.12.1"), when the driver records it.
    pub version: Option<String>,
    /// Windows' driver version (e.g. "32.0.12033.1030").
    pub driver_version: Option<String>,
    /// AMD Software is installed, so it can be opened.
    pub software: bool,
}

/// AMD Software: Adrenalin Edition's program, in its usual places.
fn software_path() -> Option<std::path::PathBuf> {
    let program_files = std::env::var_os("ProgramFiles").map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::path::PathBuf::from(r"C:\Program Files"));
    Some(program_files.join(r"AMD\CNext\CNext\RadeonSoftware.exe")).filter(|path| path.is_file())
}

#[cfg(windows)]
pub fn installed() -> Option<Driver> {
    use winreg::{enums::{HKEY_LOCAL_MACHINE, KEY_READ}, RegKey};
    // The display adapter class: one numbered subkey per installed adapter driver.
    let class = RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey_with_flags(r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}", KEY_READ).ok()?;
    let software = software_path().is_some();
    class.enum_keys().flatten().filter(|name| name.len() == 4 && name.bytes().all(|b| b.is_ascii_digit())).find_map(|name| {
        let key = class.open_subkey_with_flags(&name, KEY_READ).ok()?;
        let provider: String = key.get_value("ProviderName").ok()?;
        if !provider.to_ascii_lowercase().contains("advanced micro devices") { return None; }
        let read = |value: &str| key.get_value::<String, _>(value).ok().map(|text| text.trim().to_string()).filter(|text| !text.is_empty());
        Some(Driver {
            name: read("DriverDesc").unwrap_or_else(|| "AMD Radeon".into()),
            version: read("RadeonSoftwareVersion"),
            driver_version: read("DriverVersion"),
            software,
        })
    })
}
#[cfg(not(windows))]
pub fn installed() -> Option<Driver> { None }

/// Opens AMD Software (it offers the update itself, on its Home page).
pub fn open_software() -> Result<(), String> {
    let exe = software_path().ok_or("AMD Software isn't installed")?;
    std::process::Command::new(exe).spawn().map(|_| ()).map_err(|error| format!("Couldn't open AMD Software: {error}"))
}
