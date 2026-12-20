//! OptiScaler for a game (Core 1.4.0, OptiMenu / OptiFirstAndBlocked boards). Per game, the switch adds
//! OptiScaler's files to the folder of the game's program and turning it off takes out exactly what Core
//! added, putting back any file of the game's it had to set aside (kept as "<name>.core-backup").
//!
//! - OptiScaler comes from its official GitHub releases (optiscaler/OptiScaler), unpacked once per version
//!   into %LOCALAPPDATA%\Core\Tools\OptiScaler.
//! - Games with anti-cheat (found by its files in the game's folder) can't turn it on: anti-cheat can treat
//!   an injected DLL as cheating and ban the account.
//! - The settings (upscaler, quality, frame generation, sharpness) go into the OptiScaler.ini beside it,
//!   and count from the game's next start. Only the keys Core sets change; the rest stay as OptiScaler has them.
//! - What Core added is listed in CoreOptiScaler.json in that folder.

use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::sync::LazyLock;
use std::time::Duration;

const RELEASES: &str = "https://api.github.com/repos/optiscaler/OptiScaler/releases/latest";
const DOWNLOADS: &str = "https://github.com/optiscaler/OptiScaler/releases/download/";
const MANIFEST: &str = "CoreOptiScaler.json";
/// The name OptiScaler's DLL takes in the game's folder (its own default).
const PROXY: &str = "dxgi.dll";
const BACKUP: &str = ".core-backup";

static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| reqwest::Client::builder()
    .user_agent("Core (Eternal) OptiScaler setup")
    .timeout(Duration::from_secs(300))
    .build()
    .unwrap_or_default());

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Gpu { pub vendor: String, pub name: String, pub fsr4: bool }

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct State {
    /// Core found the game's program, so OptiScaler can go beside it.
    pub supported: bool,
    pub installed: bool,
    pub version: Option<String>,
    /// The anti-cheat found in the game's folder, which keeps OptiScaler off.
    pub anti_cheat: Option<String>,
    pub gpu: Gpu,
}

#[derive(Deserialize, Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    /// "fsr4" | "fsr31" | "xess" | "dlss"
    pub upscaler: String,
    /// "native" | "quality" | "balanced" | "performance" | "ultra"
    pub quality: String,
    /// "off" | "fsr" | "xess"
    pub framegen: String,
    /// 0–100
    pub sharpness: u8,
}

#[derive(Deserialize, Serialize, Default)]
struct Manifest { version: String, files: Vec<String>, backups: Vec<String> }

fn tools() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(|root| PathBuf::from(root).join("Core").join("Tools").join("OptiScaler"))
}

fn lower_name(path: &Path) -> String { path.file_name().map(|name| name.to_string_lossy().to_lowercase()).unwrap_or_default() }

/// Walks a folder breadth-first, at most `depth` levels and `limit` entries.
fn walk(root: &Path, depth: usize, limit: usize, mut visit: impl FnMut(&Path, bool) -> bool) {
    let mut queue = vec![(root.to_path_buf(), 0usize)];
    let mut seen = 0usize;
    while let Some((dir, level)) = queue.pop() {
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            seen += 1;
            if seen > limit { return; }
            let path = entry.path();
            let is_dir = entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false);
            if !visit(&path, is_dir) { return; }
            if is_dir && level + 1 < depth { queue.insert(0, (path, level + 1)); }
        }
    }
}

const ANTI_CHEATS: &[(&str, &str)] = &[
    ("easyanticheat", "Easy Anti-Cheat"), ("battleye", "BattlEye"), ("beservice", "BattlEye"), ("vgk.sys", "Vanguard"),
    ("vanguard", "Vanguard"), ("eaanticheat", "EA Anti-Cheat"), ("xigncode", "XIGNCODE3"), ("gameguard", "nProtect GameGuard"),
    ("nprotect", "nProtect GameGuard"), ("mhyprot", "miHoYo anti-cheat"), ("pnkbstr", "PunkBuster"), ("punkbuster", "PunkBuster"),
    ("faceit", "FACEIT"), ("anticheatexpert", "Anti-Cheat Expert"), ("denuvo-anticheat", "Denuvo Anti-Cheat"), ("equ8", "EQU8"),
];

fn anti_cheat(folder: &Path) -> Option<String> {
    let mut found = None;
    walk(folder, 4, 30_000, |path, _| {
        let name = lower_name(path);
        if let Some((_, label)) = ANTI_CHEATS.iter().find(|(needle, _)| name.contains(needle)) { found = Some(label.to_string()); return false; }
        true
    });
    found
}

