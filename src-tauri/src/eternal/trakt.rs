//! Core 3.4.0 (build-notes "Added 25 Dec 6:37 PM ET: Trakt", his words "Yes, add Trakt"): Trakt carries his place and
//! watched marks between Core on the TV and Nuvio on his handhelds. Connect by a code on his phone (Trakt's device flow),
//! scrobble start / pause / stop (stop at 80 % or more marks it watched, Trakt's own rule), and read his paused places back
//! for Continue watching. Stremio's own sync stays; the front end lets the newest of the two win.
//!
//! Keys: Core needs its own Trakt app (a client id and secret). No Claude session can make one, so Core reads them from the
//! build (CORE_TRAKT_CLIENT_ID / CORE_TRAKT_CLIENT_SECRET at compile time) or from Windows Credential Manager
//! ("Core/trakt-client-id", "Core/trakt-client-secret", typed in Settings › Stremio). The sign-in (access and refresh
//! token) is held in Credential Manager too ("Core/trakt-token"), never in a file, never logged, never sent to the page.
//! Off until he connects. Nothing here logs a token, a code or an address with a query string.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const API: &str = "https://api.trakt.tv";
const TOKEN: &str = "trakt-token";

static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| reqwest::Client::builder()
    .timeout(Duration::from_secs(15)).user_agent("Core (Eternal game shell)").build().unwrap_or_default());

/// The device code being shown on the TV while he connects (only this run, never written down).
static PENDING: LazyLock<Mutex<Option<Pending>>> = LazyLock::new(|| Mutex::new(None));

#[derive(Clone)]
struct Pending { device_code: String, expires_at: u64 }

#[derive(Serialize, Deserialize, Clone)]
struct Token { access: String, refresh: String, expires_at: u64 }

fn now() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }

/// Core's own Trakt app: from the build, else from Credential Manager.
fn app_keys() -> Option<(String, String)> {
    let id = option_env!("CORE_TRAKT_CLIENT_ID").map(str::to_owned).filter(|v| !v.trim().is_empty())
        .or_else(|| super::vault::get("trakt-client-id"))?;
    let secret = option_env!("CORE_TRAKT_CLIENT_SECRET").map(str::to_owned).filter(|v| !v.trim().is_empty())
        .or_else(|| super::vault::get("trakt-client-secret"))?;
    let (id, secret) = (id.trim().to_owned(), secret.trim().to_owned());
    if id.is_empty() || secret.is_empty() { None } else { Some((id, secret)) }
}

fn read_token() -> Option<Token> { serde_json::from_str(&super::vault::get_held(TOKEN)?).ok() }
fn save_token(token: &Token) -> Result<(), String> {
    super::vault::set_held(TOKEN, &serde_json::to_string(token).map_err(|e| e.to_string())?)
}

fn token_from(body: &Value) -> Option<Token> {
    let access = body.get("access_token")?.as_str()?.to_owned();
    let refresh = body.get("refresh_token")?.as_str()?.to_owned();
    let created = body.get("created_at").and_then(Value::as_u64).unwrap_or_else(now);
    let expires_in = body.get("expires_in").and_then(Value::as_u64).unwrap_or(86_400);
    Some(Token { access, refresh, expires_at: created + expires_in })
}

/// What the device flow's poll answer means (Trakt's documented status codes).
pub(crate) fn poll_word(status: u16) -> &'static str {
    match status {
        200 => "connected",
        400 => "pending",
        429 => "slow",
        410 => "expired",
        418 => "denied",
        404 | 409 => "expired",
        _ => "pending",
    }
}

/// A Stremio id as Trakt's item: "tt123" (a film) or "tt123:1:5" (an episode). Only IMDb ids are sent.
pub(crate) fn trakt_item(id: &str, kind: &str) -> Option<Value> {
    let mut parts = id.split(':');
    let imdb = parts.next()?;
    if !imdb.starts_with("tt") || imdb.len() < 3 || !imdb[2..].bytes().all(|b| b.is_ascii_digit()) { return None; }
    match (parts.next(), parts.next()) {
        (Some(season), Some(episode)) => {
            let (season, episode) = (season.parse::<u32>().ok()?, episode.parse::<u32>().ok()?);
            Some(json!({ "show": { "ids": { "imdb": imdb } }, "episode": { "season": season, "number": episode } }))
        }
        _ if kind == "movie" => Some(json!({ "movie": { "ids": { "imdb": imdb } } })),
        _ => None,
    }
}

/// A valid access token, refreshed first when it's within a day of running out.
async fn access() -> Result<String, String> {
    let token = read_token().ok_or("Trakt isn't connected")?;
    if token.expires_at > now() + 86_400 / 2 { return Ok(token.access); }
    let (id, secret) = app_keys().ok_or("Core's Trakt app keys aren't set")?;
    let response = CLIENT.post(format!("{API}/oauth/token")).json(&json!({
        "refresh_token": token.refresh, "client_id": id, "client_secret": secret,
        "redirect_uri": "urn:ietf:wg:oauth:2.0:oob", "grant_type": "refresh_token" })).send().await.map_err(|_| "Couldn't reach Trakt")?;
    if !response.status().is_success() {
        crate::log::warn(&format!("[core:trakt] the sign-in couldn't be renewed ({}); connect again in Settings", response.status().as_u16()));
        return Err("Trakt's sign-in ran out; connect again".into());
    }
    let body: Value = response.json().await.map_err(|_| "Trakt answered oddly")?;
    let fresh = token_from(&body).ok_or("Trakt answered oddly")?;
    save_token(&fresh)?;
    crate::log::info("[core:trakt] sign-in renewed");
    Ok(fresh.access)
}

