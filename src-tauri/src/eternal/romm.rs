//! RomM: Vonn's self-hosted ROM manager. Core signs in with the address he enters in Settings and
//! the username and password kept in Windows' Credential Manager (src/eternal/vault.rs), lists the
//! consoles on the server, and downloads a console's games into Core's RomM folder
//! (%LOCALAPPDATA%\Core\RomM\<console>), which is one of Aster's emulation folders. Aster's own scan
//! then shows them as usual in the Emulation tab. Games made of several files are skipped for now.
//!
//! Core 1.2.0 adds one game at a time: `games()` lists every single-file game on the server (for the
//! Emulation tab's tiles), and `install()` downloads one of them into the same folder, with its progress
//! in `installs()` and a `cancel()`. Downloads run one after another.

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
        // Older RomM reads `platform_id`, newer `platform_ids`; each ignores the other.
        let page: Value = get(base, "/api/roms", &[("platform_id", platform.to_string()), ("platform_ids", platform.to_string()),
            ("limit", "200".into()), ("offset", offset.to_string())])
            .await?.json().await.map_err(|_| UNREACHABLE)?;
        if let Some(list) = page.as_array() { all.extend(list.iter().cloned()); break; }
        let items = page.get("items").and_then(Value::as_array).cloned().unwrap_or_default();
        let total = page.get("total").and_then(Value::as_u64).unwrap_or(0);
        offset += items.len() as u64;
        let empty = items.is_empty();
        all.extend(items);
        if empty || offset >= total || offset > 20_000 { break; }
    }
    // Core 1.2.0: a server that ignored the filter would list every console's games here; keep this one's.
    all.retain(|rom| rom.get("platform_id").and_then(Value::as_u64).map_or(true, |id| id == platform));
    Ok(all)
}

pub fn folder() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(|root| PathBuf::from(root).join("Core").join("RomM"))
}

pub fn progress() -> Progress { PROGRESS.lock().map(|p| p.clone()).unwrap_or_default() }

fn update(change: impl FnOnce(&mut Progress)) { if let Ok(mut progress) = PROGRESS.lock() { change(&mut progress); } }

async fn download(base: &str, id: u64, name: &str, target: &Path) -> Result<(), String> {
    download_with(base, id, name, target, |_, _| true).await
}

const CANCELED: &str = "Canceled";