/// The game's own program: Unreal's "-Win64-Shipping.exe" first, otherwise the largest program that isn't
/// a launcher, installer or crash reporter.
fn game_exe(folder: &Path) -> Option<PathBuf> {
    const SKIP: &[&str] = &["unins", "crash", "launcher", "setup", "redist", "vc_", "dxsetup", "prereq", "cefprocess", "helper", "report", "easyanticheat", "battleye", "updater"];
    let mut best: Option<(u8, u64, PathBuf)> = None;
    walk(folder, 5, 30_000, |path, is_dir| {
        if is_dir { return true; }
        let name = lower_name(path);
        if !name.ends_with(".exe") || SKIP.iter().any(|skip| name.contains(skip)) { return true; }
        let size = fs::metadata(path).map(|meta| meta.len()).unwrap_or(0);
        let rank = if name.ends_with("-win64-shipping.exe") { 2 } else { 1 };
        if best.as_ref().is_none_or(|(r, s, _)| (rank, size) > (*r, *s)) { best = Some((rank, size, path.to_path_buf())); }
        true
    });
    best.map(|(_, _, path)| path)
}

fn game_folder(app: &tauri::AppHandle, game: &str) -> Option<PathBuf> {
    use tauri::Manager;
    let found = crate::find_game(&app.state::<crate::store::AppState>(), game)?;
    let dir = PathBuf::from(found.install_dir?);
    dir.is_dir().then_some(dir)
}

#[cfg(windows)]
fn gpu() -> Gpu {
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ};
    const CLASS: &str = r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}";
    let value: Vec<u16> = "DriverDesc".encode_utf16().chain(Some(0)).collect();
    let names: Vec<String> = (0..16).filter_map(|index| {
        let key: Vec<u16> = format!(r"{CLASS}\{index:04}").encode_utf16().chain(Some(0)).collect();
        let mut buffer = [0u16; 256];
        let mut size = (buffer.len() * 2) as u32;
        let status = unsafe { RegGetValueW(HKEY_LOCAL_MACHINE, key.as_ptr(), value.as_ptr(), RRF_RT_REG_SZ,
            std::ptr::null_mut(), buffer.as_mut_ptr().cast(), &mut size) };
        if status != 0 { return None; }
        let end = buffer.iter().position(|unit| *unit == 0).unwrap_or(buffer.len());
        Some(String::from_utf16_lossy(&buffer[..end]))
    }).collect();
    let pick = names.iter().find(|name| { let l = name.to_lowercase(); l.contains("radeon") || l.contains("geforce") || l.contains("nvidia") || l.contains("arc") })
        .or(names.first()).cloned().unwrap_or_default();
    let lower = pick.to_lowercase();
    let vendor = if lower.contains("nvidia") || lower.contains("geforce") { "nvidia" } else if lower.contains("radeon") || lower.contains("amd") { "amd" }
        else if lower.contains("intel") || lower.contains("arc") { "intel" } else { "other" };
    // FSR 4 runs on Radeon RX 9000 cards (RDNA 4).
    let fsr4 = vendor == "amd" && lower.split_whitespace().any(|word| word.len() == 4 && word.starts_with('9') && word.chars().all(|ch| ch.is_ascii_digit()));
    Gpu { vendor: vendor.into(), name: pick, fsr4 }
}
#[cfg(not(windows))]
fn gpu() -> Gpu { Gpu::default() }

fn read_manifest(folder: &Path) -> Option<Manifest> {
    serde_json::from_str(&fs::read_to_string(folder.join(MANIFEST)).ok()?).ok()
}

/// The game's own program, as Core finds it in the game's folder.
pub(crate) fn program_of(app: &tauri::AppHandle, game: &str) -> Option<PathBuf> {
    game_exe(&game_folder(app, game)?)
}

pub fn state(app: &tauri::AppHandle, game: &str) -> State {
    let gpu = gpu();
    let Some(root) = game_folder(app, game) else { return State { gpu, ..State::default() } };
    let target = game_exe(&root).and_then(|exe| exe.parent().map(Path::to_path_buf));
    let manifest = target.as_deref().and_then(read_manifest);
    State {
        supported: target.is_some(),
        installed: manifest.is_some(),
        version: manifest.map(|m| m.version),
        anti_cheat: anti_cheat(&root),
        gpu,
    }
}

fn safe(path: &Path) -> bool {
    !path.as_os_str().is_empty() && path.components().all(|part| matches!(part, Component::Normal(_)))
}