async fn authed(method: reqwest::Method, path: &str) -> Result<reqwest::RequestBuilder, String> {
    let (id, _) = app_keys().ok_or("Core's Trakt app keys aren't set")?;
    let token = access().await?;
    Ok(CLIENT.request(method, format!("{API}{path}")).header("trakt-api-version", "2").header("trakt-api-key", id)
        .bearer_auth(token))
}

#[derive(Serialize)]
pub struct TraktStatus { configured: bool, connected: bool }

#[tauri::command]
pub async fn trakt_status() -> TraktStatus {
    tauri::async_runtime::spawn_blocking(|| TraktStatus { configured: app_keys().is_some(), connected: read_token().is_some() })
        .await.unwrap_or(TraktStatus { configured: false, connected: false })
}

#[derive(Serialize)]
pub struct DeviceCode { user_code: String, verification_url: String, expires_in: u64, interval: u64 }

/// Step one: a code to type at trakt.tv/activate on his phone.
#[tauri::command]
pub async fn trakt_connect_start() -> Result<DeviceCode, String> {
    let (id, _) = app_keys().ok_or("Core's Trakt app keys aren't set yet")?;
    let response = CLIENT.post(format!("{API}/oauth/device/code")).json(&json!({ "client_id": id })).send().await
        .map_err(|_| "Couldn't reach Trakt")?;
    if !response.status().is_success() { return Err(format!("Trakt said no ({})", response.status().as_u16())); }
    let body: Value = response.json().await.map_err(|_| "Trakt answered oddly")?;
    let device_code = body.get("device_code").and_then(Value::as_str).ok_or("Trakt answered oddly")?.to_owned();
    let expires_in = body.get("expires_in").and_then(Value::as_u64).unwrap_or(600);
    *PENDING.lock().map_err(|_| "busy")? = Some(Pending { device_code, expires_at: now() + expires_in });
    crate::log::info("[core:trakt] connect: a code is on the TV");
    Ok(DeviceCode {
        user_code: body.get("user_code").and_then(Value::as_str).unwrap_or_default().to_owned(),
        verification_url: body.get("verification_url").and_then(Value::as_str).unwrap_or("https://trakt.tv/activate").to_owned(),
        expires_in, interval: body.get("interval").and_then(Value::as_u64).unwrap_or(5).max(1),
    })
}

/// Step two, every `interval` seconds: "pending", "slow", "connected", "expired" or "denied".
#[tauri::command]
pub async fn trakt_connect_poll() -> Result<String, String> {
    let pending = PENDING.lock().map_err(|_| "busy")?.clone().ok_or("No code is waiting")?;
    if now() > pending.expires_at { *PENDING.lock().map_err(|_| "busy")? = None; return Ok("expired".into()); }
    let (id, secret) = app_keys().ok_or("Core's Trakt app keys aren't set")?;
    let response = CLIENT.post(format!("{API}/oauth/device/token"))
        .json(&json!({ "code": pending.device_code, "client_id": id, "client_secret": secret })).send().await
        .map_err(|_| "Couldn't reach Trakt")?;
    let word = poll_word(response.status().as_u16());
    if word == "connected" {
        let body: Value = response.json().await.map_err(|_| "Trakt answered oddly")?;
        let token = token_from(&body).ok_or("Trakt answered oddly")?;
        tauri::async_runtime::spawn_blocking(move || save_token(&token)).await.map_err(|e| e.to_string())??;
        crate::log::info("[core:trakt] connected");
    }
    if matches!(word, "connected" | "expired" | "denied") { *PENDING.lock().map_err(|_| "busy")? = None; }
    Ok(word.into())
}

/// Disconnect: the sign-in is revoked at Trakt where it can be, and cleared here.
#[tauri::command]
pub async fn trakt_disconnect() -> Result<(), String> {
    if let (Some(token), Some((id, secret))) = (read_token(), app_keys()) {
        let _ = CLIENT.post(format!("{API}/oauth/revoke")).json(&json!({ "token": token.access, "client_id": id, "client_secret": secret }))
            .send().await;
    }
    tauri::async_runtime::spawn_blocking(|| super::vault::set_held(TOKEN, "")).await.map_err(|e| e.to_string())??;
    crate::log::info("[core:trakt] disconnected");
    Ok(())
}

