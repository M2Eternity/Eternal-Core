//! RomM: Vonn's self-hosted ROM manager. Core signs in with the address he enters in Settings and
//! the username and password kept in Windows' Credential Manager (src/eternal/vault.rs), lists the
//! consoles on the server, and downloads a console's games into Core's RomM folder
//! (%LOCALAPPDATA%\Core\RomM\<console>), which is one of Aster's emulation folders. Aster's own scan
//! then shows them as usual in the Emulation tab. Games made of several files are skipped for now.

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::Duration;
use tokio::io::AsyncWriteExt;

static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| reqwest::Client::builder()
    .connect_timeout(Duration::from_secs(10)).user_agent("Core (Eternal)").build().unwrap_or_default());

const NO_SERVER: &str = "Enter your RomM address in Settings first";
const NO_LOGIN: &str = "Enter your RomM username and password in Settings first";
const UNREACHABLE: &str = "Couldn't reach your RomM server";
const REFUSED: &str = "RomM didn't accept the username or password";

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Platform {
    pub id: u64,
    pub name: String,
    pub rom_count: u64,
    /// Aster's console id for it, when Aster supports the console.
    pub console: Option<String>,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub running: bool,
    pub console: Option<String>,
    pub done: u64,
    pub total: u64,
    pub downloaded: u64,
    pub skipped: u64,
    pub current: Option<String>,
    pub error: Option<String>,
    pub folder: Option<String>,
}

static PROGRESS: LazyLock<Mutex<Progress>> = LazyLock::new(|| Mutex::new(Progress::default()));

/// The server address as entered, checked: http(s) only, no credentials in it, no trailing slash.
pub fn server(address: &str) -> Result<String, String> {
    let address = address.trim().trim_end_matches('/');
    if address.is_empty() { return Err(NO_SERVER.into()); }
    let url = reqwest::Url::parse(address).map_err(|_| "That RomM address doesn't look right")?;
    if !matches!(url.scheme(), "http" | "https") || !url.username().is_empty() || url.password().is_some() {
        return Err("That RomM address doesn't look right".into());
    }
    Ok(address.to_string())
}

fn authorization() -> Result<String, String> {
    let user = super::vault::get("romm-username").ok_or(NO_LOGIN)?;
    let password = super::vault::get("romm-password").ok_or(NO_LOGIN)?;
    Ok(format!("Basic {}", STANDARD.encode(format!("{user}:{password}"))))
}

async fn get(base: &str, path: &str, query: &[(&str, String)]) -> Result<reqwest::Response, String> {
    let response = CLIENT.get(format!("{base}{path}")).query(query).header("Authorization", authorization()?)
        .timeout(Duration::from_secs(30)).send().await.map_err(|_| UNREACHABLE)?;
    match response.status().as_u16() {
        200..=299 => Ok(response),
        401 | 403 => Err(REFUSED.into()),
        _ => Err(UNREACHABLE.into()),
    }
}

/// Aster's console for a RomM platform: its slug, then its names.
fn console_for(platform: &Value) -> Option<String> {
    ["slug", "fs_slug", "name", "display_name", "custom_name"].iter()
        .filter_map(|key| platform.get(*key).and_then(Value::as_str))
        .find_map(|name| crate::emulation_catalog::console_by_alias(name))
        .map(|console| console.id.to_string())
}

pub async fn platforms(address: &str) -> Result<Vec<Platform>, String> {
    let base = server(address)?;
    let list: Value = get(&base, "/api/platforms", &[]).await?.json().await.map_err(|_| UNREACHABLE)?;
    Ok(list.as_array().into_iter().flatten().filter_map(|platform| Some(Platform {
        id: platform.get("id")?.as_u64()?,
        name: platform.get("display_name").or_else(|| platform.get("name")).and_then(Value::as_str)?.to_string(),
        rom_count: platform.get("rom_count").and_then(Value::as_u64).unwrap_or(0),
        console: console_for(platform),
    })).filter(|platform| platform.rom_count > 0).collect())
}

/// One downloadable ROM: (id, file name, size).
fn rom_of(rom: &Value) -> Option<(u64, String, Option<u64>)> {
    if rom.get("multi").and_then(Value::as_bool) == Some(true) { return None; }
    let name = rom.get("fs_name")?.as_str()?;
    safe_name(name)?;
    Some((rom.get("id")?.as_u64()?, name.to_string(), rom.get("fs_size_bytes").and_then(Value::as_u64)))
}

