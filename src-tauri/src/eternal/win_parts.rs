//! Core 4.1.0 (drawing 120): Settings › System › Windows parts, and the question before a game.
//!
//! The list, where each file comes from, its SHA-256 and how it is installed are Aster's (game_tools.rs). Here: what each part is
//! in everyday words' order, which of his games need it, and installing only the one he pressed for. Nothing is installed
//! without a press and Windows' own prompt; Aster's elevated copy checks each file against its pinned SHA-256 before it runs,
//! and a file that differs is never written to disk, let alone run.
//!
//! What a game needs is read from its own programs: the libraries each .exe asks Windows for by name (`imports`), the .NET
//! version beside it, and XNA's name in a managed one. A library that comes in the game's own folder is not missing. Only
//! files are read, nothing is opened, started or sent; an anti-cheat game is read the same way, from outside.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::AppHandle;

pub mod rules {
    /// The rows of the page, in its order.
    pub const PARTS: [&str; 7] = ["vc", "directx", "dotnet", "openal", "xna", "physx", "directplay"];

    /// The row a package of Aster's list belongs to.
    pub fn part_of(package: &str) -> Option<&'static str> {
        PARTS.iter().find(|part| match **part { "vc" => package.starts_with("vc2") || package.starts_with("vc14"), "dotnet" => package.starts_with("dotnet-"), other => other == package }).copied()
    }

    /// The package a library comes from, for a 64-bit or a 32-bit program. None: part of Windows, or the game's own.
    pub fn package_for(library: &str, x64: bool) -> Option<String> {
        let name = library.to_ascii_lowercase();
        let name = name.strip_suffix(".dll")?;
        let arch = if x64 { "x64" } else { "x86" };
        for (number, year) in [("80", "vc2005"), ("90", "vc2008"), ("100", "vc2010"), ("110", "vc2012"), ("120", "vc2013"), ("140", "vc14")] {
            let runtime = ["msvcr", "msvcp", "mfc", "mfcm", "atl", "vcomp", "vcamp", "concrt", "vcruntime", "vccorlib"].iter().any(|kind| {
                name.strip_prefix(kind).is_some_and(|rest| rest == number || rest == format!("{number}u") || rest.strip_prefix(number).is_some_and(|rest| matches!(rest, "_1" | "_2" | "_atomic_wait" | "_codecvt_ids" | "_threads")))
            });
            if runtime { return Some(format!("{year}-{arch}")); }
        }
        let numbered = |prefix: &str| name.strip_prefix(prefix).is_some_and(|rest| !rest.is_empty() && rest.bytes().all(|byte| byte.is_ascii_digit()));
        if name == "d3dx10" || ["d3dx9_", "d3dx10_", "d3dx11_", "d3dcsx_", "xinput1_", "x3daudio1_", "xactengine2_", "xactengine3_", "xapofx1_", "xaudio2_"].iter().any(|prefix| numbered(prefix))
            || (numbered("d3dcompiler_") && name != "d3dcompiler_46" && name != "d3dcompiler_47") {
            // Windows 8 and later carry these themselves.
            if matches!(name, "xinput1_4" | "xaudio2_8" | "xaudio2_9") { return None; }
            return Some("directx".into());
        }
        match name { "openal32" => Some("openal".into()), "dplayx" | "dpnet" => Some("directplay".into()), "physxloader" | "physxcore" => Some("physx".into()), _ => None }
    }

    /// The .NET a program says it needs, in its .runtimeconfig.json.
    pub fn dotnet_for(config: &str) -> Option<String> {
        let value: serde_json::Value = serde_json::from_str(config.trim_start_matches('\u{feff}')).ok()?;
        let options = value.get("runtimeOptions")?;
        let one = options.get("framework").into_iter().chain(options.get("frameworks").and_then(serde_json::Value::as_array).into_iter().flatten())
            .find(|framework| framework.get("name").and_then(serde_json::Value::as_str) == Some("Microsoft.WindowsDesktop.App"))?;
        let major = one.get("version")?.as_str()?.split('.').next()?.parse::<u32>().ok()?;
        (8..=10).contains(&major).then(|| format!("dotnet-{major}"))
    }

    #[derive(Debug, Default, PartialEq)]
    pub struct Asks { pub x64: bool, pub libraries: Vec<String>, pub managed: bool }

    /// The libraries a program asks Windows for by name, out of its import table (and the ones it loads later). None: not a
    /// program, or one that can't be read.
    pub fn imports(read: &mut dyn FnMut(u64, usize) -> Option<Vec<u8>>) -> Option<Asks> {
        fn u16_at(bytes: &[u8], at: usize) -> Option<u16> { Some(u16::from_le_bytes(bytes.get(at..at + 2)?.try_into().ok()?)) }
        fn u32_at(bytes: &[u8], at: usize) -> Option<u32> { Some(u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?)) }
        let start = read(0, 64)?;
        if start.get(..2)? != b"MZ" { return None; }
        let pe = u64::from(u32_at(&start, 0x3c)?);
        let head = read(pe, 24)?;
        if head.get(..4)? != b"PE\0\0" { return None; }
        let (count, size) = (usize::from(u16_at(&head, 6)?), usize::from(u16_at(&head, 20)?));
        if count > 96 || !(96..=512).contains(&size) { return None; }
        let optional = read(pe + 24, size)?;
        let x64 = match u16_at(&optional, 0)? { 0x20b => true, 0x10b => false, _ => return None };
        let directories = if x64 { 112 } else { 96 };
        let directory = |index: usize| (u32_at(&optional, directories + index * 8).unwrap_or(0), u32_at(&optional, directories + index * 8 + 4).unwrap_or(0));
        let table = read(pe + 24 + size as u64, count * 40)?;
        let sections: Vec<(u32, u32, u32)> = (0..count).filter_map(|at| {
            let section = table.get(at * 40..at * 40 + 40)?;
            Some((u32_at(section, 12)?, u32_at(section, 8)?.max(u32_at(section, 16)?), u32_at(section, 20)?))
        }).collect();
        let place = |address: u32| sections.iter().find(|(start, length, _)| address >= *start && address - start < *length).map(|(start, _, file)| u64::from(address - start) + u64::from(*file));
        let mut out = Asks { x64, libraries: Vec::new(), managed: directory(14).0 != 0 };
        for (index, step, name_at) in [(1usize, 20usize, 12usize), (13, 32, 4)] {
            let (address, _) = directory(index);
            if address == 0 { continue; }
            let Some(at) = place(address) else { continue };
            for entry in 0..512u64 {
                let Some(row) = read(at + entry * step as u64, step) else { break };
                let Some(name) = u32_at(&row, name_at).filter(|name| *name != 0) else { break };
                let Some(text) = place(name).and_then(|at| read(at, 80)) else { continue };
                let text: Vec<u8> = text.into_iter().take_while(|byte| *byte != 0).collect();
                if let Ok(text) = String::from_utf8(text) { if text.len() > 4 && text.is_ascii() && !out.libraries.contains(&text) { out.libraries.push(text); } }
            }
        }
        Some(out)
    }

    /// Programs that come with a game and aren't it: installers, crash reporters, the runtimes' own setups.
    pub fn aside(file: &str) -> bool {
        let name = file.to_ascii_lowercase();
        ["unins", "setup", "install", "redist", "vcredist", "vc_redist", "dxsetup", "dotnet", "crash", "report", "launcherhelper", "easyanticheat", "battleye", "beservice", "touchup", "cleanup", "physx_", "oalinst"]
            .iter().any(|word| name.contains(word))
    }

    /// Folders that hold installers, not the game.
    pub fn aside_folder(name: &str) -> bool {
        let name = name.to_ascii_lowercase();
        name.starts_with('.') || ["_commonredist", "commonredist", "redist", "_redist", "redistributables", "__installer", "directx", "vcredist", "support", "easyanticheat", "battleye", "mods", "backup"].contains(&name.as_str())
    }

    #[derive(Clone, Copy, Debug, PartialEq)]
    pub enum Standing { InPlace, Missing, Update, Restart, NotNeeded }

    /// Only what one of his games needs is called missing.
    pub fn standing(absent: bool, needed: bool, older_there: bool, waits: bool) -> Standing {
        if waits { Standing::Restart } else if !absent { Standing::InPlace } else if older_there { Standing::Update } else if needed { Standing::Missing } else { Standing::NotNeeded }
    }
}

