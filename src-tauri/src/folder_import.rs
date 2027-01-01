// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
use std::{collections::{HashMap, HashSet}, fs, io::{Read, Seek, SeekFrom}, path::{Path, PathBuf}, time::{Duration, Instant}};
use serde::{Deserialize, Serialize};

pub const LIMIT: usize = 80;
const ENTRIES: usize = 12_000;
const LINKED_ENTRIES: usize = 1_200_000;
// Large games may contain hundreds of thousands of assets. Keep the existing memory and
// executable-inspection bound without making ordinary files consume that budget.
const LINKED_RELEVANT_ENTRIES: usize = 120_000;
const TITLE_LOOKUP_TIME: Duration = Duration::from_secs(5);

#[derive(Deserialize)]
pub struct Selection { pub path: String, pub name: String }

#[derive(Serialize)]
pub struct Candidate {
    pub path: String,
    pub name: String,
    pub recommended: bool,
    /// The title group the scan put this executable in: one game's executables share it.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub group: String,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ScanIssue {
    EntryLimit,
    CandidateLimit,
    UnreadableEntries,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Scan {
    pub candidates: Vec<Candidate>,
    pub truncated: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scan_issue: Option<ScanIssue>,
}

pub fn root(folder: &str) -> Result<PathBuf, String> {
    let root = fs::canonicalize(folder).map_err(|_| "Could not open the selected folder")?;
    if !root.is_dir() { return Err("Select a folder".into()); }
    #[cfg(windows)]
    if root.to_string_lossy().starts_with(r"\\?\UNC\") {
        return Err("Select a local folder".into());
    }
    Ok(root)
}

fn linked(metadata: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if metadata.file_attributes() & 0x400 != 0 { return true; }
    }
    metadata.file_type().is_symlink()
}

// Temporary files can already be runnable before Steam writes the first
// manifest. Match only reserved children of steamapps, even for manual imports.
fn steam_work_directory(path: &Path) -> bool {
    path.parent().and_then(Path::file_name).is_some_and(|parent| parent.eq_ignore_ascii_case("steamapps"))
        && path.file_name().is_some_and(|name| ["downloading", "temp", "shadercache", "workshop"]
            .iter().any(|reserved| name.eq_ignore_ascii_case(reserved)))
}

fn ignored_dir(path: &Path) -> bool {
    let name = path.file_name().unwrap_or_default().to_string_lossy().to_ascii_lowercase();
    name.starts_with('.') || matches!(name.as_str(), "__commonredist" | "_commonredist" | "_redist" | "redist"
        | "redistributables" | "directx" | "installers" | "uninstallers" | "crashreportclient" | "system volume information" | "$recycle.bin")
}

fn linked_support_directory(path: &Path) -> bool {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let compact: String = name.chars().filter(|ch| ch.is_ascii_alphanumeric()).flat_map(char::to_lowercase).collect();
    matches!(compact.as_str(), "anticheat" | "easyanticheat" | "easyanticheateos" | "eaanticheat" | "battleye")
}

pub(crate) fn linked_support_executable(path: &Path) -> bool {
    let name = path.file_stem().unwrap_or_default().to_string_lossy();
    let letters = name.to_ascii_lowercase();
    let compact: String = letters.chars().filter(|ch| ch.is_ascii_alphanumeric()).collect();
    ["eaanticheat", "eaaac", "easyanticheat", "battleye", "startprotectedgame", "unrealcefsubprocess", "crashreportclient", "steamerrorreporter"]
        .iter().any(|prefix| compact.starts_with(*prefix))
        || letters.split(|ch: char| !ch.is_ascii_alphanumeric()).any(|part| matches!(part, "trial" | "anticheat"))
        || compact.ends_with("trial") || compact.ends_with("triallauncher")
}