/// A file name RomM gave, usable as-is inside Core's folder: no folders, no tricks.
fn safe_name(name: &str) -> Option<()> {
    let bad = name.is_empty() || name.len() > 240 || name.starts_with('.') || name.ends_with(['.', ' '])
        || name.chars().any(|ch| ch.is_control() || matches!(ch, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|'));
    (!bad).then_some(())
}

/// The platform's games, RomM's paged answer or its older plain list.
async fn roms(base: &str, platform: u64) -> Result<Vec<Value>, String> {
    let mut all = Vec::new();
    let mut offset = 0u64;
    loop {
        let page: Value = get(base, "/api/roms", &[("platform_id", platform.to_string()), ("limit", "200".into()), ("offset", offset.to_string())])
            .await?.json().await.map_err(|_| UNREACHABLE)?;
        if let Some(list) = page.as_array() { all.extend(list.iter().cloned()); break; }
        let items = page.get("items").and_then(Value::as_array).cloned().unwrap_or_default();
        let total = page.get("total").and_then(Value::as_u64).unwrap_or(0);
        offset += items.len() as u64;
        let empty = items.is_empty();
        all.extend(items);
        if empty || offset >= total || all.len() > 20_000 { break; }
    }
    Ok(all)
}

pub fn folder() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(|root| PathBuf::from(root).join("Core").join("RomM"))
}

pub fn progress() -> Progress { PROGRESS.lock().map(|p| p.clone()).unwrap_or_default() }

fn update(change: impl FnOnce(&mut Progress)) { if let Ok(mut progress) = PROGRESS.lock() { change(&mut progress); } }

async fn download(base: &str, id: u64, name: &str, target: &Path) -> Result<(), String> {
    let path = format!("/api/roms/{id}/content/{}", percent_encoding::utf8_percent_encode(name, percent_encoding::NON_ALPHANUMERIC));
    let mut response = CLIENT.get(format!("{base}{path}")).header("Authorization", authorization()?)
        .send().await.map_err(|_| UNREACHABLE)?;
    if !response.status().is_success() { return Err(UNREACHABLE.into()); }
    let part = target.with_extension(format!("{}.part", target.extension().and_then(|e| e.to_str()).unwrap_or("rom")));
    let mut file = tokio::fs::File::create(&part).await.map_err(|error| error.to_string())?;
    while let Some(chunk) = response.chunk().await.map_err(|_| UNREACHABLE)? {
        file.write_all(&chunk).await.map_err(|error| error.to_string())?;
    }
    file.flush().await.map_err(|error| error.to_string())?;
    drop(file);
    tokio::fs::rename(&part, target).await.map_err(|error| error.to_string())
}

/// Downloads every single-file game of a RomM platform into Core's RomM folder for that console,
/// skipping files already there at the same size. Runs in the background; `progress()` follows it.
pub async fn download_platform(address: String, platform: u64, console: String) -> Result<(), String> {
    let base = server(&address)?;
    authorization()?;
    if crate::emulation_catalog::console_by_id(&console).is_none() { return Err("Aster doesn't support that console yet".into()); }
    let root = folder().ok_or("Couldn't find Core's data folder")?;
    let target = root.join(&console);
    {
        let mut progress = PROGRESS.lock().map_err(|_| "busy")?;
        if progress.running { return Err("A RomM download is already running".into()); }
        *progress = Progress { running: true, console: Some(console.clone()), folder: Some(root.to_string_lossy().into_owned()), ..Default::default() };
    }
    tauri::async_runtime::spawn(async move {
        let result: Result<(), String> = async {
            tokio::fs::create_dir_all(&target).await.map_err(|error| error.to_string())?;
            let list: Vec<_> = roms(&base, platform).await?.iter().filter_map(rom_of).collect();
            update(|p| p.total = list.len() as u64);
            for (id, name, size) in list {
                let file = target.join(&name);
                let present = tokio::fs::metadata(&file).await.ok().map(|meta| meta.len());
                if present.is_some() && (size.is_none() || present == size) {
                    update(|p| { p.done += 1; p.skipped += 1; });
                    continue;
                }
                update(|p| p.current = Some(name.clone()));
                download(&base, id, &name, &file).await?;
                update(|p| { p.done += 1; p.downloaded += 1; });
            }
            Ok(())
        }.await;
        update(|p| { p.running = false; p.current = None; p.error = result.err(); });
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn rom_names_stay_in_their_folder() {
        assert!(super::safe_name("Super Metroid (USA).sfc").is_some());
        assert!(super::safe_name("..\\evil.exe").is_none());
        assert!(super::safe_name("a/b.nes").is_none());
        let multi = serde_json::json!({"id": 1, "fs_name": "Game", "multi": true});
        assert!(super::rom_of(&multi).is_none());
    }

    #[test]
    fn server_address_is_checked() {
        assert_eq!(super::server("http://serverv3:8080/").unwrap(), "http://serverv3:8080");
        assert!(super::server("ftp://x").is_err());
        assert!(super::server("http://user:pw@x").is_err());
    }
}
