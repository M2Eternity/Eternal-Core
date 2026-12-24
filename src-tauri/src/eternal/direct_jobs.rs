//! Core 3.3.0: the direct Steam downloads under way (aurelia_steam.rs), written down so a restart of Core still knows them.
//!
//! Aster keeps such a download only in memory: after a restart its row was gone, and Pause, Resume and Cancel went to Steam,
//! which has never heard of it. Here each one has an entry in `Data\core-direct-jobs.json` (the game, its library, its
//! progress; nothing of his sign-in). One that was running goes on by itself, one he paused comes back paused, and the
//! buttons act on this download (lib.rs asks here first). The files already down are checked and kept by Aurelia.
//!
//! In a session the line (download_queue.rs) decides who downloads, pauses and goes next; this file writes it down.
//! Cancel removes what the download wrote: its own folder in `steamapps\common`, only when this download made it and no game
//! on Steam's record uses it (direct_rules.rs `may_clear`).

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use super::direct_downloads as switches;
use super::direct_rules::{after_start, may_clear, AfterStart};
use crate::install::{self, Progress};

const FILE: &str = "core-direct-jobs.json";
const LOG: &str = "[core:direct]";

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Job {
    /// The Steam library it goes to, and the Steam user it was asked for (as in userdata).
    root: String,
    player: u32,
    paused: bool,
    /// The folder it writes to, and whether this download made it.
    dir: String,
    made_here: bool,
    downloaded: u64,
    total: u64,
    begun: i64,
}

/// What he pressed while it runs: how its end is read.
#[derive(Clone, Copy, PartialEq)]
enum Asked { Pause, Cancel }

static JOBS: Mutex<Option<BTreeMap<String, Job>>> = Mutex::new(None);
static ASKED: Mutex<BTreeMap<String, Asked>> = Mutex::new(BTreeMap::new());
/// Installed games Steam may still have to read, for the line that says why its quiet restart waits.
static UNREAD: Mutex<Vec<String>> = Mutex::new(Vec::new());
static SAVED: Mutex<Option<Instant>> = Mutex::new(None);

fn path() -> PathBuf { crate::paths::get().data().join(FILE) }

fn with<T>(work: impl FnOnce(&mut BTreeMap<String, Job>) -> T) -> T {
    let mut jobs = JOBS.lock().unwrap_or_else(|error| error.into_inner());
    work(jobs.get_or_insert_with(|| std::fs::read(path()).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()))
}

fn save() {
    with(|jobs| crate::store::write_json(&path(), jobs));
    *SAVED.lock().unwrap_or_else(|error| error.into_inner()) = Some(Instant::now());
}

fn asked(id: &str, what: Option<Asked>) -> Option<Asked> {
    let mut asked = ASKED.lock().unwrap_or_else(|error| error.into_inner());
    let before = asked.remove(id);
    if let Some(what) = what { asked.insert(id.to_owned(), what); }
    before
}

#[cfg_attr(not(windows), allow(dead_code))]
fn appid(id: &str) -> Option<u32> { id.strip_prefix("steam:")?.parse().ok().filter(|appid| *appid > 0) }

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Said<'a> {
    /// "handed": Steam's app takes this download from here. "waits": Steam's quiet restart waits (`reason`).
    kind: &'static str,
    ids: Vec<String>,
    reason: Option<&'a str>,
}

/// Every direct download on record, running or paused.
pub fn ids() -> Vec<String> { with(|jobs| jobs.keys().cloned().collect()) }

pub fn known(id: &str) -> bool { with(|jobs| jobs.contains_key(id)) }

pub fn is_paused(id: &str) -> bool { with(|jobs| jobs.get(id).is_some_and(|job| job.paused)) }

// ---- Told by aurelia_steam.rs ----

/// A direct download starts, or goes on.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn begun(id: &str, root: &str, player: u32) {
    with(|jobs| {
        let job = jobs.entry(id.to_owned()).or_default();
        if job.root != root { *job = Job { begun: crate::model::now(), root: root.to_owned(), ..Job::default() }; }
        job.player = player;
        job.paused = false;
    });
    asked(id, None);
    super::steam_install::keep_place(id, Some(root)); // Steam takes over on the same drive if this fails
    save();
}

/// The folder it writes to, once that is known.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn folder(id: &str, dir: Option<PathBuf>) {
    let Some(dir) = dir else { return };
    with(|jobs| {
        let Some(job) = jobs.get_mut(id).filter(|job| job.dir.is_empty()) else { return };
        // Made by this download: not there before it began.
        let made = std::fs::metadata(&dir).and_then(|meta| meta.created()).ok()
            .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok()).map(|time| time.as_secs() as i64);
        job.made_here = made.is_some_and(|made| made + 5 >= job.begun);
        job.dir = dir.to_string_lossy().into_owned();
    });
    save();
}