use rules::Standing;

// ---- What a game asks for ----

/// The most files looked at in one game, and how deep.
const MOST: usize = 40;
const DEEP: usize = 5;

fn library_here(folders: &BTreeSet<PathBuf>, library: &str) -> bool { folders.iter().any(|folder| folder.join(library).is_file()) }

fn asks_of(path: &Path) -> Option<rules::Asks> {
    let mut file = std::fs::File::open(path).ok()?;
    rules::imports(&mut |at, length| {
        file.seek(SeekFrom::Start(at)).ok()?;
        let mut bytes = Vec::with_capacity(length);
        (&mut file).take(length as u64).read_to_end(&mut bytes).ok()?;
        (bytes.len() == length || length == 80).then_some(bytes)
    })
}

/// A managed program that names XNA: its text holds the assembly's name.
fn names_xna(path: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(path) else { return false };
    if meta.len() > 32 * 1024 * 1024 { return false; }
    std::fs::read(path).is_ok_and(|bytes| { let word = b"Microsoft.Xna.Framework"; bytes.windows(word.len()).any(|part| part == word) })
}

/// A package, and the libraries of it the game asks for (with whether the program is 64-bit). None for what isn't asked by library.
pub type Needs = BTreeMap<String, BTreeSet<(String, bool)>>;

