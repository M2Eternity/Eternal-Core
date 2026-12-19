//! Stremio downloads for direct and debrid links (an https file, not a torrent). Aster downloads
//! torrents only; Core downloads these into the same Stremio download folder and lists them with
//! Aster's downloads (the frontend merges the lists), so they play offline the same way: Aster's
//! media handler asks `completed_media` here for ids it doesn't know (one hook in cinema_torrent.rs).
//! Links can carry an account token, so they are never logged or shown.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::io::AsyncWriteExt;

pub const PREFIX: &str = "core-";
static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| reqwest::Client::builder()
    .connect_timeout(Duration::from_secs(15)).user_agent("Core (Eternal)").build().unwrap_or_default());

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub id: String,
    pub title: String,
    pub folder: PathBuf,
    /// queued | downloading | paused | complete | error
    pub status: String,
    pub received: u64,
    pub total: Option<u64>,
    pub path: Option<PathBuf>,
    pub speed: Option<u64>,
    pub error: Option<String>,
    pub media_id: Option<String>,
    pub video_id: Option<String>,
    pub media: Option<Value>,
    #[serde(default)]
    pub streamable: bool,
    /// The link itself, kept only in Core's own data file to resume; never sent to the frontend.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    url: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    pub url: String,
    pub title: String,
    pub folder: String,
    pub media_id: Option<String>,
    pub video_id: Option<String>,
    pub media: Option<Value>,
}

struct Running { stop: Arc<AtomicBool> }
static JOBS: LazyLock<Mutex<Vec<Job>>> = LazyLock::new(|| Mutex::new(load()));
static RUNNING: LazyLock<Mutex<HashMap<String, Running>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
static SERIAL: AtomicU64 = AtomicU64::new(0);

fn data_file() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(|root| PathBuf::from(root).join("Core").join("direct-downloads.json"))
}

fn load() -> Vec<Job> {
    let mut jobs: Vec<Job> = data_file().and_then(|file| std::fs::read(file).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
    // Nothing runs across a restart: an unfinished download waits to be resumed.
    for job in &mut jobs { if matches!(job.status.as_str(), "queued" | "downloading") { job.status = "paused".into(); job.speed = None; } }
    jobs
}

fn save(jobs: &[Job]) {
    let Some(file) = data_file() else { return };
    if let Some(parent) = file.parent() { let _ = std::fs::create_dir_all(parent); }
    if let Ok(bytes) = serde_json::to_vec(jobs) { let _ = std::fs::write(file, bytes); }
}

fn with_job(id: &str, change: impl FnOnce(&mut Job)) {
    if let Ok(mut jobs) = JOBS.lock() {
        if let Some(job) = jobs.iter_mut().find(|job| job.id == id) { change(job); }
        save(&jobs);
    }
}

/// The jobs for the frontend, shaped like Aster's downloads (no links).
pub fn jobs() -> Vec<Job> {
    JOBS.lock().map(|jobs| jobs.iter().map(|job| Job { url: String::new(), ..job.clone() }).collect()).unwrap_or_default()
}

fn safe_label(text: &str) -> String {
    let cleaned: String = text.chars().map(|ch| if ch.is_control() || "/\\:*?\"<>|".contains(ch) { ' ' } else { ch }).collect();
    let cleaned = cleaned.trim().trim_end_matches(['.', ' ']).chars().take(120).collect::<String>();
    if cleaned.is_empty() { "Download".into() } else { cleaned }
}

pub fn mime(path: &Path) -> Option<&'static str> {
    Some(match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "mov" => "video/quicktime",
        "avi" => "video/x-msvideo",
        "mpeg" | "mpg" => "video/mpeg",
        "ts" | "m2ts" => "video/mp2t",
        "ogv" => "video/ogg",
        _ => return None,
    })
}

/// The file name for a download: the server's, then the link's last part, then the title; video
/// extensions only (anything else gets .mkv, which the players open).
fn file_name(response: &reqwest::Response, title: &str) -> String {
    let from_header = response.headers().get(reqwest::header::CONTENT_DISPOSITION).and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').find_map(|part| part.trim().strip_prefix("filename=").map(|name| name.trim_matches('"').to_string())));
    let from_url = response.url().path_segments().and_then(|mut parts| parts.next_back().map(str::to_string))
        .and_then(|name| percent_encoding::percent_decode_str(&name).decode_utf8().ok().map(|name| name.into_owned()));
    let name = [from_header, from_url].into_iter().flatten().map(|name| safe_label(&name))
        .find(|name| mime(Path::new(name)).is_some());
    name.unwrap_or_else(|| format!("{}.mkv", safe_label(title)))
}

pub fn enqueue(request: Request) -> Result<Job, String> {
    let url = reqwest::Url::parse(request.url.trim()).map_err(|_| "This stream can't be downloaded")?;
    if !matches!(url.scheme(), "http" | "https") { return Err("This stream can't be downloaded".into()); }
    let folder = Path::new(request.folder.trim());
    if !folder.is_absolute() || !folder.is_dir() { return Err("Invalid download folder".into()); }
    let title = safe_label(&request.title);
    let time = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis();
    let id = format!("{PREFIX}{time:x}-{:x}", SERIAL.fetch_add(1, Ordering::Relaxed));
    let job = Job {
        id: id.clone(), title: request.title.trim().chars().take(240).collect(), folder: folder.join(format!("{title} - {id}")),
        status: "queued".into(), media_id: request.media_id, video_id: request.video_id, media: request.media,
        url: url.to_string(), ..Default::default()
    };
    {
        let mut jobs = JOBS.lock().map_err(|_| "busy")?;
        if jobs.iter().any(|existing| existing.url == job.url && existing.status != "error") { return Err("This download is already in the list".into()); }
        jobs.push(job.clone());
        save(&jobs);
    }
    start(&id);
    Ok(Job { url: String::new(), ..job })
}