/// How far it is, written down at most every ten seconds.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn reached(id: &str, downloaded: u64, total: u64) {
    if downloaded == 0 { return; }
    with(|jobs| if let Some(job) = jobs.get_mut(id) { (job.downloaded, job.total) = (downloaded, total); });
    let due = SAVED.lock().unwrap_or_else(|error| error.into_inner()).is_none_or(|at| at.elapsed() >= Duration::from_secs(10));
    if due { save(); }
}

/// It ended: installed, stopped by a press, or left to Steam.
#[cfg(windows)]
pub fn ended(app: &AppHandle, id: &str, outcome: &crate::aurelia_steam::Outcome) {
    use crate::aurelia_steam::Outcome;
    let press = asked(id, None);
    match outcome {
        Outcome::Canceled if press == Some(Asked::Cancel) => return, // `gone` ends it, once its worker is done
        // The line stopped it: paused, or another goes first and it waits for its turn again.
        Outcome::Canceled if super::download_queue::stopping(id).is_some() => {
            let paused = super::download_queue::stopping(id) == Some(true);
            with(|jobs| if let Some(job) = jobs.get_mut(id) { job.paused = paused; });
        }
        Outcome::Canceled if press == Some(Asked::Pause) => {
            with(|jobs| if let Some(job) = jobs.get_mut(id) { job.paused = true; });
            crate::log::info(&format!("{LOG} {id}: paused"));
        }
        Outcome::Canceled => { with(|jobs| jobs.remove(id)); }
        Outcome::Installed(_) => {
            with(|jobs| jobs.remove(id));
            UNREAD.lock().unwrap_or_else(|error| error.into_inner()).push(id.to_owned());
            switches::installed(app, id);
        }
        Outcome::Unavailable(_) | Outcome::Failed(_) => {
            with(|jobs| jobs.remove(id));
            // No room says nothing about the direct way.
            if !matches!(outcome, Outcome::Failed(error) if error == crate::aurelia_steam::NO_ROOM) { switches::refused(app, id); }
        }
    }
    save();
}

/// Steam's app takes this download now: the page says so in one line and follows Core's own steps.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn handed_to_steam(app: &AppHandle, id: &str) {
    crate::log::info(&format!("{LOG} {id}: Steam downloads it instead"));
    let _ = app.emit("core-direct", Said { kind: "handed", ids: vec![id.to_owned()], reason: None });
}

/// aurelia_library.rs `let_steam_read_new_installs`: the quiet restart after an install waits, and why.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn restart_waits(app: &AppHandle, reason: &'static str) {
    let ids = UNREAD.lock().unwrap_or_else(|error| error.into_inner()).clone();
    if !ids.is_empty() { let _ = app.emit("core-direct", Said { kind: "waits", ids, reason: Some(reason) }); }
}

// ---- His presses ----

pub fn show_paused(app: &AppHandle, id: &str) {
    let Some(job) = with(|jobs| jobs.get(id).cloned()) else { return };
    let percent = if job.total > 0 { (100.0 * job.downloaded as f64 / job.total as f64) as f32 } else { 0.0 };
    install::publish_steam(app, Progress { id: id.to_owned(), state: "paused".into(), percent, downloaded: job.downloaded.min(job.total),
        total: job.total, error: None, error_code: None }, true, 0);
}

/// Stops the download that is running now, if it is. Its worker then ends with `Outcome::Canceled`.
fn stop_running(id: &str) -> bool {
    #[cfg(windows)]
    { appid(id).is_some_and(crate::aurelia_steam::cancel) }
    #[cfg(not(windows))]
    { let _ = id; false }
}

/// Pause. False when this isn't a direct download: Steam's own way answers then.
pub fn pause(app: &AppHandle, id: &str) -> bool {
    if !known(id) { return false; }
    if is_paused(id) { return true; }
    if super::download_queue::route(id).is_some() {
        // Running, it is written down as paused when it stops (`ended`).
        let paused = super::download_queue::pause(id);
        if paused && !super::download_queue::running(id) {
            with(|jobs| if let Some(job) = jobs.get_mut(id) { job.paused = true; });
            save();
        }
        return paused;
    }
    asked(id, Some(Asked::Pause));
    if !stop_running(id) {
        asked(id, None);
        with(|jobs| if let Some(job) = jobs.get_mut(id) { job.paused = true; });
        save();
        show_paused(app, id);
    }
    true
}

/// steam_install.rs `cancel_direct`: Cancel on one that has a place in the line. Its worker then calls `gone`.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn cancel_asked(id: &str) { if known(id) { asked(id, Some(Asked::Cancel)); } }

/// Its worker ended it for good: off the record, and what it wrote goes.
pub fn gone(id: &str) {
    asked(id, None);
    if let Some(job) = with(|jobs| jobs.remove(id)) { clear(id, job); save(); }
}

/// Cancel on one without a place in the line (Core restarted since), and what it wrote goes. False when this isn't a
/// direct download.
pub fn cancel(app: &AppHandle, id: &str) -> bool {
    if !known(id) { return false; }
    asked(id, Some(Asked::Cancel));
    if !stop_running(id) {
        gone(id);
        install::publish(app, Progress { id: id.to_owned(), state: "canceled".into(), ..Default::default() });
    }
    true
}

