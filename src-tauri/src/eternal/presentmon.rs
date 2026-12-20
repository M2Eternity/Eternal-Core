//! Frame rate for the Performance widget and the overlay (Core 1.4.0, Vonn's decision 6: "yes to the one-time
//! admin approval for the FPS overlay").
//!
//! Windows only tells frame times to a tool that listens to its graphics events (ETW), and only to an
//! administrator or a member of the built-in "Performance Log Users" group. Core never runs as administrator,
//! so the one-time approval adds the signed-in account to that group (one UAC prompt, by its well-known SID
//! S-1-5-32-559, so a translated Windows works too). The group counts from the next sign-in (a restart on
//! Vonn's PC). After that Core runs Intel's PresentMon, unelevated and hidden, while something on screen
//! shows the frame rate, and reads its frame times as they come.
//!
//! PresentMon is fetched once from Intel's own GitHub releases (GameTechDev/PresentMon) into
//! %LOCALAPPDATA%\Core\Tools. Nothing else is installed and nothing runs with raised rights after the approval.

use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const RELEASES: &str = "https://api.github.com/repos/GameTechDev/PresentMon/releases/latest";
const SESSION: &str = "CorePresentMon";
/// The capture stops this long after the last reader asked.
const LEASE: Duration = Duration::from_secs(12);
/// Frame times kept per process (a few seconds at high frame rates).
const KEEP: usize = 1200;

static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| reqwest::Client::builder()
    .user_agent("Core (Eternal) PresentMon setup")
    .timeout(Duration::from_secs(120))
    .build()
    .unwrap_or_default());

#[derive(Serialize, Clone, Copy, Default)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// PresentMon is on this PC.
    pub downloaded: bool,
    /// The approval was given (the account was added to Performance Log Users).
    pub approved: bool,
    /// Frame rates can be read now (the group is in this sign-in, or Core runs as administrator).
    pub ready: bool,
    /// The capture is running.
    pub running: bool,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Reading {
    pub fps: f64,
    /// The 1% low: the frame rate of the slowest 1% of frames in the last few seconds.
    pub low: f64,
    /// Average frame time in milliseconds.
    pub frame_ms: f64,
    pub pid: u32,
    pub app: String,
}

struct Frames { app: String, times: VecDeque<(Instant, f64)> }

struct Capture {
    frames: HashMap<u32, Frames>,
    running: bool,
    last_asked: Option<Instant>,
}

static CAPTURE: LazyLock<Mutex<Capture>> = LazyLock::new(|| Mutex::new(Capture { frames: HashMap::new(), running: false, last_asked: None }));
static GENERATION: AtomicU64 = AtomicU64::new(0);

fn folder() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(|root| PathBuf::from(root).join("Core").join("Tools"))
}
fn exe() -> Option<PathBuf> { folder().map(|dir| dir.join("PresentMon.exe")) }
fn marker() -> Option<PathBuf> { folder().map(|dir| dir.join("presentmon-approved")) }

/// The group's SID is in this sign-in's token, or Core is elevated.
#[cfg(windows)]
fn token_ready() -> bool {
    static READY: LazyLock<bool> = LazyLock::new(|| {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("whoami").args(["/groups", "/fo", "csv", "/nh"])
            .creation_flags(0x0800_0000)
            .output().ok()
            .map(|out| {
                let text = String::from_utf8_lossy(&out.stdout);
                text.contains("S-1-5-32-559") || text.contains("S-1-16-12288")
            })
            .unwrap_or(false)
    });
    *READY
}
#[cfg(not(windows))]
fn token_ready() -> bool { false }

pub fn status() -> Status {
    let downloaded = exe().is_some_and(|path| path.is_file());
    let approved = marker().is_some_and(|path| path.is_file()) || token_ready();
    Status { downloaded, approved, ready: downloaded && token_ready(), running: CAPTURE.lock().map(|c| c.running).unwrap_or(false) }
}

/// Fetches PresentMon's console build from Intel's latest release.
async fn download() -> Result<(), String> {
    let path = exe().ok_or("No place for Core's tools")?;
    if path.is_file() { return Ok(()); }
    let release: serde_json::Value = CLIENT.get(RELEASES).header("Accept", "application/vnd.github+json").send().await
        .map_err(|_| "GitHub didn't answer".to_string())?
        .json().await.map_err(|_| "GitHub's answer was unreadable".to_string())?;
    let asset = release.get("assets").and_then(|assets| assets.as_array()).and_then(|assets| assets.iter().find(|asset| {
        let name = asset.get("name").and_then(|name| name.as_str()).unwrap_or("").to_ascii_lowercase();
        name.starts_with("presentmon") && name.ends_with("x64.exe") && !name.contains("service")
    })).ok_or("No PresentMon download in Intel's release")?;
    let url = asset.get("browser_download_url").and_then(|url| url.as_str()).ok_or("No PresentMon download")?;
    if !url.starts_with("https://github.com/GameTechDev/PresentMon/releases/download/") { return Err("Unexpected download address".into()); }
    let bytes = CLIENT.get(url).send().await.map_err(|_| "The download didn't start".to_string())?
        .bytes().await.map_err(|_| "The download didn't finish".to_string())?;
    if bytes.len() < 100_000 || bytes.len() > 64 * 1024 * 1024 || &bytes[..2] != b"MZ" { return Err("The download isn't a program".into()); }
    let dir = path.parent().ok_or("No place for Core's tools")?;
    std::fs::create_dir_all(dir).map_err(|error| error.to_string())?;
    let partial = path.with_extension("download");
    std::fs::write(&partial, &bytes).map_err(|error| error.to_string())?;
    std::fs::rename(&partial, &path).map_err(|error| error.to_string())?;
    crate::log::info("[core] fps: PresentMon downloaded from Intel's release");
    Ok(())
}