/// Downloads and unpacks the latest release once; returns its folder and version.
async fn release() -> Result<(PathBuf, String), String> {
    let root = tools().ok_or("No place for Core's tools")?;
    let latest: serde_json::Value = CLIENT.get(RELEASES).header("Accept", "application/vnd.github+json").send().await
        .map_err(|_| "GitHub didn't answer".to_string())?
        .json().await.map_err(|_| "GitHub's answer was unreadable".to_string())?;
    let version: String = latest.get("tag_name").and_then(|tag| tag.as_str()).unwrap_or("latest")
        .chars().filter(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '-' | '_')).take(40).collect();
    let unpacked = root.join(&version);
    if unpacked.join("OptiScaler.dll").is_file() { return Ok((unpacked, version)); }
    let asset = latest.get("assets").and_then(|assets| assets.as_array()).and_then(|assets| assets.iter().find(|asset| {
        let name = asset.get("name").and_then(|name| name.as_str()).unwrap_or("").to_ascii_lowercase();
        name.contains("optiscaler") && name.ends_with(".7z")
    })).ok_or("No OptiScaler download in its release")?;
    let url = asset.get("browser_download_url").and_then(|url| url.as_str()).ok_or("No OptiScaler download")?;
    if !url.starts_with(DOWNLOADS) { return Err("Unexpected download address".into()); }
    let bytes = CLIENT.get(url).send().await.map_err(|_| "The download didn't start".to_string())?
        .bytes().await.map_err(|_| "The download didn't finish".to_string())?;
    if bytes.len() > 512 * 1024 * 1024 { return Err("The download is too large".into()); }
    let staging = root.join(format!("{version}.partial"));
    let _ = fs::remove_dir_all(&staging);
    fs::create_dir_all(&staging).map_err(|error| error.to_string())?;
    let archive = staging.join("release.7z");
    fs::write(&archive, &bytes).map_err(|error| error.to_string())?;
    let out = staging.join("files");
    let target = out.clone();
    tauri::async_runtime::spawn_blocking(move || unpack(&archive, &target)).await.map_err(|_| "Unpacking stopped".to_string())??;
    // An archive that wraps everything in one folder: use that folder.
    let mut top = out.clone();
    if !top.join("OptiScaler.dll").is_file() {
        let only: Vec<PathBuf> = fs::read_dir(&out).map_err(|error| error.to_string())?.flatten().map(|entry| entry.path()).collect();
        if only.len() == 1 && only[0].join("OptiScaler.dll").is_file() { top = only[0].clone(); }
    }
    if !top.join("OptiScaler.dll").is_file() { return Err("The release has no OptiScaler.dll".into()); }
    let _ = fs::remove_dir_all(&unpacked);
    fs::rename(&top, &unpacked).map_err(|error| error.to_string())?;
    let _ = fs::remove_dir_all(&staging);
    crate::log::info(&format!("[core] optiscaler: release {version} unpacked"));
    Ok((unpacked, version))
}

fn unpack(archive: &Path, out: &Path) -> Result<(), String> {
    let file = fs::File::open(archive).map_err(|error| error.to_string())?;
    let mut reader = sevenz_rust2::ArchiveReader::new_with_memory_limit(file, sevenz_rust2::Password::empty(), 512 * 1024)
        .map_err(|_| "The download isn't a 7-Zip archive".to_string())?;
    reader.set_thread_count(1);
    if reader.archive().files.len() > 2000 { return Err("The archive is too large".into()); }
    let mut written: u64 = 0;
    reader.for_each_entries(|entry, input| {
        let relative = PathBuf::from(entry.name().replace('\\', "/"));
        if !safe(&relative) || entry.is_anti_item() { return Err(io::Error::other("unsafe path").into()); }
        let path = out.join(&relative);
        if entry.is_directory() {
            fs::create_dir_all(&path)?;
            return Ok(true);
        }
        if let Some(parent) = path.parent() { fs::create_dir_all(parent)?; }
        let mut file = fs::File::create(&path)?;
        written += io::copy(input, &mut file)?;
        if written > 1024 * 1024 * 1024 { return Err(io::Error::other("too large").into()); }
        Ok(true)
    }).map_err(|error| format!("Unpacking failed ({error})"))
}