/// Resume: the same download goes on in the same library. Without the switch or the sign-in, Steam takes it.
pub async fn resume(app: &AppHandle, id: &str) -> Result<(), String> {
    let Some(job) = with(|jobs| jobs.get(id).cloned()) else { return Ok(()) };
    if super::download_queue::resume(id) {
        with(|jobs| if let Some(job) = jobs.get_mut(id) { job.paused = false; });
        save();
        return Ok(());
    }
    #[cfg(windows)]
    {
        if appid(id).is_some_and(switches::steam_for) && crate::aurelia_steam::signed_in_here(app).await {
            return crate::steam_install::start(app, id, false, Some(job.root), Some(job.player));
        }
    }
    with(|jobs| jobs.remove(id));
    save();
    let name = { use tauri::Manager; crate::find_game(&app.state::<crate::store::AppState>(), id).map(|game| game.name).unwrap_or_default() };
    handed_to_steam(app, id);
    super::steam_install::begin_in(app, id, &name, Some(&job.root));
    Ok(())
}

/// Removes the folder a cancelled download made.
fn clear(id: &str, job: Job) {
    if job.dir.is_empty() { return; }
    let id = id.to_owned();
    std::thread::spawn(move || {
        // Its record says "not installed yet": Aurelia takes the record and the folder. Never a folder that was there before.
        #[cfg(windows)]
        if job.made_here { if let Some(appid) = appid(&id) { crate::aurelia_library::drop_partial(appid); } }
        let apps = PathBuf::from(&job.root).join("steamapps");
        let recorded: Vec<String> = std::fs::read_dir(&apps).into_iter().flatten().flatten()
            .filter(|entry| { let name = entry.file_name().to_string_lossy().to_lowercase(); name.starts_with("appmanifest_") && name.ends_with(".acf") })
            .filter_map(|entry| std::fs::read_to_string(entry.path()).ok())
            .filter_map(|text| crate::vdf::parse(text.trim_start_matches('\u{feff}')).get("AppState")?.str("installdir").map(str::to_owned))
            .collect();
        let dir = PathBuf::from(&job.dir);
        if !dir.exists() { return; }
        let plain = std::fs::symlink_metadata(&dir).is_ok_and(|meta| meta.is_dir() && !crate::replaced_media::reparse_point(&meta));
        if !plain || !may_clear(&job.root, &job.dir, job.made_here, &recorded) {
            crate::log::info(&format!("{LOG} {id}: cancelled; its folder was left in place"));
            return;
        }
        match std::fs::remove_dir_all(&dir) {
            Ok(()) => crate::log::info(&format!("{LOG} {id}: cancelled; what it downloaded was removed")),
            Err(error) => crate::log::warn(&format!("{LOG} {id}: cancelled; some of its files couldn't be removed ({})", error.kind())),
        }
    });
}

// ---- When Core starts ----

/// mod.rs setup: shows what a restart interrupted, and carries on with what was running.
pub fn start(app: &AppHandle) {
    let app = app.clone();
    let _ = std::thread::Builder::new().name("core-direct".into()).spawn(move || {
        use tauri::Manager;
        // The settings and the library first.
        while app.try_state::<crate::store::AppState>().is_none() { std::thread::sleep(Duration::from_secs(1)); }
        std::thread::sleep(Duration::from_secs(3));
        for id in ids() {
            let there = appid(&id).is_none_or(installed_by_steam);
            if there { with(|jobs| jobs.remove(&id)); } else { show_paused(&app, &id); }
        }
        save_if_any();
        std::thread::sleep(Duration::from_secs(12));
        #[cfg(windows)]
        {
            for id in ids() {
                let Some(number) = appid(&id) else { continue };
                let allowed = switches::steam_for(number);
                if after_start(is_paused(&id), allowed, allowed && crate::aurelia_steam::linked_app(number)) != AfterStart::Resume { continue; }
                let Some(job) = with(|jobs| jobs.get(&id).cloned()) else { continue };
                crate::log::info(&format!("{LOG} {id}: going on after Core restarted"));
                if let Err(error) = crate::steam_install::start(&app, &id, false, Some(job.root), Some(job.player)) {
                    crate::log::warn(&format!("{LOG} {id}: couldn't go on: {error}"));
                }
            }
            // A game installed beside a Steam that still hasn't read it.
            if switches::steam_any() && crate::aurelia_steam::any_waiting() { crate::aurelia_library::let_steam_read_new_installs(&app); }
        }
        #[cfg(not(windows))]
        { let _ = (after_start(true, false, false), AfterStart::Resume); }
    });
}

/// Steam's record says it's installed: nothing left to download.
fn installed_by_steam(appid: u32) -> bool {
    #[cfg(windows)]
    { super::steam_install::manifest_installed(appid) }
    #[cfg(not(windows))]
    { let _ = appid; false }
}

fn save_if_any() {
    if path().is_file() { save(); }
}