/// The packages the programs in this folder need and don't bring. `first`: the program he starts, looked at before the rest.
pub fn packages_in(folder: &Path, first: Option<&Path>) -> Needs {
    let mut programs: Vec<PathBuf> = first.filter(|path| path.is_file()).map(Path::to_path_buf).into_iter().collect();
    let (mut waiting, mut looked) = (vec![(folder.to_path_buf(), 0usize)], 0);
    while let Some((folder, depth)) = waiting.pop() {
        looked += 1;
        if looked > 400 || programs.len() >= MOST { break; }
        let Ok(there) = std::fs::read_dir(&folder) else { continue };
        for entry in there.flatten() {
            let (path, name) = (entry.path(), entry.file_name().to_string_lossy().into_owned());
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_dir() { if depth < DEEP && !rules::aside_folder(&name) { waiting.push((path, depth + 1)); } }
            else if name.to_ascii_lowercase().ends_with(".exe") && !rules::aside(&name) && programs.len() < MOST && !programs.contains(&path) { programs.push(path); }
        }
    }
    let mut out = Needs::new();
    let folders: BTreeSet<PathBuf> = programs.iter().filter_map(|path| path.parent().map(Path::to_path_buf)).collect();
    for program in &programs {
        let Some(asks) = asks_of(program) else { continue };
        for library in &asks.libraries {
            if let Some(package) = rules::package_for(library, asks.x64) { if !library_here(&folders, library) { out.entry(package).or_default().insert((library.to_ascii_lowercase(), asks.x64)); } }
        }
        if asks.managed && !library_here(&folders, "Microsoft.Xna.Framework.dll") && !library_here(&folders, "FNA.dll") && !library_here(&folders, "MonoGame.Framework.dll") && names_xna(program) { out.entry("xna".into()).or_default(); }
        if let Some(package) = std::fs::read_to_string(program.with_extension("runtimeconfig.json")).ok().as_deref().and_then(rules::dotnet_for) {
            // A program that carries its own .NET has hostfxr beside it.
            if !library_here(&folders, "hostfxr.dll") { out.entry(package).or_default(); }
        }
    }
    out
}

/// What each game needs, kept while Core runs; an update of the game changes its folder's or program's date.
static KNOWN: Mutex<Option<HashMap<String, (std::time::SystemTime, Needs)>>> = Mutex::new(None);

