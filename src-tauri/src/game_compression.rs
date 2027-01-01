// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! «Compress the game»: the files of a PC game packed one by one by Windows (wof.rs), so that it takes less room on
//! the drive. One game at a time, never while the player is in a game, and never a file left halfway: whatever stops
//! the work, every file is either as it was or packed.
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::{model::Game, store::AppState, wof::{self, Level, Packed}};

const EVENT: &str = "aster:game-compression";
const NOT_OFFERED: &str = "This game can't be compressed";
const NO_ROOM: &str = "There isn't enough free space on this drive";
const BUSY: &str = "This game is being updated or moved. Try again once it has finished.";
const REFUSED: &str = "Windows did not let Aster change this game's folder.";
/// What must stay free on the drive besides the packed copy Windows writes next to the file.
const SPARE: u64 = 512 << 20;
/// Files a program keeps writing: they would only go back and forth.
const WRITTEN: [&str; 6] = ["db", "sqlite", "ldb", "log", "tmp", "sav"];
const PIECE: usize = 64 << 10;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Work { Pack, Unpack }

/// What a folder holds, read without opening its files: an update changes at least one of these.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
struct Seen { files: u64, bytes: u64, newest: u64 }

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    dir: PathBuf,
    level: Level,
    /// Pack again what an update brought back to full size.
    again: bool,
    /// The work under way: found here at the next start, it goes on from where Aster was closed.
    #[serde(default)]
    doing: Option<Work>,
    /// The work that ended before its time: the player's to take up again, or not.
    #[serde(default)]
    left: Option<Work>,
    /// How the folder was when it was packed to the end. None: only some of it is.
    #[serde(default)]
    seen: Option<Seen>,
    #[serde(default)]
    before: u64,
    #[serde(default)]
    after: u64,
    /// When it was last gone through to the end, as Windows dates a file.
    #[serde(default)]
    at: u64,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
struct Book { games: BTreeMap<String, Entry> }

static BOOK: Mutex<Option<(Book, bool)>> = Mutex::new(None);

#[derive(Clone, Debug, PartialEq)]
struct Job { id: String, work: Work, level: Level, dir: PathBuf, quiet: bool,
    /// Files older than this were already gone through: packed, or found not worth it.
    since: u64 }

#[derive(Default)]
struct Desk { queue: VecDeque<Job>, now: Option<News>, running: bool }

static DESK: Mutex<Desk> = Mutex::new(Desk { queue: VecDeque::new(), now: None, running: false });
static DESK_CHANGED: Condvar = Condvar::new();
/// The game being worked on has to be left as it is now.
static STOP: AtomicBool = AtomicBool::new(false);
/// Games to look at again: updated, moved, or left halfway.
static CHECK: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());
/// A game was asked for: until then the drive is its own, even before its program is seen.
static LAUNCH: Mutex<Option<Instant>> = Mutex::new(None);
const LAUNCH_TIME: Duration = Duration::from_secs(90);
/// Games being uninstalled or moved: their files are left alone. How many are at it, and until a moment for a store's own uninstaller that goes
/// on after Aster has opened it.
static AWAY: Mutex<BTreeMap<String, (u32, Option<Instant>)>> = Mutex::new(BTreeMap::new());
const AWAY_TIME: Duration = Duration::from_secs(10 * 60);

/// What the page and the activities show.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct News {
    id: String,
    work: Work,
    /// queued, running, paused, then done, stopped or failed.
    state: &'static str,
    done: u64,
    total: u64,
    /// Bytes this game no longer takes, up to now.
    freed: u64,
    quiet: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<&'static str>,
    /// Whether the player sees it: not a pass after an update that has found nothing to do.
    #[serde(skip)]
    shown: bool,
}