/// The account to add: DOMAIN\user, from the signed-in session; only plain characters.
fn account() -> Option<String> {
    let user = std::env::var("USERNAME").ok()?;
    let domain = std::env::var("USERDOMAIN").unwrap_or_default();
    let ok = |text: &str| text.chars().all(|ch| ch.is_alphanumeric() || matches!(ch, ' ' | '-' | '_' | '.' | '$'));
    if user.is_empty() || !ok(&user) || !ok(&domain) { return None; }
    Some(if domain.is_empty() { user } else { format!("{domain}\\{user}") })
}

/// The one UAC prompt: adds this account to Performance Log Users and waits for Windows' answer.
#[cfg(windows)]
fn approve_once() -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject};
    use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_HIDE;
    let member = account().ok_or("Couldn't tell which account is signed in")?;
    let quoted = member.replace('\'', "''");
    let script = format!("try {{ Add-LocalGroupMember -SID 'S-1-5-32-559' -Member '{quoted}' -ErrorAction Stop; exit 0 }} catch {{ if ($_.FullyQualifiedErrorId -like '*MemberExists*') {{ exit 0 }} else {{ exit 1 }} }}");
    let wide = |text: &str| std::ffi::OsStr::new(text).encode_wide().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let verb = wide("runas");
    let file = wide("powershell.exe");
    let params = wide(&format!("-NoProfile -NonInteractive -WindowStyle Hidden -Command \"{script}\""));
    let mut info: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
    info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
    info.fMask = SEE_MASK_NOCLOSEPROCESS;
    info.lpVerb = verb.as_ptr();
    info.lpFile = file.as_ptr();
    info.lpParameters = params.as_ptr();
    info.nShow = SW_HIDE;
    if unsafe { ShellExecuteExW(&mut info) } == 0 || info.hProcess.is_null() {
        return Err("Windows didn't give the approval".into());
    }
    let waited = unsafe { WaitForSingleObject(info.hProcess, 120_000) };
    let mut code = 1u32;
    unsafe { GetExitCodeProcess(info.hProcess, &mut code); CloseHandle(info.hProcess); }
    if waited != WAIT_OBJECT_0 || code != 0 { return Err("Windows didn't add the account".into()); }
    if let Some(path) = marker() { let _ = std::fs::write(path, b"approved"); }
    crate::log::info("[core] fps: account added to Performance Log Users (counts from the next sign-in)");
    Ok(())
}
#[cfg(not(windows))]
fn approve_once() -> Result<(), String> { Err("Frame rates need Windows".into()) }

/// Download, then the approval if it hasn't been given.
pub async fn setup() -> Result<Status, String> {
    download().await?;
    if !status().approved {
        tauri::async_runtime::spawn_blocking(approve_once).await.map_err(|_| "The approval didn't finish".to_string())??;
    }
    Ok(status())
}

/// Splits one CSV line (PresentMon quotes nothing it writes, but a path may be quoted).
fn fields(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut current = String::new();
    let mut quoted = false;
    for ch in line.chars() {
        match ch {
            '"' => quoted = !quoted,
            ',' if !quoted => out.push(std::mem::take(&mut current)),
            _ => current.push(ch),
        }
    }
    out.push(current);
    out
}

struct Columns { app: usize, pid: usize, ms: usize }

fn columns(header: &str) -> Option<Columns> {
    let names = fields(header);
    let find = |wanted: &[&str]| wanted.iter().find_map(|name| names.iter().position(|column| column.trim().eq_ignore_ascii_case(name)));
    Some(Columns {
        app: find(&["Application"])?,
        pid: find(&["ProcessID"])?,
        ms: find(&["MsBetweenPresents", "MsBetweenDisplayChange", "FrameTime"])?,
    })
}

fn record(columns: &Columns, line: &str) {
    let values = fields(line);
    let (Some(app), Some(pid), Some(ms)) = (values.get(columns.app), values.get(columns.pid), values.get(columns.ms)) else { return };
    let (Ok(pid), Ok(ms)) = (pid.trim().parse::<u32>(), ms.trim().parse::<f64>()) else { return };
    if !(ms.is_finite() && ms > 0.05 && ms < 2000.0) { return; }
    let Ok(mut capture) = CAPTURE.lock() else { return };
    let frames = capture.frames.entry(pid).or_insert_with(|| Frames { app: app.trim().to_string(), times: VecDeque::new() });
    frames.times.push_back((Instant::now(), ms));
    while frames.times.len() > KEEP { frames.times.pop_front(); }
}