fn needs(game: &crate::model::Game) -> Needs {
    if !game.installed || game.is_app() || game.emulation_platform.is_some() || game.site.is_some() { return Needs::new(); }
    let program = match &game.launch { crate::model::Launch::Exe { path, .. } => Some(PathBuf::from(path)), _ => None };
    let Some(folder) = game.install_dir.as_deref().map(PathBuf::from).filter(|folder| folder.components().count() > 1)
        .or_else(|| program.as_deref().and_then(Path::parent).filter(|folder| folder.components().count() > 1).map(Path::to_path_buf)) else { return Needs::new() };
    let date = [Some(folder.as_path()), program.as_deref()].into_iter().flatten().filter_map(|path| std::fs::metadata(path).ok()?.modified().ok()).max().unwrap_or(std::time::UNIX_EPOCH);
    {
        let known = KNOWN.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((at, found)) = known.as_ref().and_then(|known| known.get(&game.id)) { if *at == date { return found.clone(); } }
    }
    let found = packages_in(&folder, program.as_deref());
    KNOWN.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashMap::new).insert(game.id.clone(), (date, found.clone()));
    found
}

/// Whether Windows has none of it where this game looks. A package counts as missing for Aster when any of its many libraries is (the
/// old DirectX has over a hundred), but a game that asks only for ones that are there doesn't lack it.
fn lacking(libraries: &BTreeSet<(String, bool)>) -> bool { libraries.is_empty() || libraries.iter().any(|(library, x64)| !in_windows(library, *x64)) }

#[cfg(windows)]
fn in_windows(library: &str, x64: bool) -> bool {
    let place = crate::install_trust::windows_folder().join(if x64 { "System32" } else { "SysWOW64" }).join(library);
    // While DirectPlay is off, Windows keeps a small stand-in of this name.
    std::fs::metadata(place).is_ok_and(|file| library != "dplayx.dll" || file.len() > 64 * 1024)
}
#[cfg(not(windows))]
fn in_windows(_: &str, _: bool) -> bool { false }

/// Who needs a package, and whether any of them doesn't find it.
#[derive(Default)]
struct Wanted { games: Vec<String>, lacks: bool }

// ---- The page and the question ----

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Part {
    pub id: &'static str,
    /// inPlace, missing, update, restart, notNeeded
    pub standing: &'static str,
    /// The packages an Install of this row puts in.
    pub packages: Vec<&'static str>,
    pub bytes: u64,
    /// His games that need it, by name.
    pub games: Vec<String>,
}

fn word(standing: Standing) -> &'static str {
    match standing { Standing::InPlace => "inPlace", Standing::Missing => "missing", Standing::Update => "update", Standing::Restart => "restart", Standing::NotNeeded => "notNeeded" }
}

/// Aster's packages with what this PC has of them: (id, size, there, waits for a restart, an older one there).
fn packages() -> Vec<crate::game_tools::CorePart> { crate::game_tools::core_parts() }

fn rows(all: &[crate::game_tools::CorePart], needed: &BTreeMap<String, Wanted>) -> Vec<Part> {
    rules::PARTS.iter().filter_map(|id| {
        let mine: Vec<&crate::game_tools::CorePart> = all.iter().filter(|package| rules::part_of(package.id) == Some(id)).collect();
        if mine.is_empty() { return None; }
        let each: Vec<(Standing, &crate::game_tools::CorePart)> = mine.iter().map(|package| {
            let wanted = needed.get(package.id);
            let there = package.there || wanted.is_some_and(|wanted| !wanted.lacks);
            (rules::standing(!there, wanted.is_some(), package.older, package.waits), *package)
        }).collect();
        // The row says the one thing that matters most.
        let standing = [Standing::Missing, Standing::Restart, Standing::Update].into_iter().find(|what| each.iter().any(|(one, _)| one == what))
            .unwrap_or(if each.iter().any(|(one, _)| *one == Standing::InPlace) { Standing::InPlace } else { Standing::NotNeeded });
        let take: Vec<&crate::game_tools::CorePart> = each.iter().filter(|(one, _)| match standing {
            Standing::Missing | Standing::Update => matches!(one, Standing::Missing | Standing::Update), Standing::NotNeeded => *one == Standing::NotNeeded, _ => false }).map(|(_, package)| *package).collect();
        let mut games: Vec<String> = mine.iter().flat_map(|package| needed.get(package.id).map(|wanted| wanted.games.clone()).unwrap_or_default()).collect();
        games.sort(); games.dedup();
        Some(Part { id, standing: word(standing), packages: take.iter().map(|package| package.id).collect(), bytes: take.iter().map(|package| package.size).sum(), games })
    }).collect()
}