impl News {
    fn new(job: &Job, state: &'static str) -> Self {
        News { id: job.id.clone(), work: job.work, state, done: 0, total: 0, freed: 0, quiet: job.quiet, error: None, shown: !job.quiet }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Estimate { full: u64, now: u64, light: u64, balanced: u64, strong: u64, direct_storage: bool }

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    level: Option<Level>,
    again: bool,
    /// Packed to the end, or only in part.
    packed: bool,
    partly: bool,
    left: Option<Work>,
    before: u64,
    after: u64,
    job: Option<News>,
}

fn lock<T>(what: &'static Mutex<T>) -> MutexGuard<'static, T> { what.lock().unwrap_or_else(|e| e.into_inner()) }

fn book<T>(app: &AppHandle, act: impl FnOnce(&mut Book) -> T) -> T {
    let path = app.state::<AppState>().dir().join("game-compression.json");
    let mut held = lock(&BOOK);
    let (known, safe) = held.get_or_insert_with(|| crate::store::read_json(&path, Duration::from_millis(500)));
    let before = known.clone();
    let answer = act(known);
    if *known != before && *safe { crate::store::write_json(&path, known); }
    answer
}

fn library<T>(app: &AppHandle, act: impl FnOnce(&[Game]) -> T) -> T {
    act(&app.state::<AppState>().cache.lock().unwrap_or_else(|e| e.into_inner()).library)
}

fn game(app: &AppHandle, id: &str) -> Option<Game> { library(app, |games| games.iter().find(|game| game.id == id).cloned()) }

fn full(path: &Path) -> Option<PathBuf> { fs::canonicalize(path).ok() }

/// A folder that is a game's own, and not one that also holds the person's files or Windows'. A store may put a game
/// right under the drive; one the player added has to be further in, or `D:\Games` would be taken for a game.
fn own_folder(dir: &Path, local: bool, kept: &[PathBuf]) -> bool {
    // `\\?\D:\Games\Name`: prefix, root, then the folders.
    dir.components().count() >= if local { 4 } else { 3 } && !kept.iter().any(|other| other.starts_with(dir))
}

/// The person's folders and Windows' own: none of them, nor a folder above one, is ever packed.
fn kept_folders() -> Vec<PathBuf> {
    let home = std::env::var_os("USERPROFILE").map(PathBuf::from);
    let mut kept: Vec<PathBuf> = ["SystemRoot", "ProgramFiles", "ProgramFiles(x86)", "ProgramData", "PUBLIC", "APPDATA", "LOCALAPPDATA", "TEMP"]
        .into_iter().filter_map(std::env::var_os).map(PathBuf::from).collect();
    if let Some(home) = home {
        kept.extend(["Desktop", "Documents", "Downloads", "Pictures", "Videos", "Music", "OneDrive"].map(|name| home.join(name)));
        kept.push(home);
    }
    kept.iter().filter_map(|path| full(path)).collect()
}

/// Windows packs single files only on an NTFS drive of this PC.
fn suitable_drive(dir: &Path) -> bool {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{GetDriveTypeW, GetVolumeInformationW, GetVolumePathNameW};
    let wide: Vec<u16> = dir.as_os_str().encode_wide().chain([0]).collect();
    let (mut root, mut kind) = ([0u16; 512], [0u16; 32]);
    unsafe {
        GetVolumePathNameW(wide.as_ptr(), root.as_mut_ptr(), root.len() as u32) != 0
            && matches!(GetDriveTypeW(root.as_ptr()), 2 | 3)
            && GetVolumeInformationW(root.as_ptr(), std::ptr::null_mut(), 0, std::ptr::null_mut(), std::ptr::null_mut(),
                std::ptr::null_mut(), kind.as_mut_ptr(), kind.len() as u32) != 0
            && String::from_utf16_lossy(&kind).trim_end_matches('\0') == "NTFS"
    }
}

/// The folder to work on, for a PC game installed on this PC. Xbox games are kept by Windows in files of its own, and
/// emulated ones have formats of their own.
fn folder(app: &AppHandle, game: &Game) -> Option<PathBuf> {
    let emulated = game.emulation_platform.is_some() || game.source == "custom" && game.source_id.starts_with("emu-");
    if !game.installed || game.is_app() || emulated || game.site.is_some() || matches!(game.source.as_str(), "xbox" | "gamepass") { return None; }
    let dir = game.install_dir.as_deref()?;
    let local = game.source == "custom";
    // These too hold games the player added by hand, and take the folder the program is in.
    let by_hand = local || matches!(game.source.as_str(), "ascendara" | "kryoto" | "hydra" | "recomp" | "itch");
    let dir = full(&if local { crate::library::game_root(dir)? } else { PathBuf::from(dir) })?;
    if !dir.is_dir() || !own_folder(&dir, by_hand, &kept_folders()) || !suitable_drive(&dir) { return None; }
    // Two games in one folder: which files are whose can't be told.
    let shared = library(app, |games| games.iter().filter(|other| other.id != game.id && !other.is_app())
        .filter_map(|other| other.install_dir.clone()).collect::<Vec<_>>());
    if shared.iter().filter_map(|other| full(Path::new(other))).any(|other| other.starts_with(&dir)) { return None; }
    Some(dir)
}

struct Item { path: PathBuf, bytes: u64,
    /// The later of its two dates: a file put in place of another keeps the date its maker gave it.
    written: u64 }

/// Now, as Windows dates a file.
fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |since| (since.as_nanos() / 100) as u64 + 116_444_736_000_000_000)
}

/// Every ordinary file under `dir`. Links are never followed: what they point to isn't this game's.
fn files(dir: &Path) -> Option<(Vec<Item>, Seen)> {
    use std::os::windows::fs::MetadataExt;
    let (mut list, mut seen, mut folders) = (Vec::new(), Seen::default(), vec![dir.to_path_buf()]);
    while let Some(next) = folders.pop() {
        let Ok(entries) = fs::read_dir(&next) else { if next == dir { return None } else { continue } };
        for entry in entries.flatten() {
            let Ok(meta) = entry.metadata() else { continue };
            if crate::replaced_media::reparse_point(&meta) { continue; }
            if meta.is_dir() { folders.push(entry.path()); continue; }
            if !meta.is_file() { continue; }
            seen.files += 1;
            seen.bytes += meta.len();
            seen.newest = seen.newest.max(meta.last_write_time());
            list.push(Item { path: entry.path(), bytes: meta.len(), written: meta.last_write_time().max(meta.creation_time()) });
        }
    }
    Some((list, seen))
}