/// Starts the capture if nothing runs it (needs `ready`). It ends itself once no one has asked for a while.
fn ensure_running() {
    let ready = status().ready;
    let Ok(mut capture) = CAPTURE.lock() else { return };
    capture.last_asked = Some(Instant::now());
    if capture.running || !ready { return; }
    let Some(program) = exe() else { return };
    capture.running = true;
    capture.frames.clear();
    let generation = GENERATION.fetch_add(1, Ordering::Relaxed) + 1;
    drop(capture);
    tauri::async_runtime::spawn(async move {
        if let Err(error) = run(program, generation).await { crate::log::warn(&format!("[core] fps: PresentMon stopped ({error})")); }
        if let Ok(mut capture) = CAPTURE.lock() {
            if GENERATION.load(Ordering::Relaxed) == generation { capture.running = false; }
        }
    });
}

async fn run(program: PathBuf, generation: u64) -> Result<(), String> {
    use tokio::io::{AsyncBufReadExt, BufReader};
    let own = std::env::current_exe().ok().and_then(|path| path.file_name().map(|name| name.to_string_lossy().into_owned()))
        .unwrap_or_else(|| "Core.exe".into());
    let mut command = tokio::process::Command::new(program);
    command.args(["--output_stdout", "--no_console_stats", "--stop_existing_session", "--session_name", SESSION,
        "--exclude", "msedgewebview2.exe", "--exclude", "dwm.exe", "--exclude", &own])
        .stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null()).stdin(std::process::Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x0800_0000);
    let mut child = command.spawn().map_err(|error| error.to_string())?;
    let stdout = child.stdout.take().ok_or("No output")?;
    let mut lines = BufReader::new(stdout).lines();
    let mut layout: Option<Columns> = None;
    crate::log::info("[core] fps: PresentMon started");
    loop {
        let next = tokio::time::timeout(Duration::from_secs(2), lines.next_line()).await;
        let idle = CAPTURE.lock().map(|capture| capture.last_asked.is_none_or(|at| at.elapsed() > LEASE)).unwrap_or(true);
        if idle || GENERATION.load(Ordering::Relaxed) != generation { break; }
        match next {
            Err(_) => continue,
            Ok(Ok(Some(line))) => match &layout {
                None => layout = columns(&line),
                Some(columns) => record(columns, &line),
            },
            Ok(Ok(None)) | Ok(Err(_)) => break,
        }
    }
    let _ = child.kill().await;
    crate::log::info("[core] fps: PresentMon stopped (nothing shows the frame rate)");
    Ok(())
}

fn summary(frames: &Frames, pid: u32) -> Option<Reading> {
    let now = Instant::now();
    let recent: Vec<f64> = frames.times.iter().filter(|(at, _)| now.duration_since(*at) < Duration::from_millis(1500)).map(|(_, ms)| *ms).collect();
    if recent.len() < 3 { return None; }
    let mut window: Vec<f64> = frames.times.iter().filter(|(at, _)| now.duration_since(*at) < Duration::from_secs(5)).map(|(_, ms)| *ms).collect();
    let average = recent.iter().sum::<f64>() / recent.len() as f64;
    window.sort_by(|a, b| b.partial_cmp(a).unwrap_or(std::cmp::Ordering::Equal));
    let slowest = window.get(window.len() / 100).copied().unwrap_or(average).max(average);
    Some(Reading {
        fps: (1000.0 / average * 10.0).round() / 10.0,
        low: (1000.0 / slowest).round(),
        frame_ms: (average * 10.0).round() / 10.0,
        pid,
        app: frames.app.clone(),
    })
}

/// The frame rate of the game: the window in front when it presents frames, otherwise the busiest
/// presenter that isn't Core. Asking keeps the capture running.
pub fn reading() -> Option<Reading> {
    ensure_running();
    let front = crate::eternal::procs::foreground_pid();
    let own = std::process::id();
    let capture = CAPTURE.lock().ok()?;
    if let Some(found) = front.filter(|pid| *pid != own).and_then(|pid| capture.frames.get(&pid).and_then(|frames| summary(frames, pid))) {
        return Some(found);
    }
    capture.frames.iter().filter(|(pid, _)| **pid != own)
        .filter_map(|(pid, frames)| summary(frames, *pid))
        .max_by(|a, b| a.fps.partial_cmp(&b.fps).unwrap_or(std::cmp::Ordering::Equal))
}

#[allow(dead_code)]
fn now_secs() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_frame_time_column() {
        let header = "Application,ProcessID,SwapChainAddress,PresentRuntime,SyncInterval,PresentFlags,AllowsTearing,PresentMode,FrameType,CPUStartTime,MsBetweenSimulationStart,MsBetweenPresents,MsBetweenDisplayChange";
        let layout = columns(header).unwrap();
        assert_eq!((layout.app, layout.pid, layout.ms), (0, 1, 11));
        assert!(columns("Foo,Bar").is_none());
        assert_eq!(fields("a,\"b,c\",d"), vec!["a", "b,c", "d"]);
    }
}