/// The release's files that go beside the game: its DLLs (OptiScaler.dll as dxgi.dll), its ini, and the
/// folders of runtimes it ships; never its scripts, readmes or licences.
fn release_files(release: &Path) -> Vec<(PathBuf, PathBuf)> {
    let mut files = Vec::new();
    walk(release, 4, 5000, |path, is_dir| {
        if is_dir { return true; }
        let Ok(relative) = path.strip_prefix(release) else { return true };
        let lower = relative.to_string_lossy().to_lowercase().replace('\\', "/");
        if lower.starts_with("licenses/") || lower.starts_with("licences/") { return true; }
        let keep = [".dll", ".ini", ".json", ".dat", ".bin"].iter().any(|ext| lower.ends_with(ext));
        if !keep || lower == MANIFEST.to_lowercase() { return true; }
        let target = if lower == "optiscaler.dll" { PathBuf::from(PROXY) } else { relative.to_path_buf() };
        files.push((path.to_path_buf(), target));
        true
    });
    files
}

pub async fn install(app: &tauri::AppHandle, game: &str) -> Result<State, String> {
    let root = game_folder(app, game).ok_or("Core can't find this game's folder")?;
    if let Some(found) = anti_cheat(&root) { return Err(format!("This game uses {found}, so OptiScaler stays off")); }
    let folder = game_exe(&root).and_then(|exe| exe.parent().map(Path::to_path_buf)).ok_or("Core can't find this game's program")?;
    if read_manifest(&folder).is_some() { return Ok(state(app, game)); }
    let (release, version) = release().await?;
    let mut manifest = Manifest { version, files: Vec::new(), backups: Vec::new() };
    let result = (|| -> Result<(), String> {
        for (source, relative) in release_files(&release) {
            let target = folder.join(&relative);
            let name = relative.to_string_lossy().replace('\\', "/");
            if target.exists() {
                // The ini a player already tuned stays; a game's own file is set aside, never overwritten.
                if name.eq_ignore_ascii_case("OptiScaler.ini") { continue; }
                let backup = PathBuf::from(format!("{}{BACKUP}", target.display()));
                if backup.exists() { return Err(format!("{name} already has a backup beside it; Core leaves this game alone")); }
                fs::rename(&target, &backup).map_err(|_| format!("{name} is in use; close the game and try again"))?;
                manifest.backups.push(name.clone());
            }
            if let Some(parent) = target.parent() { fs::create_dir_all(parent).map_err(|error| error.to_string())?; }
            fs::copy(&source, &target).map_err(|error| format!("Couldn't copy {name} ({error})"))?;
            manifest.files.push(name);
        }
        Ok(())
    })();
    let written = serde_json::to_string_pretty(&manifest).map_err(|error| error.to_string())
        .and_then(|text| fs::write(folder.join(MANIFEST), text).map_err(|error| error.to_string()));
    if let Err(error) = result.and(written) {
        let _ = undo(&folder, &manifest);
        let _ = fs::remove_file(folder.join(MANIFEST));
        return Err(error);
    }
    crate::log::info(&format!("[core] optiscaler: added to {} ({} files)", folder.display(), manifest.files.len()));
    Ok(state(app, game))
}

/// Takes out what Core added and puts back what it set aside.
fn undo(folder: &Path, manifest: &Manifest) -> Result<(), String> {
    let mut failed = None;
    for name in &manifest.files {
        let relative = PathBuf::from(name);
        if !safe(&relative) { continue; }
        if let Err(error) = fs::remove_file(folder.join(&relative)) {
            if error.kind() != io::ErrorKind::NotFound { failed = Some(format!("{name} is in use; close the game and try again")); }
        }
    }
    for name in &manifest.backups {
        let relative = PathBuf::from(name);
        if !safe(&relative) { continue; }
        let target = folder.join(&relative);
        let backup = PathBuf::from(format!("{}{BACKUP}", target.display()));
        if backup.exists() && !target.exists() { let _ = fs::rename(&backup, &target); }
    }
    failed.map_or(Ok(()), Err)
}

pub fn remove(app: &tauri::AppHandle, game: &str) -> Result<State, String> {
    let root = game_folder(app, game).ok_or("Core can't find this game's folder")?;
    let folder = game_exe(&root).and_then(|exe| exe.parent().map(Path::to_path_buf)).ok_or("Core can't find this game's program")?;
    let Some(manifest) = read_manifest(&folder) else { return Ok(state(app, game)) };
    undo(&folder, &manifest)?;
    // The ini Core added goes with it; one the player had before stays (it isn't in the list).
    fs::remove_file(folder.join(MANIFEST)).map_err(|error| error.to_string())?;
    crate::log::info(&format!("[core] optiscaler: taken out of {}", folder.display()));
    Ok(state(app, game))
}