fn worth_trying(item: &Item) -> bool {
    item.bytes >= wof::SMALLEST && !item.path.extension().and_then(|kind| kind.to_str())
        .is_some_and(|kind| WRITTEN.iter().any(|written| kind.eq_ignore_ascii_case(written)))
}

fn piece(path: &Path, at: u64, room: &mut Vec<u8>) -> bool {
    room.clear();
    fs::File::open(path).and_then(|mut file| {
        file.seek(SeekFrom::Start(at / PIECE as u64 * PIECE as u64))?;
        file.take(PIECE as u64).read_to_end(room)
    }).is_ok_and(|read| read > 0)
}

/// What a game would take at each level: pieces at the same distance from one another, really packed in memory.
fn estimate(dir: &Path) -> Option<Estimate> {
    static KNOWN: Mutex<Vec<(PathBuf, Seen, Estimate)>> = Mutex::new(Vec::new());
    let (list, seen) = files(dir)?;
    let now = list.iter().map(|item| wof::on_disk(&item.path).unwrap_or(item.bytes).min(item.bytes)).sum();
    if let Some((_, _, known)) = lock(&KNOWN).iter().find(|(path, was, _)| path == dir && *was == seen) {
        return Some(Estimate { now, ..known.clone() });
    }
    let direct_storage = list.iter().any(|item| item.path.file_name().and_then(|name| name.to_str())
        .is_some_and(|name| name.eq_ignore_ascii_case("dstorage.dll")));
    let big: Vec<&Item> = list.iter().filter(|item| worth_trying(item)).collect();
    let sum: u64 = big.iter().map(|item| item.bytes).sum();
    let mut tasters = [Level::Light, Level::Balanced, Level::Strong].map(|level| Some((wof::Taster::new(level)?, 0u64, 0u64)));
    let step = (sum / 640).max(1);
    let (mut start, mut next, mut turn, mut room) = (0u64, step / 2, 0, Vec::with_capacity(PIECE));
    for item in &big {
        while next < start + item.bytes {
            if piece(&item.path, next - start, &mut room) {
                for (n, taster) in tasters.iter_mut().enumerate() {
                    // The strongest is also the slowest: it tastes one piece in five.
                    if n == 2 && turn % 5 != 0 { continue; }
                    if let Some((taster, read, takes)) = taster { *read += room.len() as u64; *takes += taster.taste(&room); }
                }
                turn += 1;
            }
            next += step.max(PIECE as u64);
        }
        start += item.bytes;
    }
    let small = seen.bytes - sum;
    let [light, balanced, strong] = tasters.map(|taster| match taster {
        Some((_, read, takes)) if read > 0 => small + (sum as f64 * (takes as f64 / read as f64).min(1.)) as u64,
        _ => seen.bytes,
    });
    let answer = Estimate { full: seen.bytes, now, light, balanced, strong, direct_storage };
    let mut known = lock(&KNOWN);
    known.retain(|(path, _, _)| path != dir);
    known.push((dir.to_owned(), seen, answer.clone()));
    Some(answer)
}

/// Whether packing a file saves something. Films and music already packed are told from a few pieces, without the
/// time a whole useless attempt would take.
fn gains(item: &Item, level: Level) -> bool {
    if item.bytes < 4 << 20 { return true; }
    // The strongest saves a little more than the quick one, which is the one that answers at once.
    let Some(mut taster) = wof::Taster::new(Level::Balanced) else { return true };
    let (mut read, mut takes, mut room) = (0u64, 0u64, Vec::with_capacity(PIECE));
    for n in 0..8 {
        if piece(&item.path, item.bytes / 8 * n + item.bytes / 16, &mut room) { read += room.len() as u64; takes += taster.taste(&room); }
    }
    let most = if level == Level::Strong { 0.99 } else { 0.97 };
    read == 0 || (takes as f64) < read as f64 * most
}

fn free_space(dir: &Path) -> u64 {
    use std::os::windows::ffi::OsStrExt;
    let wide: Vec<u16> = dir.as_os_str().encode_wide().chain([0]).collect();
    let mut free = 0;
    let ok = unsafe { windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW(wide.as_ptr(), &mut free, std::ptr::null_mut(), std::ptr::null_mut()) };
    if ok != 0 { free } else { u64::MAX }
}

/// Somebody is playing, or has just asked for a game.
fn playing(app: &AppHandle) -> bool {
    if lock(&LAUNCH).is_some_and(|at| at.elapsed() < LAUNCH_TIME) { return true; }
    let running: Vec<String> = app.state::<AppState>().running.lock().unwrap_or_else(|e| e.into_inner()).iter().map(|run| run.id.clone()).collect();
    !running.is_empty() && library(app, |games| running.iter().any(|id| games.iter().find(|game| game.id == *id).is_none_or(|game| !game.is_app())))
}