fn start(id: &str) {
    let stop = Arc::new(AtomicBool::new(false));
    if let Ok(mut running) = RUNNING.lock() {
        if running.contains_key(id) { return; }
        running.insert(id.to_string(), Running { stop: stop.clone() });
    }
    let id = id.to_string();
    tauri::async_runtime::spawn(async move {
        let result = run(&id, &stop).await;
        if let Ok(mut running) = RUNNING.lock() { running.remove(&id); }
        match result {
            Ok(()) => {}
            Err(_) if stop.load(Ordering::Relaxed) => {}
            Err(error) => with_job(&id, |job| { job.status = "error".into(); job.error = Some(error); job.speed = None; }),
        }
    });
}

async fn run(id: &str, stop: &AtomicBool) -> Result<(), String> {
    const FAILED: &str = "The download stopped. Try again from the stream list.";
    let Some(job) = JOBS.lock().ok().and_then(|jobs| jobs.iter().find(|job| job.id == id).cloned()) else { return Ok(()) };
    tokio::fs::create_dir_all(&job.folder).await.map_err(|error| error.to_string())?;
    let part = job.folder.join("download.part");
    let have = if job.path.is_some() { tokio::fs::metadata(&part).await.map(|meta| meta.len()).unwrap_or(0) } else { 0 };
    let mut request = CLIENT.get(&job.url);
    if have > 0 { request = request.header(reqwest::header::RANGE, format!("bytes={have}-")); }
    let mut response = request.send().await.map_err(|_| FAILED)?;
    if !response.status().is_success() { return Err(FAILED.into()); }
    let resumed = have > 0 && response.status().as_u16() == 206;
    let name = job.path.as_ref().and_then(|path| path.file_name()).map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| file_name(&response, &job.title));
    let target = job.folder.join(&name);
    let total = response.content_length().map(|length| if resumed { length + have } else { length });
    let mut received = if resumed { have } else { 0 };
    with_job(id, |entry| { entry.status = "downloading".into(); entry.total = total; entry.path = Some(target.clone()); entry.received = received; entry.error = None; });
    let mut file = if resumed {
        tokio::fs::OpenOptions::new().append(true).open(&part).await.map_err(|error| error.to_string())?
    } else {
        tokio::fs::File::create(&part).await.map_err(|error| error.to_string())?
    };
    let mut window = (std::time::Instant::now(), received);
    while let Some(chunk) = response.chunk().await.map_err(|_| FAILED)? {
        if stop.load(Ordering::Relaxed) { file.flush().await.ok(); return Err("stopped".into()); }
        file.write_all(&chunk).await.map_err(|error| error.to_string())?;
        received += chunk.len() as u64;
        if window.0.elapsed() >= Duration::from_secs(1) {
            let speed = (received - window.1) as f64 / window.0.elapsed().as_secs_f64();
            window = (std::time::Instant::now(), received);
            with_job(id, |entry| { entry.received = received; entry.speed = Some(speed as u64); });
        }
    }
    file.flush().await.map_err(|error| error.to_string())?;
    drop(file);
    if total.is_some_and(|total| received < total) { return Err(FAILED.into()); }
    tokio::fs::rename(&part, &target).await.map_err(|error| error.to_string())?;
    with_job(id, |entry| { entry.status = "complete".into(); entry.received = received; entry.total = Some(received); entry.speed = None; entry.path = Some(target.clone()); });
    Ok(())
}

/// pause | resume | cancel | remove | delete (delete also removes the file).
pub fn act(id: &str, action: &str) -> Result<(), String> {
    let stop = |id: &str| if let Some(running) = RUNNING.lock().ok().and_then(|mut running| running.remove(id)) { running.stop.store(true, Ordering::Relaxed); };
    match action {
        "pause" => { stop(id); with_job(id, |job| if job.status != "complete" { job.status = "paused".into(); job.speed = None; }); }
        "resume" => { with_job(id, |job| { job.status = "queued".into(); job.error = None; }); start(id); }
        "cancel" | "remove" | "delete" => {
            stop(id);
            let removed = JOBS.lock().ok().and_then(|mut jobs| {
                let index = jobs.iter().position(|job| job.id == id)?;
                if action == "cancel" && jobs[index].status == "complete" { return None; }
                let job = jobs.remove(index);
                save(&jobs);
                Some(job)
            });
            if let Some(job) = removed {
                if action != "remove" || job.status != "complete" {
                    // Only Core's own folder for this download, never anything outside it.
                    if job.folder.file_name().is_some_and(|name| name.to_string_lossy().ends_with(&job.id)) {
                        let _ = std::fs::remove_dir_all(&job.folder);
                    }
                }
            }
        }
        _ => return Err("Unknown action".into()),
    }
    Ok(())
}

/// A finished download's file and type, for Aster's media handler.
pub fn completed_media(id: &str) -> Option<(PathBuf, &'static str)> {
    if !id.starts_with(PREFIX) { return None; }
    let job = JOBS.lock().ok()?.iter().find(|job| job.id == id && job.status == "complete")?.clone();
    let path = job.path?;
    if path.parent() != Some(job.folder.as_path()) || !path.is_file() { return None; }
    let kind = mime(&path)?;
    Some((path, kind))
}

#[cfg(test)]
mod tests {
    #[test]
    fn labels_are_safe_file_names() {
        assert_eq!(super::safe_label("Movie: Part 2/3?"), "Movie  Part 2 3");
        assert_eq!(super::safe_label("..."), "Download");
    }
}