/// Scrobble: `action` is "start", "pause" or "stop"; `progress` 0 to 100. Quiet when Trakt isn't connected.
#[tauri::command]
pub async fn trakt_scrobble(id: String, kind: String, action: String, progress: f64) -> Result<(), String> {
    if !matches!(action.as_str(), "start" | "pause" | "stop") { return Err("Unknown scrobble".into()); }
    if read_token().is_none() || app_keys().is_none() { return Ok(()); }
    let Some(mut body) = trakt_item(&id, &kind) else { return Ok(()); };
    body["progress"] = json!(progress.clamp(0.0, 100.0));
    let response = authed(reqwest::Method::POST, &format!("/scrobble/{action}")).await?.json(&body).send().await
        .map_err(|_| "Couldn't reach Trakt")?;
    let status = response.status().as_u16();
    // 409: Trakt already has this one (the same scrobble within a few minutes), which is fine.
    if status >= 400 && status != 409 { crate::log::warn(&format!("[core:trakt] scrobble {action} answered {status}")); }
    else if action != "pause" { crate::log::info(&format!("[core:trakt] scrobble {action} at {}%", progress.round())); }
    Ok(())
}

#[derive(Serialize)]
pub struct Paused { id: String, kind: String, progress: f64, paused_at: String, runtime: Option<u64>, title: String, episode_title: Option<String> }

/// His paused places at Trakt (films and episodes with IMDb ids), for Continue watching.
#[tauri::command]
pub async fn trakt_playback() -> Result<Vec<Paused>, String> {
    if read_token().is_none() || app_keys().is_none() { return Ok(Vec::new()); }
    let response = authed(reqwest::Method::GET, "/sync/playback?extended=full").await?.send().await.map_err(|_| "Couldn't reach Trakt")?;
    if !response.status().is_success() { return Err(format!("Trakt answered {}", response.status().as_u16())); }
    let list: Vec<Value> = response.json().await.map_err(|_| "Trakt answered oddly")?;
    let out: Vec<Paused> = list.iter().filter_map(paused_of).collect();
    crate::log::info(&format!("[core:trakt] read {} paused places", out.len()));
    Ok(out)
}

fn text(value: &Value, key: &str) -> String { value.get(key).and_then(Value::as_str).unwrap_or_default().to_owned() }

pub(crate) fn paused_of(entry: &Value) -> Option<Paused> {
    let progress = entry.get("progress")?.as_f64()?;
    let paused_at = entry.get("paused_at")?.as_str()?.to_owned();
    match entry.get("type")?.as_str()? {
        "movie" => {
            let movie = entry.get("movie")?;
            let imdb = movie.pointer("/ids/imdb")?.as_str()?;
            Some(Paused { id: imdb.to_owned(), kind: "movie".into(), progress, paused_at, runtime: movie.get("runtime").and_then(Value::as_u64),
                title: text(movie, "title"), episode_title: None })
        }
        "episode" => {
            let imdb = entry.pointer("/show/ids/imdb")?.as_str()?;
            let episode = entry.get("episode")?;
            let (season, number) = (episode.get("season")?.as_u64()?, episode.get("number")?.as_u64()?);
            Some(Paused { id: format!("{imdb}:{season}:{number}"), kind: "series".into(), progress, paused_at,
                runtime: episode.get("runtime").and_then(Value::as_u64), title: entry.get("show").map(|show| text(show, "title")).unwrap_or_default(),
                episode_title: episode.get("title").and_then(Value::as_str).map(str::to_owned) })
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stremio_ids_become_trakt_items() {
        assert_eq!(trakt_item("tt0111161", "movie").unwrap(), json!({ "movie": { "ids": { "imdb": "tt0111161" } } }));
        assert_eq!(trakt_item("tt0903747:2:5", "series").unwrap(),
            json!({ "show": { "ids": { "imdb": "tt0903747" } }, "episode": { "season": 2, "number": 5 } }));
        assert!(trakt_item("kitsu:123", "series").is_none());
        assert!(trakt_item("tt0903747", "series").is_none());
    }

    #[test]
    fn device_poll_answers_are_read_as_trakt_documents_them() {
        assert_eq!(poll_word(200), "connected");
        assert_eq!(poll_word(400), "pending");
        assert_eq!(poll_word(429), "slow");
        assert_eq!(poll_word(410), "expired");
        assert_eq!(poll_word(418), "denied");
    }

    #[test]
    fn paused_places_keep_only_imdb_items() {
        let film = json!({ "type": "movie", "progress": 41.5, "paused_at": "2027-01-09T21:00:00.000Z", "movie": { "title": "Heat", "runtime": 120, "ids": { "imdb": "tt1" } } });
        let p = paused_of(&film).unwrap();
        assert_eq!((p.id.as_str(), p.kind.as_str(), p.runtime, p.title.as_str()), ("tt1", "movie", Some(120), "Heat"));
        let episode = json!({ "type": "episode", "progress": 10.0, "paused_at": "x", "episode": { "season": 1, "number": 3 }, "show": { "ids": { "imdb": "tt2" } } });
        assert_eq!(paused_of(&episode).unwrap().id, "tt2:1:3");
        assert!(paused_of(&json!({ "type": "movie", "progress": 1.0, "paused_at": "x", "movie": { "ids": {} } })).is_none());
    }
}