/// A store is changing this game's files, or it is going away: they are not to be touched, however long it takes.
fn put_off(id: &str) -> bool {
    let away = { let mut away = lock(&AWAY); away.retain(|_, (held, until)| *held > 0 || until.is_some_and(|until| until > Instant::now())); away.contains_key(id) };
    away || crate::install::updating(id) || crate::library::moving::is_moving(id)
}

enum Halt { Stopped,
    /// Its files are somebody else's for now: it goes on by itself afterwards, and the games after it don't wait.
    Later,
    Failed(&'static str) }

struct Teller<'a> { app: &'a AppHandle, news: Mutex<(News, Instant)>, silent: AtomicBool }

impl Teller<'_> {
    /// At most four times a second, but for a change of state.
    fn tell(&self, change: impl FnOnce(&mut News)) {
        let mut held = self.news.lock().unwrap_or_else(|e| e.into_inner());
        let state = held.0.state;
        change(&mut held.0);
        held.0.shown = !self.silent.load(Ordering::Relaxed);
        if held.0.state == state && held.1.elapsed() < Duration::from_millis(250) { return; }
        held.1 = Instant::now();
        lock(&DESK).now = Some(held.0.clone());
        // A pass after an update that finds nothing to do is never seen.
        if held.0.shown { let _ = self.app.emit(EVENT, &held.0); }
    }
}

struct Sum { full: u64, now: u64, seen: Seen, at: u64 }

fn go_through(app: &AppHandle, job: &Job, teller: &Teller) -> Result<Sum, Halt> {
    if put_off(&job.id) { return Err(Halt::Later); }
    let started = now();
    let (mut list, _) = files(&job.dir).ok_or(Halt::Failed(REFUSED))?;
    // The room the small ones free is there for the big ones, which need theirs twice over for a moment.
    list.sort_by_key(|item| item.bytes);
    let total: u64 = list.iter().map(|item| item.bytes).sum();
    teller.tell(|news| { news.total = total; news.state = "running"; });
    let (mut done, mut freed, mut changed, mut refused, mut no_room) = (0u64, 0u64, 0u32, 0u32, 0u32);
    // What Windows gets through in a second, learned from the files already packed.
    let mut pace = 120_000_000f64;
    for item in &list {
        loop {
            if STOP.load(Ordering::Acquire) { return Err(Halt::Stopped); }
            if put_off(&job.id) { return Err(Halt::Later); }
            if !playing(app) { break; }
            teller.tell(|news| news.state = "paused");
            std::thread::sleep(Duration::from_millis(400));
        }
        let known = item.written < job.since;
        let packed = !known && wof::is_packed(&item.path);
        let ready = known || match job.work {
            Work::Pack => !worth_trying(item) || packed && wof::is_at(&item.path, job.level) || !packed && !gains(item, job.level),
            Work::Unpack => !packed,
        };
        let room = ready || free_space(&job.dir) >= item.bytes + SPARE;
        if !room {
            if job.work == Work::Unpack { return Err(Halt::Failed(NO_ROOM)); }
            no_room += 1;
        }
        if !ready && room {
            // Stopped halfway because a game started, a file is simply taken up again afterwards.
            loop {
                let started = Instant::now();
                let go_on = |gone: Duration| {
                    if STOP.load(Ordering::Acquire) || put_off(&job.id) || playing(app) { return false; }
                    let along = ((gone.as_secs_f64() * pace) as u64).min(item.bytes / 100 * 96);
                    teller.tell(|news| { news.state = "running"; news.done = done + along; });
                    true
                };
                let result = match job.work {
                    Work::Pack => wof::pack(&item.path, job.level, &go_on).map(|packed| packed == Packed::Done),
                    Work::Unpack => wof::unpack(&item.path, &go_on).map(|()| true),
                };
                match result {
                    Ok(true) => {
                        changed += 1;
                        teller.silent.store(false, Ordering::Relaxed);
                        let spent = started.elapsed().as_secs_f64();
                        if item.bytes > 32 << 20 && spent > 0.05 { pace = pace * 0.5 + item.bytes as f64 / spent * 0.5; }
                    }
                    Ok(false) => {}
                    Err(error) if error.raw_os_error() == Some(wof::ABORTED) => {
                        loop {
                            if STOP.load(Ordering::Acquire) { return Err(Halt::Stopped); }
                            if put_off(&job.id) { return Err(Halt::Later); }
                            if !playing(app) { break; }
                            teller.tell(|news| { news.state = "paused"; news.done = done; });
                            std::thread::sleep(Duration::from_millis(400));
                        }
                        continue;
                    }
                    Err(error) if matches!(error.raw_os_error(), Some(112 | 39)) => {
                        if job.work == Work::Unpack { return Err(Halt::Failed(NO_ROOM)); }
                        no_room += 1;
                    }
                    Err(error) => {
                        refused += 1;
                        if refused <= 3 { crate::log::warn(&format!("compression: a file of {} was left as it is ({:?})", job.id, error.raw_os_error())); }
                        if refused >= 20 && changed == 0 { return Err(Halt::Failed(REFUSED)); }
                    }
                }
                break;
            }
        }
        done += item.bytes;
        freed += item.bytes.saturating_sub(wof::on_disk(&item.path).unwrap_or(item.bytes));
        teller.tell(|news| { news.state = "running"; news.done = done; news.freed = freed; });
    }
    if changed == 0 && job.work == Work::Pack && freed == 0 && refused + no_room > 0 { return Err(Halt::Failed(if no_room > 0 { NO_ROOM } else { REFUSED })); }
    let (_, seen) = files(&job.dir).ok_or(Halt::Failed(REFUSED))?;
    crate::log::info(&format!("compression: {} {:?} {:?}, {} files changed, {refused} left, {no_room} without room, {} MB less",
        job.id, job.work, job.level, changed, freed >> 20));
    // Those left out for lack of room are looked at again the next time.
    Ok(Sum { full: total, now: total - freed, seen, at: if no_room > 0 { 0 } else { started } })
}

