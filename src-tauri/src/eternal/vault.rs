//! Core's secrets (the IsThereAnyDeal and gg.deals keys, the RomM sign-in, Live TV's addresses) in the Windows Credential Manager,
//! under "Core/<name>" for the signed-in Windows user. Never written to Core's settings, the repo or
//! the log. The frontend can set or clear a secret and ask whether one is set; it never reads one back.

/// The secrets Core keeps. Anything else is refused.
/// Core 1.2.0 adds Live TV's channel list and guide addresses (they often carry the provider's login);
/// Core 1.3.0 the gg.deals key, typed in Settings › Accounts next to IsThereAnyDeal's.
/// Core 1.4.0 adds Vibepollo's login (Settings › Streaming), for the host's own page on this PC.
pub const NAMES: [&str; 8] = ["itad-key", "romm-username", "romm-password", "livetv-playlist", "livetv-guide", "ggdeals-key",
    "vibepollo-username", "vibepollo-password"];

fn target(name: &str) -> Result<String, String> {
    if NAMES.contains(&name) { Ok(format!("Core/{name}")) } else { Err("Unknown secret".into()) }
}

#[cfg(windows)]
fn wide(text: &str) -> Vec<u16> { text.encode_utf16().chain(std::iter::once(0)).collect() }

#[cfg(windows)]
pub fn get(name: &str) -> Option<String> {
    use windows_sys::Win32::Security::Credentials::{CredFree, CredReadW, CREDENTIALW, CRED_TYPE_GENERIC};
    let target = wide(&target(name).ok()?);
    let mut found: *mut CREDENTIALW = std::ptr::null_mut();
    unsafe {
        if CredReadW(target.as_ptr(), CRED_TYPE_GENERIC, 0, &mut found) == 0 || found.is_null() { return None; }
        let credential = &*found;
        let bytes = std::slice::from_raw_parts(credential.CredentialBlob, credential.CredentialBlobSize as usize).to_vec();
        CredFree(found as *const core::ffi::c_void);
        String::from_utf8(bytes).ok().filter(|value| !value.is_empty())
    }
}

#[cfg(windows)]
pub fn set(name: &str, value: &str) -> Result<(), String> {
    use windows_sys::Win32::Security::Credentials::{CredDeleteW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC};
    let mut target = wide(&target(name)?);
    if value.is_empty() {
        unsafe { CredDeleteW(target.as_ptr(), CRED_TYPE_GENERIC, 0) };
        return Ok(());
    }
    let mut user = wide("Core");
    let mut blob = value.as_bytes().to_vec();
    let credential = CREDENTIALW {
        Type: CRED_TYPE_GENERIC,
        TargetName: target.as_mut_ptr(),
        CredentialBlobSize: blob.len() as u32,
        CredentialBlob: blob.as_mut_ptr(),
        Persist: CRED_PERSIST_LOCAL_MACHINE,
        UserName: user.as_mut_ptr(),
        ..Default::default()
    };
    let ok = unsafe { CredWriteW(&credential, 0) };
    blob.iter_mut().for_each(|byte| *byte = 0);
    if ok == 0 { Err("Couldn't save it in Windows' Credential Manager".into()) } else { Ok(()) }
}

#[cfg(not(windows))]
pub fn get(name: &str) -> Option<String> { let _ = target(name).ok()?; None }

#[cfg(not(windows))]
pub fn set(name: &str, _value: &str) -> Result<(), String> { target(name).map(|_| ()).and(Err("Only on Windows".into())) }

/// Checks a value before it's kept: no control characters, a sane length (long enough for a playlist
/// address with its login; Credential Manager holds up to 2,560 bytes).
pub fn valid(value: &str) -> bool {
    value.len() <= 2048 && !value.chars().any(|ch| ch.is_control())
}