/// Sets `key` in `[section]`, adding either when missing; everything else stays as it was.
fn set_ini(text: &str, section: &str, key: &str, value: &str) -> String {
    let mut lines: Vec<String> = text.lines().map(str::to_string).collect();
    let header = format!("[{section}]");
    let start = lines.iter().position(|line| line.trim().eq_ignore_ascii_case(&header));
    let Some(start) = start else {
        if lines.last().is_some_and(|line| !line.trim().is_empty()) { lines.push(String::new()); }
        lines.push(header);
        lines.push(format!("{key}={value}"));
        return lines.join("\r\n") + "\r\n";
    };
    let end = lines.iter().enumerate().skip(start + 1).find(|(_, line)| line.trim_start().starts_with('[')).map(|(at, _)| at).unwrap_or(lines.len());
    let existing = (start + 1..end).find(|at| {
        let line = lines[*at].trim_start();
        !line.starts_with(';') && line.split('=').next().is_some_and(|name| name.trim().eq_ignore_ascii_case(key))
    });
    match existing {
        Some(at) => lines[at] = format!("{key}={value}"),
        None => lines.insert(end, format!("{key}={value}")),
    }
    lines.join("\r\n") + "\r\n"
}

pub fn configure(app: &tauri::AppHandle, game: &str, choice: &Choice) -> Result<(), String> {
    let root = game_folder(app, game).ok_or("Core can't find this game's folder")?;
    let folder = game_exe(&root).and_then(|exe| exe.parent().map(Path::to_path_buf)).ok_or("Core can't find this game's program")?;
    if read_manifest(&folder).is_none() { return Err("OptiScaler isn't on for this game".into()); }
    let path = folder.join("OptiScaler.ini");
    let mut text = fs::read_to_string(&path).unwrap_or_default();
    let (dx11, dx12, vulkan) = match choice.upscaler.as_str() {
        "xess" => ("xess", "xess", "xess"),
        "dlss" => ("dlss", "dlss", "dlss"),
        _ => ("fsr31_12", "fsr31", "fsr31"),
    };
    text = set_ini(&text, "Upscalers", "Dx11Upscaler", dx11);
    text = set_ini(&text, "Upscalers", "Dx12Upscaler", dx12);
    text = set_ini(&text, "Upscalers", "VulkanUpscaler", vulkan);
    text = set_ini(&text, "FSR", "Fsr4Update", if choice.upscaler == "fsr4" { "true" } else { "auto" });
    let ratio = match choice.quality.as_str() { "native" => "1.0", "balanced" => "1.7", "performance" => "2.0", "ultra" => "3.0", _ => "1.5" };
    text = set_ini(&text, "QualityOverrides", "QualityRatioOverrideEnabled", "true");
    for key in ["QualityRatioDLAA", "QualityRatioUltraQuality", "QualityRatioQuality", "QualityRatioBalanced", "QualityRatioPerformance", "QualityRatioUltraPerformance"] {
        text = set_ini(&text, "QualityOverrides", key, ratio);
    }
    let (enabled, kind) = match choice.framegen.as_str() { "fsr" => ("true", "optifg"), "xess" => ("true", "xefg"), _ => ("false", "nofg") };
    text = set_ini(&text, "FrameGen", "Enabled", enabled);
    text = set_ini(&text, "FrameGen", "FGType", kind);
    text = set_ini(&text, "Sharpness", "OverrideSharpness", "true");
    text = set_ini(&text, "Sharpness", "Sharpness", &format!("{:.2}", f64::from(choice.sharpness.min(100)) / 100.0));
    fs::write(&path, text).map_err(|error| error.to_string())?;
    crate::log::info(&format!("[core] optiscaler: settings saved for {game} ({}, {}, frame gen {})", choice.upscaler, choice.quality, choice.framegen));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ini_keys_change_in_place() {
        let text = "[Upscalers]\r\nDx12Upscaler=auto\r\n; Dx11Upscaler=fsr22\r\n[Sharpness]\r\nSharpness=auto\r\n";
        let out = set_ini(text, "Upscalers", "Dx12Upscaler", "fsr31");
        assert!(out.contains("Dx12Upscaler=fsr31") && !out.contains("Dx12Upscaler=auto"));
        let out = set_ini(&out, "Upscalers", "Dx11Upscaler", "xess");
        assert!(out.contains("; Dx11Upscaler=fsr22") && out.contains("Dx11Upscaler=xess"));
        let out = set_ini(&out, "FrameGen", "FGType", "nofg");
        assert!(out.ends_with("[FrameGen]\r\nFGType=nofg\r\n"));
    }

    #[test]
    fn paths_stay_inside() {
        assert!(safe(Path::new("D3D12_Optiscaler/D3D12Core.dll")));
        assert!(!safe(Path::new("../evil.dll")));
        assert!(!safe(Path::new("")));
    }
}