fn work(app: &AppHandle) {
    use windows_sys::Win32::System::Threading::{GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL};
    unsafe { SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL) };
    loop {
        let job = {
            let mut desk = lock(&DESK);
            let Some(job) = desk.queue.pop_front() else {
                desk.running = false;
                desk.now = None;
                DESK_CHANGED.notify_all();
                return;
            };
            STOP.store(false, Ordering::Release);
            desk.now = Some(News::new(&job, "running"));
            job
        };
        let teller = Teller { app, news: Mutex::new((News::new(&job, "queued"), Instant::now())), silent: AtomicBool::new(job.quiet) };
        let result = go_through(app, &job, &teller);
        let (state, error) = match &result {
            Ok(_) => ("done", None),
            Err(Halt::Stopped | Halt::Later) => ("stopped", None),
            Err(Halt::Failed(why)) => {
                crate::log::warn(&format!("compression: {} {:?} did not finish: {why}", job.id, job.work));
                ("failed", Some(*why))
            }
        };
        // Another request for this game came in the meantime: what it wrote stays, and what is shown is already its own.
        let replaced = book(app, |book| {
            if lock(&DESK).queue.iter().any(|next| next.id == job.id) { return true; }
            let Some(entry) = book.games.get_mut(&job.id) else { return false };
            match (&result, job.work) {
                (Ok(_), Work::Unpack) => { book.games.remove(&job.id); }
                (Ok(sum), Work::Pack) => {
                    // Files left out for lack of room: the player can go on once there is some.
                    let short = sum.at == 0 && !job.quiet;
                    entry.doing = None; entry.left = short.then_some(Work::Pack); entry.seen = (!short).then_some(sum.seen);
                    entry.before = sum.full; entry.after = sum.now; entry.at = sum.at;
                }
                // Nobody stopped it and nobody saw it fail: the next look takes it up again.
                (Err(Halt::Failed(_)), Work::Pack) if job.quiet => { entry.doing = None; entry.seen = None; }
                // What is left to do stays written down, and check_again takes it up.
                (Err(Halt::Later), _) => {}
                (Err(_), work) => { entry.doing = None; entry.left = Some(work); entry.seen = None; }
            }
            false
        });
        if matches!(result, Err(Halt::Later)) { lock(&CHECK).insert(job.id.clone()); }
        if !replaced { teller.tell(|news| { news.state = state; news.error = error; if state == "done" { news.done = news.total; } }); }
        let mut desk = lock(&DESK);
        desk.now = None;
        DESK_CHANGED.notify_all();
    }
}

/// Puts a job in line, in place of any other for the same game.
fn enqueue(app: &AppHandle, job: Job) {
    let mut desk = lock(&DESK);
    if desk.now.as_ref().is_some_and(|now| now.id == job.id) { STOP.store(true, Ordering::Release); }
    desk.queue.retain(|other| other.id != job.id);
    // Said at once: reading the folder of a big game takes a moment, and the button has to answer now.
    if !job.quiet { let _ = app.emit(EVENT, News::new(&job, if desk.now.is_some() { "queued" } else { "running" })); }
    desk.queue.push_back(job);
    if desk.running { return; }
    let worker = app.clone();
    desk.running = std::thread::Builder::new().name("compression".into()).spawn(move || work(&worker)).is_ok();
}

/// Leaves a game as it is now, and waits until no file of it is in Aster's hands.
fn leave(app: &AppHandle, id: &str) {
    let mut desk = lock(&DESK);
    if let Some(at) = desk.queue.iter().position(|job| job.id == id) {
        let job = desk.queue.remove(at);
        if let Some(job) = job.filter(|job| !job.quiet) {
            let _ = app.emit(EVENT, News::new(&job, "stopped"));
        }
    }
    let until = Instant::now() + Duration::from_secs(10);
    while desk.now.as_ref().is_some_and(|now| now.id == id) && Instant::now() < until {
        STOP.store(true, Ordering::Release);
        desk = DESK_CHANGED.wait_timeout(desk, Duration::from_millis(200)).unwrap_or_else(|e| e.into_inner()).0;
    }
}