fn library(app: &AppHandle) -> Vec<crate::model::Game> {
    use tauri::Manager;
    let state = app.state::<crate::store::AppState>();
    let cache = state.cache.lock().unwrap_or_else(|e| e.into_inner());
    cache.library.iter().filter(|game| game.installed && !game.is_app() && game.emulation_platform.is_none()).cloned().collect()
}

/// Every part, with the games that need it. Reads his games' programs the first time: a few seconds for a big library.
#[tauri::command(async)]
pub fn parts_list(app: AppHandle) -> Vec<Part> {
    let all = packages();
    if all.is_empty() { return Vec::new(); }
    let mut needed: BTreeMap<String, Wanted> = BTreeMap::new();
    for game in library(&app) { for (package, libraries) in needs(&game) { let wanted = needed.entry(package).or_default(); wanted.games.push(game.name.clone()); wanted.lacks |= lacking(&libraries); } }
    let rows = rows(&all, &needed);
    crate::log::info(&format!("[core:parts] {}", rows.iter().map(|row| format!("{} {} ({} games)", row.id, row.standing, row.games.len())).collect::<Vec<_>>().join(", ")));
    rows
}

/// What this game needs that isn't there, before it starts. Empty: start it.
#[tauri::command(async)]
pub fn parts_for_game(app: AppHandle, id: String) -> Vec<Part> {
    use tauri::Manager;
    let state = app.state::<crate::store::AppState>();
    let Some(game) = crate::find_game(&state, &id) else { return Vec::new() };
    let wanted = needs(&game);
    if wanted.is_empty() { return Vec::new(); }
    let needed = wanted.into_iter().map(|(package, libraries)| (package, Wanted { games: vec![game.name.clone()], lacks: lacking(&libraries) })).collect();
    rows(&packages(), &needed).into_iter().filter(|row| row.standing == "missing").collect()
}

/// The packages he pressed Install for; None: whatever Aster's own row asks (everything missing).
static ONLY: Mutex<Option<Vec<String>>> = Mutex::new(None);
/// Files that weren't the pinned ones, in the last run.
static REFUSED: Mutex<Vec<&'static str>> = Mutex::new(Vec::new());