pub(crate) fn title(path: &Path) -> Option<String> {
    if !path.extension()?.eq_ignore_ascii_case("exe") { return None; }
    let stem = path.file_stem()?.to_str()?;
    let lower = stem.to_ascii_lowercase();
    let compact: String = lower.chars().filter(|ch| ch.is_alphanumeric()).collect();
    if compact.is_empty() || ["uninstall", "unins0", "setup", "installshield", "vcredist", "dxsetup", "dotnet",
        "ueprereq", "easyanticheat", "battleye", "unitycrashhandler", "crashreport", "crashpad", "unrealcefsubprocess"]
        .iter().any(|prefix| compact.starts_with(*prefix)) {
        return None;
    }
    if matches!(compact.as_str(), "updater" | "patcher" | "cefsubprocess" | "dxwebsetup" | "crashhandler" | "crashsender"
        | "reporter" | "unrealeditor" | "helper" | "benchmark" | "dedicatedserver" | "cleanup" | "touchup" | "ffmpeg" | "replicationserver") {
        return None;
    }
    let ending = ["-win64-shipping", "-win32-shipping", "-windows-shipping", "-dx12", "-dx11", "_dx12", "_dx11", "_x64", "_x86"]
        .into_iter().find(|suffix| lower.ends_with(*suffix));
    let stem = ending.map_or(stem, |suffix| &stem[..stem.len() - suffix.len()]);
    Some(stem.replace('_', " ").trim().to_string()).filter(|name| !name.is_empty())
}

/// Folders that hold a build, or many games, and never name one.
fn structural_folder(name: &str) -> bool {
    matches!(name.to_lowercase().as_str(), "bin" | "binaries" | "win32" | "win64" | "wingdk" | "x86" | "x64" | "engine" | "game" | "games"
        | "client" | "build" | "release" | "retail" | "shipping" | "content" | "data" | "app" | "windows" | "windowsnoeditor"
        | "steamapps" | "steamlibrary" | "common" | "epic games" | "gog games" | "xbox games" | "xboxgames" | "game library" | "installed games")
}