/// The game is about to be uninstalled or moved: whatever is being done to its files ends first. Moved, it is packed
/// again in its new folder if the player wants it kept that way. Its files are left alone for as long as the answer lives.
pub(crate) async fn make_way(app: &AppHandle, id: &str) -> Away {
    lock(&AWAY).entry(id.to_owned()).or_default().0 += 1;
    let away = Away(id.to_owned());
    if !crate::eternal::aster_guards::GAME_COMPRESSION { return away; } // Core 4.1.0
    let (app, id) = (app.clone(), id.to_owned());
    let _ = tauri::async_runtime::spawn_blocking(move || {
        let was = book(&app, |book| book.games.get(&id).and_then(|entry| entry.doing));
        leave(&app, &id);
        if was.is_some() { book(&app, |book| if let Some(entry) = book.games.get_mut(&id) { entry.doing = was; entry.left = None; }); }
    }).await;
    away
}

pub(crate) struct Away(String);

impl Away {
    /// The store's own program is uninstalling it now, and says nothing when it ends.
    pub(crate) fn uninstalling(self) {
        if let Some(away) = lock(&AWAY).get_mut(&self.0) { away.1 = Some(Instant::now() + AWAY_TIME); }
    }
}

impl Drop for Away {
    fn drop(&mut self) {
        if let Some(away) = lock(&AWAY).get_mut(&self.0) { away.0 = away.0.saturating_sub(1); }
        lock(&CHECK).insert(std::mem::take(&mut self.0));
    }
}

/// A game was asked for: the files rest at once, and take up again when nobody is playing. An app needs no such room.
pub(crate) fn game_asked_for(app: &AppHandle, id: &str) {
    if !crate::eternal::aster_guards::GAME_COMPRESSION { return; } // Core 4.1.0
    if game(app, id).is_none_or(|game| !game.is_app()) { *lock(&LAUNCH) = Some(Instant::now()); }
}

fn asked(app: &AppHandle, id: &str) -> Result<(Game, PathBuf), String> {
    if !crate::eternal::aster_guards::GAME_COMPRESSION { return Err(NOT_OFFERED.into()); } // Core 4.1.0
    let game = game(app, id).ok_or("Game not found — refresh the library")?;
    let dir = folder(app, &game).ok_or(NOT_OFFERED)?;
    Ok((game, dir))
}

async fn aside<T: Send + 'static>(act: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(act).await.map_err(|e| e.to_string())
}

/// None: this game can't be compressed, and its Properties say nothing of it.
#[tauri::command]
pub async fn game_compression_status(app: AppHandle, id: String) -> Result<Option<Status>, String> {
    aside(move || {
        let (_, dir) = asked(&app, &id).ok()?;
        let entry = book(&app, |book| book.games.get(&id).cloned()).filter(|entry| entry.dir == dir);
        // A folder Aster can't write in would only answer with an error later.
        if entry.is_none() && files_first(&dir).is_some_and(|file| !wof::reachable(&file)) { return None; }
        let desk = lock(&DESK);
        let job = desk.now.clone().filter(|now| now.id == id).or_else(|| desk.queue.iter().find(|job| job.id == id).map(|job| News::new(job, "queued")));
        Some(Status {
            level: entry.as_ref().map(|entry| entry.level), again: entry.as_ref().is_none_or(|entry| entry.again),
            packed: entry.as_ref().is_some_and(|entry| entry.seen.is_some()), partly: entry.as_ref().is_some_and(|entry| entry.seen.is_none()),
            left: entry.as_ref().and_then(|entry| entry.left),
            before: entry.as_ref().map_or(0, |entry| entry.before), after: entry.as_ref().map_or(0, |entry| entry.after), job,
        })
    }).await
}

/// One file of the folder, to know whether Aster may change it.
fn files_first(dir: &Path) -> Option<PathBuf> {
    fs::read_dir(dir).ok()?.flatten().find(|entry| entry.file_type().is_ok_and(|kind| kind.is_file())).map(|entry| entry.path())
}

#[tauri::command]
pub async fn game_compression_estimate(app: AppHandle, id: String) -> Result<Estimate, String> {
    aside(move || estimate(&asked(&app, &id)?.1).ok_or_else(|| REFUSED.to_owned())).await?
}

#[tauri::command]
pub async fn game_compression_start(app: AppHandle, id: String, level: Level, again: bool) -> Result<(), String> {
    aside(move || {
        let (_, dir) = asked(&app, &id)?;
        // Asked for by hand: an uninstall that was opened and then cancelled has nothing more to say.
        if let Some(away) = lock(&AWAY).get_mut(&id) { away.1 = None; }
        if put_off(&id) { return Err(BUSY.to_owned()); }
        book(&app, |book| {
            let was = book.games.get(&id).filter(|entry| entry.dir == dir).cloned();
            book.games.insert(id.clone(), Entry { dir: dir.clone(), level, again, doing: Some(Work::Pack), left: None, seen: None,
                before: was.as_ref().map_or(0, |was| was.before), after: was.as_ref().map_or(0, |was| was.after), at: 0 });
        });
        enqueue(&app, Job { id, work: Work::Pack, level, dir, quiet: false, since: 0 });
        Ok(())
    }).await?
}