/// Downloads one ROM file to `target` through a `.part` file. `progress(received, total)` is called for
/// every chunk; returning false stops the download, removes the part file and answers `CANCELED`.
async fn download_with(base: &str, id: u64, name: &str, target: &Path, mut progress: impl FnMut(u64, Option<u64>) -> bool) -> Result<(), String> {
    let path = format!("/api/roms/{id}/content/{}", percent_encoding::utf8_percent_encode(name, percent_encoding::NON_ALPHANUMERIC));
    let mut response = CLIENT.get(format!("{base}{path}")).header("Authorization", authorization()?)
        .send().await.map_err(|_| UNREACHABLE)?;
    if !response.status().is_success() { return Err(UNREACHABLE.into()); }
    let total = response.content_length();
    let part = target.with_extension(format!("{}.part", target.extension().and_then(|e| e.to_str()).unwrap_or("rom")));
    let mut file = tokio::fs::File::create(&part).await.map_err(|error| error.to_string())?;
    let mut received = 0u64;
    let result: Result<(), String> = async {
        while let Some(chunk) = response.chunk().await.map_err(|_| UNREACHABLE)? {
            file.write_all(&chunk).await.map_err(|error| error.to_string())?;
            received += chunk.len() as u64;
            if !progress(received, total) { return Err(CANCELED.to_string()); }
        }
        file.flush().await.map_err(|error| error.to_string())
    }.await;
    drop(file);
    if let Err(error) = result {
        let _ = tokio::fs::remove_file(&part).await;
        return Err(error);
    }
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

// ---- Core 1.2.0: every server game in the Emulation tab, installed one at a time ----

/// A single-file game on the server, for a tile in the Emulation tab.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ServerGame {
    pub id: u64,
    pub platform_id: u64,
    /// Aster's console id.
    pub console: String,
    pub name: String,
    pub file_name: String,
    pub size: Option<u64>,
    /// Cover pictures, best first: IGDB's, then the server's own.
    pub covers: Vec<String>,
    pub year: Option<String>,
    pub summary: Option<String>,
    /// The file is already in Core's RomM folder (Aster's scan lists it as a game of its own).
    pub downloaded: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Install {
    pub id: u64,
    pub console: String,
    /// "queued", "downloading", "done", "error" or "canceled".
    pub state: &'static str,
    pub received: u64,
    pub total: Option<u64>,
    pub error: Option<String>,
    /// Where the game was saved, once done.
    pub file: Option<String>,
}

struct Listing { address: String, at: std::time::Instant, games: Vec<ServerGame> }
static LISTING: LazyLock<Mutex<Option<Listing>>> = LazyLock::new(|| Mutex::new(None));
static INSTALLS: LazyLock<Mutex<Vec<Install>>> = LazyLock::new(|| Mutex::new(Vec::new()));
static CANCELS: LazyLock<Mutex<std::collections::HashSet<u64>>> = LazyLock::new(|| Mutex::new(Default::default()));
/// One download at a time, in the order they were asked for.
static QUEUE: LazyLock<tokio::sync::Semaphore> = LazyLock::new(|| tokio::sync::Semaphore::new(1));
const LISTING_FRESH: Duration = Duration::from_secs(10 * 60);

/// The year of RomM's `first_release_date` (milliseconds, or seconds on some versions).
fn release_year(value: &Value) -> Option<String> {
    let raw = value.as_i64().or_else(|| value.as_f64().map(|number| number as i64)).filter(|raw| *raw != 0)?;
    let seconds = if raw.abs() > 100_000_000_000 { raw / 1000 } else { raw };
    // Days since 1970 to a civil year (Howard Hinnant's algorithm).
    let days = seconds.div_euclid(86_400);
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    (1950..=2100).contains(&year).then(|| year.to_string())
}

fn cover_urls(base: &str, rom: &Value) -> Vec<String> {
    let mut covers = Vec::new();
    if let Some(url) = rom.get("url_cover").and_then(Value::as_str).filter(|url| url.starts_with("https://")) {
        covers.push(url.replace("t_thumb", "t_cover_big"));
    }
    for key in ["path_cover_l", "path_cover_large", "path_cover_s", "path_cover_small"] {
        let Some(path) = rom.get(key).and_then(Value::as_str).filter(|path| !path.is_empty() && !path.contains("..")) else { continue };
        let path = path.split('?').next().unwrap_or(path);
        let url = if path.starts_with("http://") || path.starts_with("https://") { path.to_string() }
            else if path.starts_with('/') { format!("{base}{path}") }
            else { format!("{base}/assets/romm/resources/{path}") };
        if !covers.contains(&url) { covers.push(url); }
        break;
    }
    covers
}

fn server_game(base: &str, root: &Path, platform: u64, console: &str, rom: &Value) -> Option<ServerGame> {
    let (id, file_name, size) = rom_of(rom)?;
    let present = std::fs::metadata(root.join(console).join(&file_name)).ok().filter(|meta| meta.is_file()).map(|meta| meta.len());
    let name = rom.get("name").and_then(Value::as_str).map(str::trim).filter(|name| !name.is_empty())
        .map(str::to_string).unwrap_or_else(|| Path::new(&file_name).file_stem().map(|stem| stem.to_string_lossy().into_owned()).unwrap_or_else(|| file_name.clone()));
    Some(ServerGame {
        id, platform_id: platform, console: console.to_string(), name, file_name, size,
        covers: cover_urls(base, rom),
        year: rom.get("first_release_date").and_then(release_year),
        summary: rom.get("summary").and_then(Value::as_str).map(|text| text.chars().take(1200).collect()),
        downloaded: present.is_some() && (size.is_none() || present == size),
    })
}

/// Every single-file game of every console Aster plays, kept ten minutes unless `refresh`.
pub async fn games(address: &str, refresh: bool) -> Result<Vec<ServerGame>, String> {
    let base = server(address)?;
    authorization()?;
    if !refresh {
        let cached = LISTING.lock().ok().and_then(|listing| listing.as_ref()
            .filter(|listing| listing.address == base && listing.at.elapsed() < LISTING_FRESH).map(|listing| listing.games.clone()));
        if let Some(mut games) = cached {
            // Downloads that finished since are marked from the folder, without asking the server again.
            if let Some(root) = folder() {
                for game in &mut games {
                    let present = std::fs::metadata(root.join(&game.console).join(&game.file_name)).ok().map(|meta| meta.len());
                    game.downloaded = present.is_some() && (game.size.is_none() || present == game.size);
                }
            }
            return Ok(games);
        }
    }
    let root = folder().ok_or("Couldn't find Core's data folder")?;
    let mut all = Vec::new();
    for platform in platforms(&base).await? {
        let Some(console) = platform.console.as_deref() else { continue };
        let list = roms(&base, platform.id).await?;
        all.extend(list.iter().filter_map(|rom| server_game(&base, &root, platform.id, console, rom)));
    }
    if let Ok(mut listing) = LISTING.lock() {
        *listing = Some(Listing { address: base, at: std::time::Instant::now(), games: all.clone() });
    }
    Ok(all)
}

pub fn installs() -> Vec<Install> { INSTALLS.lock().map(|list| list.clone()).unwrap_or_default() }

fn set_install(id: u64, change: impl FnOnce(&mut Install)) {
    if let Ok(mut list) = INSTALLS.lock() {
        if let Some(install) = list.iter_mut().find(|install| install.id == id) { change(install); }
    }
}

fn canceled(id: u64) -> bool { CANCELS.lock().map(|set| set.contains(&id)).unwrap_or(false) }

/// Queues one server game (listed by `games()`) for download into Core's RomM folder.
pub async fn install(address: String, id: u64) -> Result<(), String> {
    let base = server(&address)?;
    authorization()?;
    let game = LISTING.lock().ok().and_then(|listing| listing.as_ref().and_then(|listing| listing.games.iter().find(|game| game.id == id).cloned()))
        .ok_or("Couldn't find that game on your RomM server")?;
    if crate::emulation_catalog::console_by_id(&game.console).is_none() { return Err("Aster doesn't support that console yet".into()); }
    safe_name(&game.file_name).ok_or("That game's file name doesn't look right")?;
    let root = folder().ok_or("Couldn't find Core's data folder")?;
    {
        let mut list = INSTALLS.lock().map_err(|_| "busy")?;
        if list.iter().any(|install| install.id == id && matches!(install.state, "queued" | "downloading")) { return Ok(()); }
        list.retain(|install| install.id != id);
        list.push(Install { id, console: game.console.clone(), state: "queued", received: 0, total: game.size, error: None, file: None });
    }
    if let Ok(mut set) = CANCELS.lock() { set.remove(&id); }
    tauri::async_runtime::spawn(async move {
        let Ok(_turn) = QUEUE.acquire().await else { return };
        if canceled(id) { set_install(id, |install| install.state = "canceled"); return; }
        set_install(id, |install| install.state = "downloading");
        let target = root.join(&game.console);
        let file = target.join(&game.file_name);
        let result = async {
            tokio::fs::create_dir_all(&target).await.map_err(|error| error.to_string())?;
            download_with(&base, id, &game.file_name, &file, |received, total| {
                set_install(id, |install| { install.received = received; if total.is_some() { install.total = total; } });
                !canceled(id)
            }).await
        }.await;
        set_install(id, |install| match &result {
            Ok(()) => { install.state = "done"; install.file = Some(file.to_string_lossy().into_owned()); }
            Err(error) if error == CANCELED => install.state = "canceled",
            Err(error) => { install.state = "error"; install.error = Some(error.clone()); }
        });
    });
    Ok(())
}

pub fn cancel(id: u64) {
    if let Ok(mut set) = CANCELS.lock() { set.insert(id); }
    set_install(id, |install| if install.state == "queued" { install.state = "canceled"; });
}

/// Forgets finished, failed and canceled entries once the frontend has seen them.
pub fn clear_finished() {
    if let Ok(mut list) = INSTALLS.lock() { list.retain(|install| matches!(install.state, "queued" | "downloading")); }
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
    fn release_years_read_both_units() {
        assert_eq!(super::release_year(&serde_json::json!(880329600000i64)).as_deref(), Some("1997"));
        assert_eq!(super::release_year(&serde_json::json!(880329600i64)).as_deref(), Some("1997"));
        assert_eq!(super::release_year(&serde_json::json!(0)), None);
    }

    #[test]
    fn server_address_is_checked() {
        assert_eq!(super::server("http://serverv3:8080/").unwrap(), "http://serverv3:8080");
        assert!(super::server("ftp://x").is_err());
        assert!(super::server("http://user:pw@x").is_err());
    }
}