/// game_tools.rs `start`: whether this package is part of what was asked for.
pub(crate) fn asked_for(package: &str) -> bool { ONLY.lock().unwrap_or_else(|e| e.into_inner()).as_ref().is_none_or(|only| only.iter().any(|one| one == package)) }
/// game_tools.rs `start`: a file didn't match its pinned SHA-256. It was never written, so nothing is left of it.
pub(crate) fn refused(package: &'static str) {
    crate::log::warn(&format!("[core:parts] {package}: the file isn't the one its maker published; not kept, not run"));
    REFUSED.lock().unwrap_or_else(|e| e.into_inner()).push(package);
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Installed { pub ok: bool, pub restart: bool, pub canceled: bool, pub why: Option<&'static str> }

/// Installs these packages and no others, after Windows' own prompt. Progress: Aster's "game-tools-progress".
#[tauri::command]
pub async fn parts_install(app: AppHandle, packages: Vec<String>) -> Result<Installed, String> {
    let known: Vec<String> = packages.into_iter().filter(|id| rules::part_of(id).is_some()).collect();
    if known.is_empty() { return Err("nothing".into()); }
    {
        let mut only = ONLY.lock().unwrap_or_else(|e| e.into_inner());
        if only.is_some() { return Ok(Installed { ok: false, restart: false, canceled: false, why: Some("busy") }); }
        *only = Some(known);
    }
    REFUSED.lock().unwrap_or_else(|e| e.into_inner()).clear();
    let outcome = crate::game_tools::game_tools_install(app).await;
    *ONLY.lock().unwrap_or_else(|e| e.into_inner()) = None;
    let refused = !REFUSED.lock().unwrap_or_else(|e| e.into_inner()).is_empty();
    Ok(match outcome {
        Ok(outcome) => {
            let said = serde_json::to_value(&outcome).unwrap_or_default();
            let failed = said["failed"].as_array().is_some_and(|failed| !failed.is_empty());
            let canceled = said["canceled"] == true;
            Installed { ok: !failed && !canceled && !refused, restart: said["restartRequired"] == true, canceled, why: if refused { Some("refused") } else if failed { Some("failed") } else { None } }
        }
        Err(error) => Installed { ok: false, restart: false, canceled: false, why: Some(if error.contains("permission") { "declined" } else if error.contains("already") { "busy" } else { "failed" }) },
    })
}

#[cfg(test)]
mod tests {
    use super::rules::*;

    #[test]
    fn libraries_name_their_package() {
        let of = |name: &str, x64| package_for(name, x64);
        assert_eq!(of("MSVCR100.dll", false).as_deref(), Some("vc2010-x86"));
        assert_eq!(of("VCRUNTIME140_1.dll", true).as_deref(), Some("vc14-x64"));
        assert_eq!(of("MSVCP140.dll", true).as_deref(), Some("vc14-x64"));
        assert_eq!(of("mfc90u.dll", false).as_deref(), Some("vc2008-x86"));
        assert_eq!(of("d3dx9_43.dll", true).as_deref(), Some("directx"));
        assert_eq!(of("XINPUT1_3.dll", true).as_deref(), Some("directx"));
        assert_eq!(of("d3dcompiler_43.dll", true).as_deref(), Some("directx"));
        assert_eq!(of("OpenAL32.dll", false).as_deref(), Some("openal"));
        assert_eq!(of("DPLAYX.dll", false).as_deref(), Some("directplay"));
        for own in ["xinput1_4.dll", "XAudio2_9.dll", "d3dcompiler_47.dll", "kernel32.dll", "msvcrt.dll", "d3d11.dll", "ucrtbase.dll", "xinput9_1_0.dll", "steam_api64.dll", "msvcr1000.dll"] { assert_eq!(of(own, true), None, "{own}"); }
    }

    #[test]
    fn every_package_has_a_row() {
        for (package, part) in [("vc2005-x86", "vc"), ("vc14-x64", "vc"), ("dotnet-10", "dotnet"), ("directx", "directx"), ("directplay", "directplay"), ("xna", "xna"), ("physx", "physx"), ("openal", "openal")] { assert_eq!(part_of(package), Some(part)); }
        assert_eq!(part_of("calc.exe"), None);
    }

    #[test]
    fn only_what_a_game_needs_is_missing() {
        assert_eq!(standing(true, true, false, false), Standing::Missing);
        assert_eq!(standing(true, false, false, false), Standing::NotNeeded);
        assert_eq!(standing(true, false, true, false), Standing::Update);
        assert_eq!(standing(false, true, false, false), Standing::InPlace);
        assert_eq!(standing(true, true, false, true), Standing::Restart);
    }

    #[test]
    fn dotnet_is_read_from_the_programs_own_file() {
        assert_eq!(dotnet_for(r#"{"runtimeOptions":{"framework":{"name":"Microsoft.WindowsDesktop.App","version":"8.0.0"}}}"#).as_deref(), Some("dotnet-8"));
        assert_eq!(dotnet_for(r#"{"runtimeOptions":{"frameworks":[{"name":"Microsoft.NETCore.App","version":"9.0.0"},{"name":"Microsoft.WindowsDesktop.App","version":"9.0.0"}]}}"#).as_deref(), Some("dotnet-9"));
        assert_eq!(dotnet_for(r#"{"runtimeOptions":{"framework":{"name":"Microsoft.WindowsDesktop.App","version":"6.0.0"}}}"#), None);
        assert_eq!(dotnet_for("not json"), None);
    }

    /// A small program with one import table, made by hand.
    fn program(libraries: &[&str]) -> Vec<u8> {
        let mut out = vec![0u8; 0x800];
        out[..2].copy_from_slice(b"MZ"); out[0x3c] = 0x80;
        out[0x80..0x84].copy_from_slice(b"PE\0\0"); out[0x84..0x86].copy_from_slice(&0x8664u16.to_le_bytes());
        out[0x86] = 1; out[0x94..0x96].copy_from_slice(&240u16.to_le_bytes());
        let optional = 0x98;
        out[optional..optional + 2].copy_from_slice(&0x20bu16.to_le_bytes());
        out[optional + 112 + 8..optional + 112 + 12].copy_from_slice(&0x1000u32.to_le_bytes());
        let section = optional + 240;
        out[section + 8..section + 12].copy_from_slice(&0x400u32.to_le_bytes());
        out[section + 12..section + 16].copy_from_slice(&0x1000u32.to_le_bytes());
        out[section + 16..section + 20].copy_from_slice(&0x400u32.to_le_bytes());
        out[section + 20..section + 24].copy_from_slice(&0x400u32.to_le_bytes());
        for (at, name) in libraries.iter().enumerate() {
            out[0x400 + at * 20 + 12..0x400 + at * 20 + 16].copy_from_slice(&(0x1200 + at as u32 * 40).to_le_bytes());
            out[0x600 + at * 40..0x600 + at * 40 + name.len()].copy_from_slice(name.as_bytes());
        }
        out
    }

    #[test]
    fn a_programs_libraries_are_read_from_its_import_table() {
        let bytes = program(&["KERNEL32.dll", "XINPUT1_3.dll"]);
        let mut read = |at: u64, length: usize| bytes.get(at as usize..(at as usize + length).min(bytes.len())).map(<[u8]>::to_vec);
        let found = imports(&mut read).unwrap();
        assert!(found.x64 && !found.managed);
        assert_eq!(found.libraries, ["KERNEL32.dll", "XINPUT1_3.dll"]);
        // Anything cut short or not a program is left alone, never a crash.
        for end in [0, 1, 63, 64, 0x90, 0x150, 0x410] { let cut = &bytes[..end]; let _ = imports(&mut |at, length| cut.get(at as usize..at as usize + length).map(<[u8]>::to_vec)); }
        assert!(imports(&mut |_, length| Some(vec![0xff; length])).is_none());
    }

    #[test]
    fn a_library_in_the_games_own_folder_is_not_missing() {
        let folder = std::env::temp_dir().join(format!("core-parts-{}", std::process::id()));
        std::fs::create_dir_all(folder.join("_CommonRedist")).unwrap();
        std::fs::write(folder.join("Game.exe"), program(&["XINPUT1_3.dll", "OpenAL32.dll"])).unwrap();
        std::fs::write(folder.join("OpenAL32.dll"), b"its own").unwrap();
        std::fs::write(folder.join("_CommonRedist").join("tool.exe"), program(&["MSVCR100.dll"])).unwrap();
        std::fs::write(folder.join("vcredist_x64.exe"), program(&["MSVCR110.dll"])).unwrap();
        let found = super::packages_in(&folder, None);
        let _ = std::fs::remove_dir_all(&folder);
        assert_eq!(found.keys().collect::<Vec<_>>(), ["directx"]);
        assert!(found["directx"].contains(&("xinput1_3.dll".to_owned(), true)));
    }

    #[test]
    fn a_part_half_there_is_missing_only_for_who_lacks_it() {
        use super::{rows, Wanted};
        let package = |id, there| crate::game_tools::CorePart { id, size: 10, there, waits: false, older: false };
        let all = [package("directx", false), package("vc2010-x86", true), package("vc2013-x64", false)];
        let wanted = |lacks| [("directx".to_owned(), Wanted { games: vec!["Harbor Lights".into()], lacks })].into_iter().collect();
        let of = |list: Vec<super::Part>, id: &str| { let row = list.into_iter().find(|row| row.id == id).unwrap(); (row.standing, row.packages, row.games.len()) };
        assert_eq!(of(rows(&all, &wanted(true)), "directx"), ("missing", vec!["directx"], 1));
        assert_eq!(of(rows(&all, &wanted(false)), "directx"), ("inPlace", vec![], 1));
        assert_eq!(of(rows(&all, &Default::default()), "directx"), ("notNeeded", vec!["directx"], 0));
        // One year of Visual C++ there and none asked for: the row is in place.
        assert_eq!(of(rows(&all, &Default::default()), "vc"), ("inPlace", vec![], 0));
    }
}