#[tauri::command]
pub async fn game_compression_undo(app: AppHandle, id: String) -> Result<(), String> {
    aside(move || {
        let (_, dir) = asked(&app, &id)?;
        // Asked for by hand: an uninstall that was opened and then cancelled has nothing more to say.
        if let Some(away) = lock(&AWAY).get_mut(&id) { away.1 = None; }
        if put_off(&id) { return Err(BUSY.to_owned()); }
        let level = book(&app, |book| {
            let entry = book.games.entry(id.clone()).or_insert_with(|| Entry { dir: dir.clone(), level: Level::Balanced, again: false,
                doing: None, left: None, seen: None, before: 0, after: 0, at: 0 });
            entry.doing = Some(Work::Unpack);
            entry.left = None;
            entry.again = false;
            entry.level
        });
        enqueue(&app, Job { id, work: Work::Unpack, level, dir, quiet: false, since: 0 });
        Ok(())
    }).await?
}

#[tauri::command]
pub async fn game_compression_stop(app: AppHandle, id: String) -> Result<(), String> {
    aside(move || {
        leave(&app, &id);
        // One that was still in line had nobody else to write down that it was stopped.
        book(&app, |book| if let Some(entry) = book.games.get_mut(&id) { if let Some(work) = entry.doing.take() { entry.left = Some(work); entry.seen = None; } });
    }).await
}

#[tauri::command]
pub async fn game_compression_again(app: AppHandle, id: String, on: bool) -> Result<(), String> {
    aside(move || {
        book(&app, |book| if let Some(entry) = book.games.get_mut(&id) { entry.again = on; });
        // An update may have come while it was off.
        if on { lock(&CHECK).insert(id); }
    }).await
}

/// For a page that has just loaded: the work under way and what waits after it.
#[tauri::command]
pub fn game_compression_jobs() -> Vec<impl Serialize> {
    let desk = lock(&DESK);
    desk.now.iter().filter(|now| now.shown).cloned().chain(desk.queue.iter().filter(|job| !job.quiet).map(|job| News::new(job, "queued"))).collect()
}

/// Takes up what a closed Aster left halfway, then packs again the games an update or a move brought back to full size.
pub(crate) fn start(app: &AppHandle) {
    if !crate::eternal::aster_guards::GAME_COMPRESSION { return; } // Core 4.1.0
    let app = app.clone();
    let _ = std::thread::Builder::new().name("compression-watch".into()).spawn(move || {
        std::thread::sleep(Duration::from_secs(45));
        let known: Vec<String> = book(&app, |book| book.games.keys().cloned().collect());
        lock(&CHECK).extend(known);
        let mut updating = BTreeSet::new();
        loop {
            check_again(&app);
            std::thread::sleep(Duration::from_secs(20));
            for id in book(&app, |book| book.games.keys().cloned().collect::<Vec<_>>()) {
                if crate::install::updating(&id) { updating.insert(id); }
                else if updating.remove(&id) { lock(&CHECK).insert(id); }
            }
        }
    });
}

