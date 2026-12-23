//! Core 3.1.0 (emulation item 15): pair Core with RomM by code, so no RomM password has to stay on this PC.
//!
//! RomM's own flow (docs.romm.app, Developers › Client API Tokens): in RomM's web page he makes a client token for Core
//! and presses Pair; RomM shows an 8-digit code, good for 5 minutes and once. Core sends the code to
//! `POST /api/client-tokens/exchange` (`{"code": "12345678"}`) and gets the token back (`rmm_` and 64 hex digits). The
//! token goes straight into Windows' Credential Manager (vault.rs, held: the page can't read it), is sent only to his
//! RomM as `Authorization: Bearer`, and is never logged or written to a file. Core checks the token works before it
//! keeps it. After that, Core offers (one press, never by itself) to forget the RomM password it stored; until he
//! presses, the username and password keep working as before (romm.rs `authorization` takes the token first).

use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

pub const TOKEN: &str = "romm-token";

fn log(line: &str) { crate::log::info(&format!("[core:romm] {line}")); }

fn client() -> reqwest::Client {
    reqwest::Client::builder().connect_timeout(Duration::from_secs(10)).timeout(Duration::from_secs(30))
        .user_agent("Core (Eternal)").build().unwrap_or_default()
}

/// The code as he typed it: eight digits, spaces and dashes allowed between them.
pub fn code_of(text: &str) -> Option<String> {
    let digits: String = text.chars().filter(|ch| !matches!(ch, ' ' | '-')).collect();
    (digits.len() == 8 && digits.chars().all(|ch| ch.is_ascii_digit())).then_some(digits)
}

/// A RomM client token: `rmm_` and 64 hex digits.
pub fn looks_like_token(text: &str) -> bool {
    text.len() == 68 && text.starts_with("rmm_") && text[4..].chars().all(|ch| ch.is_ascii_hexdigit())
}

/// The token in RomM's answer, wherever it sits (its documentation names the token, not the field).
pub fn token_in(answer: &Value) -> Option<String> {
    match answer {
        Value::String(text) if looks_like_token(text) => Some(text.clone()),
        Value::Object(map) => ["raw_token", "token", "access_token", "client_token"].iter().filter_map(|key| map.get(*key))
            .chain(map.values()).find_map(token_in),
        Value::Array(list) => list.iter().find_map(token_in),
        _ => None,
    }
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct PairState {
    /// A client token is kept.
    pub paired: bool,
    /// The RomM password is still stored.
    pub password_stored: bool,
}

pub fn state() -> PairState {
    PairState { paired: super::vault::get_held(TOKEN).is_some(), password_stored: super::vault::get("romm-password").is_some() }
}

/// Exchanges the code for a token, checks it, keeps it. Never logs the code or the token.
pub async fn pair(address: &str, code: &str) -> Result<PairState, String> {
    let base = super::romm::server(address)?;
    let code = code_of(code).ok_or("The code is the eight digits RomM shows")?;
    log("pairing by code: asking RomM for a token");
    let response = client().post(format!("{base}/api/client-tokens/exchange")).json(&serde_json::json!({ "code": code }))
        .send().await.map_err(|_| "Couldn't reach your RomM server".to_owned())?;
    let status = response.status().as_u16();
    if !(200..300).contains(&status) {
        log(&format!("pairing by code: RomM answered {status}"));
        return Err(match status {
            400 | 401 | 403 | 404 | 410 => "RomM didn't take that code. Codes last five minutes and work once: make a new one".into(),
            _ => "RomM couldn't pair just now".into(),
        });
    }
    let answer: Value = response.json().await.map_err(|_| "RomM's answer couldn't be read".to_owned())?;
    let token = token_in(&answer).ok_or_else(|| { log("pairing by code: RomM's answer held no token"); "RomM's answer held no token".to_owned() })?;
    // The token is checked before it's kept: a call that needs a sign-in.
    let check = client().get(format!("{base}/api/platforms")).header("Authorization", format!("Bearer {token}"))
        .send().await.map_err(|_| "Couldn't reach your RomM server".to_owned())?;
    if !check.status().is_success() {
        log(&format!("pairing by code: the new token didn't work ({})", check.status().as_u16()));
        return Err("RomM gave a token that doesn't work. Give it read access to games and write access to saves and devices".into());
    }
    super::vault::set_held(TOKEN, &token)?;
    log("paired by code: the token is kept in Windows' Credential Manager");
    Ok(state())
}

/// His press on "Forget the RomM password": only once a working token is kept.
pub async fn forget_password(address: &str) -> Result<PairState, String> {
    let base = super::romm::server(address)?;
    let token = super::vault::get_held(TOKEN).ok_or("Pair with a code first")?;
    let check = client().get(format!("{base}/api/platforms")).header("Authorization", format!("Bearer {token}"))
        .send().await.map_err(|_| "Couldn't reach your RomM server, so the password stays for now".to_owned())?;
    if !check.status().is_success() { return Err("The pairing doesn't work right now, so the password stays".into()); }
    super::vault::set("romm-password", "")?;
    log("the stored RomM password was forgotten at his press; the paired token signs in");
    Ok(state())
}

/// Forgets the token on this PC (RomM's own page lists and removes tokens; Core removes nothing there).
pub fn unpair() -> PairState {
    if let Err(error) = super::vault::set_held(TOKEN, "") { crate::log::warn(&format!("[core:romm] the token couldn't be forgotten: {error}")); }
    else { log("pairing forgotten on this PC"); }
    state()
}

#[tauri::command]
pub async fn romm_pair_state() -> PairState { tauri::async_runtime::spawn_blocking(state).await.unwrap_or_default() }

#[tauri::command]
pub async fn romm_pair(address: String, code: String) -> Result<PairState, String> { pair(&address, &code).await }

#[tauri::command]
pub async fn romm_forget_password(address: String) -> Result<PairState, String> { forget_password(&address).await }

#[tauri::command]
pub async fn romm_unpair() -> PairState { tauri::async_runtime::spawn_blocking(unpair).await.unwrap_or_default() }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_code_is_eight_digits() {
        assert_eq!(code_of("1234 5678").as_deref(), Some("12345678"));
        assert_eq!(code_of("1234-5678").as_deref(), Some("12345678"));
        assert!(code_of("1234567").is_none() && code_of("abcdefgh").is_none() && code_of("123456789").is_none());
    }

    #[test]
    fn the_token_is_found_wherever_romm_puts_it() {
        let token = format!("rmm_{}", "ab12".repeat(16));
        assert_eq!(token_in(&serde_json::json!({ "raw_token": token })), Some(token.clone()));
        assert_eq!(token_in(&serde_json::json!({ "id": 4, "name": "Core", "token": token })), Some(token.clone()));
        assert_eq!(token_in(&serde_json::json!({ "data": { "value": token } })), Some(token.clone()));
        assert_eq!(token_in(&serde_json::json!({ "token": "rmm_short" })), None);
        assert!(!looks_like_token(&format!("xyz_{}", "a".repeat(64))));
    }
}