fn letters(name: &str) -> String {
    name.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

/// How much a program is called like its folder: 3 the same name, 2 one inside the other, 1 a word or the initials.
fn likeness(folder: &str, name: &str) -> u8 {
    let (whole, name) = (letters(folder), letters(name));
    if whole.is_empty() || name.is_empty() { return 0; }
    if whole == name { return 3; }
    if whole.chars().count().min(name.chars().count()) >= 4 && (whole.contains(&name) || name.contains(&whole)) { return 2; }
    let words: Vec<String> = folder.split(|c: char| !c.is_alphanumeric()).filter(|word| !word.is_empty()).map(str::to_lowercase).collect();
    let initials: String = words.iter().filter_map(|word| word.chars().next()).collect();
    u8::from(words.iter().any(|word| word.chars().count() >= 4 && name.contains(word.as_str()))
        || words.len() >= 3 && name == initials)
}

/// The folder that names the game an executable belongs to, below the folder being read: «Way of the Sword», not
/// «Binaries» nor the Unreal project inside it. None when the executable is in the folder itself.
pub(crate) fn game_folder(root: &Path, exe: &Path) -> Option<String> {
    let relative = exe.parent()?.strip_prefix(root).ok()?;
    let mut parts: Vec<String> = relative.components().map(|part| part.as_os_str().to_string_lossy().into_owned()).collect();
    // Unreal keeps a game's program in <Game>\<Project>\Binaries\Win64: the project's name is a code name.
    if let Some(at) = parts.iter().position(|part| part.eq_ignore_ascii_case("binaries")).filter(|at| *at >= 2) { parts.truncate(at - 1); }
    let name = title(exe).unwrap_or_default();
    let mut best: Option<(u8, String)> = None;
    for part in parts.into_iter().filter(|part| !structural_folder(part)) {
        let alike = likeness(&part, &name);
        if best.as_ref().is_none_or(|(known, _)| alike > *known) { best = Some((alike, part)); }
    }
    best.map(|(_, part)| part)
}

/// Programs that come with a game and are not it: its server, its settings, its tools.
fn auxiliary(name: &str, folder: Option<&str>) -> bool {
    if folder.is_some_and(|folder| likeness(folder, name) == 3) { return false; }
    let mut spaced = String::new();
    let mut before = None;
    let mut rest = name.chars().peekable();
    while let Some(c) = rest.next() {
        // «GameServer», «DXConfig».
        if c.is_uppercase() && before.is_some_and(|b: char| b.is_lowercase() || b.is_uppercase() && rest.peek().is_some_and(|next| next.is_lowercase())) {
            spaced.push(' ');
        }
        before = Some(c);
        spaced.push(c);
    }
    let last = spaced.split(|c: char| !c.is_alphanumeric()).filter(|word| !word.is_empty()).next_back().unwrap_or_default().to_lowercase();
    last.ends_with("dedicatedserver") || matches!(last.as_str(), "server" | "config" | "configuration" | "configurator" | "settings"
        | "tool" | "tools" | "benchmark" | "diagnostics" | "redist" | "installer" | "prerequisites" | "prereq" | "activation")
}

fn pe_subsystem(mut file: fs::File) -> Option<u16> {
    let mut dos = [0u8; 64];
    file.read_exact(&mut dos).ok()?;
    if &dos[..2] != b"MZ" { return None; }
    let offset = u32::from_le_bytes(dos[60..64].try_into().ok()?);
    if !(64..=1_048_576).contains(&offset) { return None; }
    file.seek(SeekFrom::Start(offset.into())).ok()?;
    let mut header = [0u8; 94];
    file.read_exact(&mut header).ok()?;
    let word = |at| u16::from_le_bytes([header[at], header[at + 1]]);
    let characteristics = word(22);
    if &header[..4] != b"PE\0\0" || !matches!(word(4), 0x014c | 0x8664 | 0xaa64 | 0xa641) || word(20) < 70
        || !matches!(word(24), 0x010b | 0x020b) || characteristics & 0x0002 == 0 || characteristics & 0x3000 != 0 {
        return None;
    }
    let subsystem = word(92);
    matches!(subsystem, 2 | 3).then_some(subsystem)
}

pub fn validate(root: &Path, path: &Path) -> Result<PathBuf, String> {
    let metadata = fs::symlink_metadata(path).map_err(|_| "A selected file is missing")?;
    if !metadata.is_file() || linked(&metadata) || title(path).is_none() { return Err("Select a Windows game executable".into()); }
    let actual = fs::canonicalize(path).map_err(|_| "A selected file is missing")?;
    if !actual.starts_with(root) || actual.ancestors().any(steam_work_directory)
        || fs::File::open(&actual).ok().and_then(pe_subsystem).is_none() {
        return Err("Select a Windows game executable inside the chosen folder".into());
    }
    Ok(actual)
}

pub fn path_key(path: &str) -> String {
    #[cfg(windows)]
    { return path.strip_prefix(r"\\?\").unwrap_or(path).replace('/', "\\").to_lowercase(); }
    #[cfg(not(windows))]
    path.to_string()
}

pub fn path_in_folder(path: &str, folder: &str) -> bool {
    let folder = path_key(folder);
    let path = path_key(path);
    path == folder || path.strip_prefix(&folder).is_some_and(|suffix| {
        folder.ends_with(std::path::MAIN_SEPARATOR) || suffix.starts_with(std::path::MAIN_SEPARATOR)
    })
}

pub fn below_managed_install(path: &Path, installed: &HashSet<String>) -> bool {
    !installed.is_empty() && path.ancestors().any(|part| installed.contains(&path_key(&part.to_string_lossy())))
}

struct LinkedScan<'a> {
    exclusions: &'a [crate::linked_folders::Exclusion],
    current: &'a HashSet<String>,
    installed: &'a HashSet<String>,
    /// A review before linking: every executable a sync could pick, not only each title's first.
    preview: bool,
}

#[derive(Default)]
struct SteamFolders {
    installs: HashMap<String, HashMap<String, String>>,
}

impl SteamFolders {
    fn recognize(&mut self, directory: &Path) {
        if !directory.file_name().is_some_and(|name| name.eq_ignore_ascii_case("steamapps")) { return; }
        let common = directory.join("common");
        if !common.is_dir() { return; }
        let titles = crate::library::steam::installed_folders(directory);
        // A first transfer or an incomplete manifest still identifies a Steam
        // library. Leave ordinary folders named steamapps/common alone.
        if titles.is_empty() && !directory.join("downloading").is_dir()
            && !directory.join("libraryfolders.vdf").is_file()
            && !fs::read_dir(directory).is_ok_and(|entries| entries.flatten().any(|entry| {
                let name = entry.file_name();
                name.to_str().and_then(|s| s.strip_prefix("appmanifest_"))
                    .and_then(|s| s.strip_suffix(".acf")).is_some_and(|s| s.parse::<u32>().is_ok())
            })) { return; }
        self.installs.insert(path_key(&common.to_string_lossy()), titles.into_iter()
            .map(|(path, title)| (path_key(&path.to_string_lossy()), title)).collect());
    }

    // The outer option indicates a recognized Steam library. The inner value is the
    // installed manifest title, or None for a stale or auxiliary directory in that library.
    fn title(&self, directory: &Path) -> Option<Option<&str>> {
        if self.installs.is_empty() { return None; }
        directory.ancestors().find_map(|ancestor| {
            let common = path_key(&ancestor.parent()?.to_string_lossy());
            self.installs.get(&common).map(|titles| titles.get(&path_key(&ancestor.to_string_lossy())).map(String::as_str))
        })
    }

    fn infrastructure(&self, path: &Path) -> bool {
        !self.installs.is_empty() && path.ancestors().any(|ancestor| {
            let Some(parent) = ancestor.parent() else { return false; };
            self.installs.contains_key(&path_key(&parent.join("common").to_string_lossy()))
                && ancestor.file_name().is_some_and(|name| !name.eq_ignore_ascii_case("common"))
        })
    }
}

pub fn scan(folder: &str, known: &HashSet<String>) -> Result<Scan, String> {
    scan_inner(root(folder)?, known, None)
}

pub fn scan_linked(
    folder: &str,
    known: &HashSet<String>,
    exclusions: &[crate::linked_folders::Exclusion],
    current: &HashSet<String>,
    installed: &HashSet<String>,
) -> Result<Scan, String> {
    scan_inner(root(folder)?, known, Some(LinkedScan { exclusions, current, installed, preview: false }))
}

/// What linking `folder` would find, for the import review: each eligible executable with its title
/// group, so one game's alternatives can be offered together. Executables already in the library
/// (and titles they already stand for) are left out, as a sync would. `current` are the linked games'
/// own, which are always offered first.
pub fn scan_linked_preview(folder: &str, known: &HashSet<String>, current: &HashSet<String>, installed: &HashSet<String>) -> Result<Scan, String> {
    scan_inner(root(folder)?, known, Some(LinkedScan { exclusions: &[], current, installed, preview: true }))
}

fn scan_entry<T>(result: std::io::Result<T>, issue: &mut Option<ScanIssue>) -> Option<T> {
    match result {
        Ok(entry) => Some(entry),
        // Explorer and store launchers can rename or remove entries after enumeration.
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Err(_) => {
            *issue = Some(ScanIssue::UnreadableEntries);
            None
        }
    }
}

/// A subfolder Windows refuses to list holds nothing a game launches from: Andrea's own account cannot open
/// it either. On 9 Dec eight of them (a compiler's and an SDK's folders inside a recompiled game) marked
/// all of E:\Games\Recomps as «partially scanned». It is skipped like an empty one; a file that cannot be
/// read (a locked executable) still marks the scan partial, so nothing is dropped from the library for it.
fn denied_is_empty<T>(result: std::io::Result<T>) -> std::io::Result<T> {
    match result {
        Err(error) if error.kind() == std::io::ErrorKind::PermissionDenied =>
            Err(std::io::Error::from(std::io::ErrorKind::NotFound)),
        other => other,
    }
}

/// Folders read together, and how many threads read them: most of a scan is waiting for the drive.
const WALK_BATCH: usize = 64;
const WALKERS: usize = 4;

/// What a folder holds that matters here: its folders and programs, and how many entries it had in all.
struct Listing { seen: usize, rows: Vec<std::io::Result<(fs::DirEntry, fs::FileType)>> }

fn list(dir: &Path) -> std::io::Result<Listing> {
    let mut listing = Listing { seen: 0, rows: Vec::new() };
    for entry in fs::read_dir(dir)? {
        listing.seen += 1;
        let row = entry.and_then(|entry| { let kind = entry.file_type()?; Ok((entry, kind)) });
        if let Ok((entry, kind)) = &row {
            if !kind.is_dir() && (!kind.is_file()
                || !Path::new(&entry.file_name()).extension().is_some_and(|extension| extension.eq_ignore_ascii_case("exe"))) {
                continue;
            }
        }
        listing.rows.push(row);
    }
    Ok(listing)
}

fn list_all(dirs: &[(PathBuf, usize)]) -> Vec<std::io::Result<Listing>> {
    if dirs.len() < 2 * WALKERS { return dirs.iter().map(|(dir, _)| list(dir)).collect(); }
    std::thread::scope(|scope| {
        let readers: Vec<_> = dirs.chunks(dirs.len().div_ceil(WALKERS))
            .map(|part| scope.spawn(move || part.iter().map(|(dir, _)| list(dir)).collect::<Vec<_>>())).collect();
        readers.into_iter().flat_map(|reader| reader.join().unwrap_or_else(|panic| std::panic::resume_unwind(panic))).collect()
    })
}

/// An executable the scan found.
struct Found {
    known: bool,
    previous: bool,
    gui: bool,
    /// Unity's data folder or Unreal's engine beside it: this is what starts the game.
    engine: bool,
    alike: u8,
    size: u64,
    depth: usize,
    name: String,
    path: String,
    group: Option<String>,
    folder: Option<String>,
    steam_title: Option<String>,
}

fn scan_inner(
    root: PathBuf,
    known: &HashSet<String>,
    link: Option<LinkedScan<'_>>,
) -> Result<Scan, String> {
    if root.ancestors().any(steam_work_directory) {
        return Ok(Scan { candidates: Vec::new(), truncated: false, scan_issue: None });
    }
    let budget = if link.is_some() { LINKED_ENTRIES } else { ENTRIES };
    let mut pending = vec![(root.clone(), 0)];
    let mut paths: Vec<Found> = Vec::new();
    let mut steam = SteamFolders::default();
    if link.is_some() {
        for ancestor in root.ancestors() { steam.recognize(ancestor); }
    }
    let mut seen_entries = 0;
    let mut relevant_entries = 0;
    let mut scan_issue = None;
    'walk: while !pending.is_empty() {
        // A folder's own folders join the queue only after it was read, so Steam's libraries are always
        // recognized before what is inside them.
        let mut batch: Vec<(PathBuf, usize)> = Vec::new();
        let mut titles: Vec<(Option<String>, bool)> = Vec::new();
        while batch.len() < WALK_BATCH {
            let Some((dir, depth)) = pending.pop() else { break };
            if let Some(link) = &link {
                if below_managed_install(&dir, link.installed) || steam.infrastructure(&dir) { continue; }
                if depth != 0 { steam.recognize(&dir); }
            }
            // A manifest can disappear briefly during a commit. Keep a linked
            // executable that still exists, but do not discover new games there.
            let steam_title = steam.title(&dir);
            let existing_only = steam_title == Some(None);
            if existing_only && !link.as_ref().is_some_and(|link| link.current.iter()
                .any(|path| path_in_folder(path, &dir.to_string_lossy()))) { continue; }
            titles.push((steam_title.flatten().map(str::to_owned), existing_only));
            batch.push((dir, depth));
        }
        let listings = list_all(&batch);
        for (((dir, depth), (steam_title, existing_only)), listing) in batch.into_iter().zip(titles).zip(listings) {
            let listing = if dir == root {
                listing.map_err(|_| "Could not open the selected folder")?
            } else {
                let Some(listing) = scan_entry(denied_is_empty(listing), &mut scan_issue) else { continue };
                listing
            };
            seen_entries += listing.seen;
            for row in listing.rows {
                let Some((entry, file_type)) = scan_entry(row, &mut scan_issue) else { continue };
                let path = entry.path();
                if link.as_ref().is_some_and(|link| link.exclusions.iter().any(|item| item.matches(&path.to_string_lossy()))) {
                    continue;
                }
                let name = if file_type.is_dir() {
                    if steam_work_directory(&path) || ignored_dir(&path) || (link.is_some() && linked_support_directory(&path)) { continue; }
                    None
                } else {
                    if existing_only && !link.as_ref().is_some_and(|link| link.current.contains(&path_key(&path.to_string_lossy()))) { continue; }
                    if link.is_some() && linked_support_executable(&path) { continue; }
                    let Some(name) = title(&path) else { continue };
                    Some(name)
                };
                // DirEntry metadata does not follow symlinks and uses the directory entry on Windows.
                let Some(metadata) = scan_entry(entry.metadata(), &mut scan_issue) else { continue };
                if linked(&metadata) { continue; }
                relevant_entries += 1;
                if relevant_entries > LINKED_RELEVANT_ENTRIES {
                    scan_issue = Some(ScanIssue::EntryLimit);
                    break 'walk;
                }
                if metadata.is_dir() {
                    pending.push((path, depth + 1));
                    continue;
                }
                let Some(name) = name else { continue };
                if !metadata.is_file() { continue; }
                let Some(file) = scan_entry(fs::File::open(&path), &mut scan_issue) else { continue };
                let Some(subsystem) = pe_subsystem(file) else { continue };
                let group = path.parent().and_then(|parent| parent.strip_prefix(&root).ok()).and_then(|relative| {
                    let mut parts = relative.components().map(|part| part.as_os_str().to_string_lossy().to_lowercase());
                    let specific = |name: &String| !matches!(name.as_str(), "bin" | "binaries" | "win32" | "win64" | "x86" | "x64"
                        | "engine" | "game" | "games" | "client" | "build" | "release");
                    if link.is_some() {
                        parts.find(|name| specific(name) && !matches!(name.as_str(), "steamapps" | "steamlibrary" | "common"
                            | "epic games" | "gog games" | "xbox games" | "game library" | "installed games"))
                    } else {
                        parts.next().filter(specific)
                    }
                });
                let folder = game_folder(&root, &path);
                let path = crate::library::real_path(&path.to_string_lossy());
                let key = path_key(&path);
                let duplicate = known.contains(&key);
                if duplicate && link.is_none() { continue; }
                let previous = link.as_ref().is_some_and(|link| link.current.contains(&key));
                // A game already in the library keeps its executable, whatever a newer rule would choose.
                let settled = previous || duplicate;
                if link.is_some() && !settled && auxiliary(&name, folder.as_deref()) { continue; }
                let engine = !settled && Path::new(&path).parent().is_some_and(|dir| dir.join("Engine").is_dir()
                    || Path::new(&path).file_stem().is_some_and(|stem| dir.join(format!("{}_Data", stem.to_string_lossy())).is_dir()));
                let alike = folder.as_deref().map_or(0, |folder| likeness(folder, &name));
                paths.push(Found { known: duplicate, previous, gui: subsystem == 2, engine, alike, size: metadata.len(), depth, name, path, group, folder,
                    steam_title: steam_title.clone() });
            }
            if seen_entries > budget { scan_issue = Some(ScanIssue::EntryLimit); break 'walk; }
        }
    }
    paths.sort_by(|a, b| b.known.cmp(&a.known).then_with(|| b.previous.cmp(&a.previous)).then_with(|| b.gui.cmp(&a.gui))
        .then_with(|| b.engine.cmp(&a.engine)).then_with(|| b.alike.cmp(&a.alike)).then_with(|| b.size.cmp(&a.size))
        .then_with(|| a.depth.cmp(&b.depth)).then_with(|| a.name.cmp(&b.name)).then_with(|| a.path.cmp(&b.path)));
    let limit = if link.is_some() { ENTRIES } else { LIMIT };
    let title_lookup_start = Instant::now();
    let mut suggested = HashSet::new();
    let mut claimed = HashSet::new();
    let mut candidates = Vec::new();
    for Found { known: duplicate, previous, gui, depth, name: fallback, path, group, folder, steam_title, .. } in paths {
        let grouped_steam = steam_title.as_ref().map(|title| title.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect());
        let title_key: String = grouped_steam.or(group).unwrap_or_else(|| fallback.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect());
        let eligible = gui || depth <= 2;
        let recommended = eligible && suggested.insert(title_key.clone());
        match &link {
            // A sync keeps one executable per title; the review offers each one it could keep instead,
            // except for titles an executable already in the library stands for.
            Some(link) if link.preview => {
                if duplicate {
                    if recommended { claimed.insert(title_key); }
                    continue;
                }
                if !eligible || claimed.contains(&title_key) { continue; }
            }
            Some(_) if duplicate || !recommended => continue,
            _ => {}
        }
        if candidates.len() == limit {
            scan_issue = Some(ScanIssue::CandidateLimit);
            break;
        }
        // The folder first: a program often carries its engine's name or a code name («BootstrapPackagedGame», «OnimushaWotS»).
        let name = if let Some(title) = steam_title { title } else if let Some(title) = folder.as_deref().and_then(crate::local_metadata::folder_title) { title }
        else if !previous && title_lookup_start.elapsed() < TITLE_LOOKUP_TIME {
            crate::pick::game_name(&path)
                .filter(|name| name.chars().count() <= 160 && !name.chars().any(char::is_control))
                .unwrap_or(fallback)
        } else {
            fallback
        };
        candidates.push(Candidate { path, name, recommended, group: title_key });
    }
    Ok(Scan { candidates, truncated: scan_issue.is_some(), scan_issue })
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TestLibrary(PathBuf);

    impl TestLibrary {
        fn new() -> Self {
            let time = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap();
            let folder = std::env::temp_dir().join(format!("aster-import-{}-{}", std::process::id(), time.as_nanos()));
            fs::create_dir(&folder).unwrap();
            Self(folder)
        }

        // Only the fields the scanner uses to identify a graphical executable.
        fn game(&self, relative: &str) -> PathBuf {
            let path = self.0.join(relative);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            let mut header = [0u8; 158];
            header[..2].copy_from_slice(b"MZ");
            header[60] = 64;
            header[64..66].copy_from_slice(b"PE");
            header[68..70].copy_from_slice(&0x8664u16.to_le_bytes());
            header[84] = 70;
            header[86] = 2;
            header[88..90].copy_from_slice(&0x020bu16.to_le_bytes());
            header[156] = 2;
            fs::write(&path, header).unwrap();
            fs::canonicalize(path).unwrap()
        }
    }

    impl Drop for TestLibrary {
        fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); }
    }

    #[test]
    fn first_steam_download_is_excluded_before_the_library_has_a_manifest() {
        let tree = TestLibrary::new();
        let root = tree.0.to_str().unwrap();
        let empty = HashSet::new();
        for area in ["DownLoading", "TEMP", "ShaderCache", "workshop"] {
            let staged = tree.game(&format!("SteamApps/{area}/620/bin/Game.exe"));
            let nested = staged.parent().unwrap();
            assert!(validate(nested, &staged).is_err());
            assert!(scan(nested.to_str().unwrap(), &empty).unwrap().candidates.is_empty());
        }
        let normal = tree.game("Local/downloading/Platformer.exe");
        assert!(validate(&fs::canonicalize(&tree.0).unwrap(), &normal).is_ok());
        for result in [
            scan(root, &empty),
            scan_linked_preview(root, &empty, &empty, &empty),
            scan_linked(root, &empty, &[], &empty, &empty),
        ] {
            let result = result.unwrap();
            assert!(!result.truncated);
            assert_eq!(result.candidates.len(), 1);
            assert_eq!(path_key(&result.candidates[0].path), path_key(&normal.to_string_lossy()));
        }
    }

    #[test]
    fn missing_install_record_keeps_only_the_existing_link_during_staging() {
        let tree = TestLibrary::new();
        let root = tree.0.to_str().unwrap();
        let empty = HashSet::new();
        let known = tree.game("steamapps/common/Platformer/Game.exe");
        let key = path_key(&known.to_string_lossy());
        let current = HashSet::from([key.clone()]);
        tree.game("steamapps/common/Platformer/Extra.exe");
        tree.game("steamapps/downloading/620/Game.exe");
        let record = tree.0.join("steamapps/appmanifest_620.acf");
        for contents in [None, Some("incomplete"), Some(r#""AppState" {
            "appid" "620" "StateFlags" "2097154" "name" "Platformer" "installdir" "Platformer"
        }"#)] {
            if let Some(text) = contents { fs::write(&record, text).unwrap(); }
            let sync = scan_linked(root, &empty, &[], &current, &empty).unwrap();
            assert_eq!(sync.candidates.len(), 1);
            assert_eq!(path_key(&sync.candidates[0].path), key);
            assert!(scan_linked_preview(root, &empty, &empty, &empty).unwrap().candidates.is_empty());
        }
        fs::write(record, r#""AppState" {
            "appid" "620" "StateFlags" "4" "name" "Platformer" "installdir" "Platformer"
        }"#).unwrap();
        let ready = scan_linked(root, &empty, &[], &empty, &empty).unwrap();
        assert_eq!(ready.candidates.len(), 1);
        assert_eq!(ready.candidates[0].name, "Platformer");
    }

    #[test]
    fn a_new_game_is_named_by_its_folder_and_started_by_its_own_program() {
        let tree = TestLibrary::new();
        let root = tree.0.to_str().unwrap();
        let empty = HashSet::new();
        // Unreal: the starter beside the engine, not the program inside the project.
        let racer = tree.game("STAR WARS Galactic Racer/Launcher.exe");
        tree.game("STAR WARS Galactic Racer/Racer/Binaries/Win64/Racer-Win64-Shipping.exe");
        fs::create_dir_all(tree.0.join("STAR WARS Galactic Racer/Engine")).unwrap();
        let sword = tree.game("Onimusha Way of the Sword/OnimushaWotS.exe");
        tree.game("Onimusha Way of the Sword/Another.exe");
        tree.game("Onimusha Way of the Sword/GameServer.exe");
        tree.game("Onimusha Way of the Sword/AConfig.exe");
        let found = scan_linked(root, &empty, &[], &empty, &empty).unwrap();
        let mut games: Vec<_> = found.candidates.iter().map(|game| (game.name.as_str(), path_key(&game.path))).collect();
        games.sort();
        assert_eq!(games, [("Onimusha Way of the Sword", path_key(&sword.to_string_lossy())),
            ("STAR WARS Galactic Racer", path_key(&racer.to_string_lossy()))]);
        // The one already in the library stays, even where the rules would now choose another.
        let shipping = tree.0.join("Onimusha Way of the Sword/GameServer.exe");
        let current = HashSet::from([path_key(&crate::library::real_path(&shipping.to_string_lossy()))]);
        let kept = scan_linked(root, &empty, &[], &current, &empty).unwrap();
        assert!(kept.candidates.iter().any(|game| current.contains(&path_key(&game.path))));
        assert_eq!(kept.candidates.len(), 2);
    }

    #[test]
    fn the_folder_that_names_a_game_is_not_the_one_that_holds_its_build() {
        let folder = |exe: &str| game_folder(Path::new("/games"), Path::new(exe));
        assert_eq!(folder("/games/Elden Ring/Game/eldenring.exe").as_deref(), Some("Elden Ring"));
        assert_eq!(folder("/games/Racer/Proj/Binaries/Win64/Proj-Win64-Shipping.exe").as_deref(), Some("Racer"));
        assert_eq!(folder("/games/Strategy/Tiny Kingdom/TinyKingdom.exe").as_deref(), Some("Tiny Kingdom"));
        assert_eq!(folder("/games/Alone.exe"), None);
        assert!(!auxiliary("ToolsUp", Some("Tools Up")) && !auxiliary("Observer", None) && auxiliary("GameServer", Some("Game")));
    }

    #[test]
    fn a_folder_windows_refuses_to_list_is_skipped_without_marking_the_scan() {
        let mut issue = None;
        let denied: std::io::Result<fs::ReadDir> = Err(std::io::Error::from(std::io::ErrorKind::PermissionDenied));
        assert!(scan_entry(denied_is_empty(denied), &mut issue).is_none());
        assert_eq!(issue, None);
        let broken: std::io::Result<fs::ReadDir> = Err(std::io::Error::other("device error"));
        assert!(scan_entry(denied_is_empty(broken), &mut issue).is_none());
        assert_eq!(issue, Some(ScanIssue::UnreadableEntries));
    }
}