/// Looks at the folders waiting for it, when no game is on: only names, sizes and dates are read.
fn check_again(app: &AppHandle) {
    let waiting = std::mem::take(&mut *lock(&CHECK));
    for id in waiting {
        let Some(entry) = book(app, |book| book.games.get(&id).cloned()) else { continue };
        let Some(known) = game(app, &id) else { continue };
        if !known.installed {
            // Uninstalled: nothing of it is left to remember. With its drive taken out, it is only away.
            if entry.dir.ancestors().last().is_some_and(Path::is_dir) && !entry.dir.exists() { book(app, |book| book.games.remove(&id)); }
            continue;
        }
        if put_off(&id) || playing(app) { lock(&CHECK).insert(id); continue; }
        if let Some(work) = entry.doing {
            let busy = { let desk = lock(&DESK); desk.now.as_ref().is_some_and(|now| now.id == id) || desk.queue.iter().any(|job| job.id == id) };
            if busy { continue; }
            let Some(dir) = folder(app, &known) else { continue };
            book(app, |book| if let Some(entry) = book.games.get_mut(&id) { entry.dir = dir.clone(); });
            // One that came after an update goes on as it began: unseen, and only on the files that changed.
            let after_update = work == Work::Pack && entry.at != 0;
            enqueue(app, Job { id, work, level: entry.level, dir, quiet: after_update, since: if after_update { entry.at } else { 0 } });
            continue;
        }
        let Some(dir) = folder(app, &known) else { continue };
        // Moved, whatever is to be done with it: it is the same game.
        if entry.dir != dir && !entry.dir.exists() { book(app, |book| if let Some(entry) = book.games.get_mut(&id) { entry.dir = dir.clone(); }); }
        // A part the player stopped is theirs to take up again.
        if entry.left.is_some() || !entry.again && entry.seen.is_none() { continue; }
        let Some((list, seen)) = files(&dir) else { continue };
        if entry.dir == dir && Some(seen) == entry.seen { continue; }
        if !entry.again {
            // Games also write in their own folder: only what is worth packing makes it compressed no more.
            let loose: u64 = list.iter().filter(|item| item.written >= entry.at && worth_trying(item) && !wof::is_packed(&item.path) && gains(item, entry.level)).map(|item| item.bytes).sum();
            let still = loose < (seen.bytes / 50).max(1);
            book(app, |book| if let Some(entry) = book.games.get_mut(&id) { entry.seen = still.then_some(seen); });
            continue;
        }
        crate::log::info(&format!("compression: the files of {id} changed, looking at them again"));
        book(app, |book| if let Some(entry) = book.games.get_mut(&id) { entry.dir = dir.clone(); entry.doing = Some(Work::Pack); });
        enqueue(app, Job { id, work: Work::Pack, level: entry.level, dir, quiet: true, since: entry.at });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_games_own_folder_is_ever_touched() {
        let kept = [r"\\?\C:\Windows", r"\\?\C:\Program Files", r"\\?\C:\Users\me", r"\\?\C:\Users\me\Desktop"].map(PathBuf::from);
        let own = |path: &str| own_folder(Path::new(path), true, &kept);
        assert!(own(r"\\?\D:\Games\Celeste"));
        assert!(own(r"\\?\C:\Program Files\Epic Games\Hades"));
        assert!(own(r"\\?\C:\Users\me\Desktop\Celeste"));
        for never in [r"\\?\C:\", r"\\?\D:\Games", r"\\?\C:\Program Files", r"\\?\C:\Users", r"\\?\C:\Users\me", r"\\?\C:\Users\me\Desktop"] {
            assert!(!own(never), "{never}");
        }
        assert!(own_folder(Path::new(r"\\?\D:\Hades"), false, &kept), "a store's game right under the drive");
        assert!(!own_folder(Path::new(r"\\?\D:\"), false, &kept) && !own_folder(Path::new(r"\\?\C:\Users"), false, &kept));
    }

    #[test]
    fn files_that_are_written_or_tiny_are_left_alone() {
        let item = |name: &str, bytes| Item { path: name.into(), bytes, written: 0 };
        assert!(worth_trying(&item("data.pak", 1 << 20)));
        assert!(!worth_trying(&item("data.pak", 4096)));
        assert!(!worth_trying(&item("Player.LOG", 1 << 20)));
        assert!(!worth_trying(&item("slot1.sav", 1 << 20)));
    }

    #[test]
    fn a_games_files_come_back_exactly_as_they_were() {
        let dir = std::env::temp_dir().join(format!("aster-compression-{}", std::process::id()));
        fs::create_dir_all(dir.join("inner")).unwrap();
        let text: Vec<u8> = (0..3_000_000u32).flat_map(|n| (n / 9).to_le_bytes()).collect();
        fs::write(dir.join("inner").join("big.pak"), &text).unwrap();
        fs::write(dir.join("small.txt"), b"hello").unwrap();
        let (list, before) = files(&dir).unwrap();
        assert_eq!((before.files, before.bytes), (2, text.len() as u64 + 5));
        // Dated as Windows does, or a file just written would be taken for one already gone through.
        assert!(list.iter().all(|item| item.written <= now() && item.written > now() - 600_000_000));
        let guess = estimate(&dir).unwrap();
        assert!(guess.balanced < guess.full && guess.now == guess.full);
        let big = list.iter().find(|item| worth_trying(item)).unwrap();
        assert!(gains(big, Level::Balanced));
        let packed = wof::pack(&big.path, Level::Balanced, &|_| true);
        // Core 4.1.0: a drive without Windows' compression driver (GitHub's) answers "Incorrect function": the file must be untouched then.
        if packed.as_ref().is_err_and(|error| error.raw_os_error() == Some(1)) {
            assert!(!wof::is_packed(&big.path) && fs::read(&big.path).unwrap() == text, "a refusal leaves the file as it was");
            fs::remove_dir_all(&dir).unwrap();
            return;
        }
        assert_eq!(packed.unwrap(), Packed::Done);
        assert!(wof::is_at(&big.path, Level::Balanced) && wof::on_disk(&big.path).unwrap() < big.bytes);
        assert_eq!(files(&dir).unwrap().1, before, "same sizes and dates");
        assert_eq!(fs::read(&big.path).unwrap(), text);
        wof::unpack(&big.path, &|_| true).unwrap();
        assert!(!wof::is_packed(&big.path));
        assert_eq!(fs::read(&big.path).unwrap(), text);
        fs::remove_dir_all(&dir).unwrap();
    }
}
