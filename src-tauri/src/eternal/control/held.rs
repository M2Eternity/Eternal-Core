//! A controller on the monitor stays there (after Core 4.1.0; Vonn, 1 Jan 2027: "Controls also dont lock to the monitor when
//! switching", "The TV still reacts"). Core's own stand-in rests while its controller is on the monitor (screens.rs), but two
//! ways to a game were left open:
//!
//! 1. **Steam.** A Steam Controller in a game Steam started, and any controller Steam's own layout runs, plays through Steam's
//!    own Xbox pad. Steam opened the controller long before, and HidHide only refuses a program that opens it *afterwards*
//!    (its driver decides at the open: HidHide/src/Logic.c `OnDeviceFileCreate`), so nothing Core hid ever stopped it. Here
//!    Core asks Steam itself, through the link Valve documents for it (Steamworks, "Getting started for developers"):
//!    `steam://forceinputappid/413080` has Steam use its Desktop layout whatever is in front (that layout is silent while Core is
//!    the shell, steam_desktop.rs, and its keys are dropped over a game, steam_echo.rs), and `.../0` puts it back.
//!    Only for a Steam Controller: for any other kind the Desktop layout would send the game keys instead. It holds for every
//!    controller Steam has, so never while another one is being used on the TV, and never for a game he opened on the monitor.
//! 2. **A game that reads the real controller itself**: the same rule of HidHide's. Once it has the controller open, hiding
//!    changes nothing, so Core no longer says "unplugged" there (screens.rs `hearing`).
//!
//! What only his PC can show: that Steam really keeps quiet then. Its pad is made inside the game (its overlay's), so no other
//! program can read it: his log of 1 Jan shows none in any Xbox slot while Red Dead Redemption ran. The log therefore says what
//! Steam was asked and whether Steam's own controller log named the layout after it, never that nothing got through.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Steam's own id for its Desktop layout.
const DESKTOP: u32 = 413_080;
/// Another controller used on the TV this recently is somebody playing: Steam is left alone.
const PLAYING: Duration = Duration::from_secs(60);

/// Steam was asked to keep its Desktop layout, and is owed the end of it.
static HELD: AtomicBool = AtomicBool::new(false);
/// One request at a time, in order.
static ASKING: Mutex<()> = Mutex::new(());
/// When each controller was last used (SDL ids), from guide.rs's loop.
static USED: Mutex<BTreeMap<u32, Instant>> = Mutex::new(BTreeMap::new());

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> { mutex.lock().unwrap_or_else(|error| error.into_inner()) }

/// Pure: whether Steam should be held now. `away`: a Steam Controller is on the monitor; `game`: one runs on the TV; `playing`: another one is used on the TV.
fn holds(away: bool, game: bool, steam: bool, playing: bool) -> bool { away && game && steam && !playing }

/// Pure: a controller used on the TV a moment ago, among these.
fn playing(used: &BTreeMap<u32, Instant>, now: Instant, away: impl Fn(u32) -> bool) -> bool {
    used.iter().any(|(id, at)| !away(*id) && now.saturating_duration_since(*at) < PLAYING)
}

/// guide.rs: this controller was just used. On the TV, while Steam is held for another one, Steam is let go for it.
pub fn used(id: u32, now: Instant) {
    lock(&USED).insert(id, now);
    if HELD.load(Ordering::Acquire) && !super::screens::on_monitor(id) { look(); }
}

/// A controller changed screen, a game came or went: asks Steam to hold or to let go, off the caller's thread.
pub fn look() {
    if !HELD.load(Ordering::Acquire) && super::screens::steam_there().is_empty() { return; }
    std::thread::Builder::new().name("Core Steam hold".into()).spawn(settle).ok();
}

/// The same, waited for (a controller is moving: screens.rs says what the game can still hear right after).
pub fn settle() {
    let _one = lock(&ASKING);
    let held = HELD.load(Ordering::Acquire);
    // One that plays through Core's own stand-in rests there already (mod.rs): Steam has no part in that game.
    let away = super::screens::steam_there().into_iter().any(|id| !super::stands_in_for(id));
    if !held && !away { return; }
    let steam = crate::eternal::steam_tools::steam_running();
    #[cfg(windows)]
    let game = crate::launcher::game_running() && !super::APP.get().is_some_and(crate::eternal::second_open::has_game);
    #[cfg(not(windows))]
    let game = false;
    let want = holds(away, game, steam, playing(&lock(&USED), Instant::now(), super::screens::on_monitor));
    if want == held { return; }
    // Steam forgets it as it closes, so there is nobody to tell then.
    if !steam { HELD.store(false, Ordering::Release); owe(false); return; }
    if want { owe(true); }
    match ask(if want { DESKTOP } else { 0 }) {
        Ok(()) => {
            HELD.store(want, Ordering::Release);
            if !want { owe(false); }
            crate::log::info(if want { "[core:screens] Steam was asked to keep the controller from the game while it's on the monitor" }
                else { "[core:screens] Steam was asked to give the game its controller back" });
        }
        Err(error) => crate::log::warn(&format!("[core:screens] Steam couldn't be asked to {} the controller: {error}", if want { "hold" } else { "give back" })),
    }
}

/// Whether Steam holds the controller back now (the log's line on what a game can still hear).
pub fn steam_held() -> bool { HELD.load(Ordering::Acquire) }

#[cfg(windows)]
fn ask(app: u32) -> Result<(), String> {
    let client = crate::library::steam::steam_client().ok_or("Steam wasn't found")?;
    let logs = client.parent().map(|folder| folder.join("logs"));
    let before = logs.as_ref().map(|logs| STEAMS_LOGS.iter().map(|name| std::fs::metadata(logs.join(name)).map(|data| data.len()).unwrap_or(0)).collect());
    // Quietly, as Core hands Steam its games: nothing comes forward for it.
    crate::steam_update_client::open_silently(&client, &format!("steam://forceinputappid/{app}"))?;
    if let Some((logs, before)) = logs.zip(before).filter(|_| app == DESKTOP) { say_what_steam_wrote(logs, before); }
    Ok(())
}
#[cfg(not(windows))]
fn ask(_app: u32) -> Result<(), String> { Err("Steam needs Windows here".into()) }

// What Steam is owed survives a Core that ended meanwhile.
fn note() -> Option<std::path::PathBuf> { super::store::root().map(|root| root.join("steam-held")) }
fn owe(yes: bool) {
    let Some(path) = note() else { return };
    if yes {
        if let Some(folder) = path.parent() { let _ = std::fs::create_dir_all(folder); }
        let _ = std::fs::write(path, b"1");
    } else if path.exists() { let _ = std::fs::remove_file(path); }
}
/// Core closes: Steam has its controllers back for whatever he plays next.
pub fn leave() { if HELD.swap(false, Ordering::AcqRel) && ask(0).is_ok() { owe(false); } }
/// Core starts: a hold the last Core left behind ends.
pub fn start() {
    if !note().is_some_and(|path| path.exists()) { return; }
    if crate::eternal::steam_tools::steam_running() && ask(0).is_err() { return; }
    owe(false);
    crate::log::info("[core:screens] Steam gives games their controller again (left from Core's last run)");
}

// ——— What Steam wrote about it ———

#[cfg(windows)]
const STEAMS_LOGS: [&str; 2] = ["controller.txt", "controller_ui.txt"];

/// Pure: how many of these lines name Steam's Desktop layout. Only ever counted: the lines hold the account's number.
fn names_desktop(text: &str) -> usize { text.lines().filter(|line| line.contains("413080")).count() }

/// A moment after Steam was asked: whether its own controller log named the Desktop layout since.
#[cfg(windows)]
fn say_what_steam_wrote(logs: std::path::PathBuf, before: Vec<u64>) {
    std::thread::Builder::new().name("Core Steam hold log".into()).spawn(move || {
        std::thread::sleep(Duration::from_secs(2));
        let mut read = false;
        let mut named = 0;
        for (name, from) in STEAMS_LOGS.iter().zip(before) {
            use std::io::{Read, Seek, SeekFrom};
            let Ok(mut file) = std::fs::File::open(logs.join(name)) else { continue };
            let from = if file.metadata().map(|data| data.len()).unwrap_or(0) < from { 0 } else { from };
            let mut bytes = Vec::new();
            if file.seek(SeekFrom::Start(from)).is_ok() && file.take(1 << 20).read_to_end(&mut bytes).is_ok() { read = true; named += names_desktop(&String::from_utf8_lossy(&bytes)); }
        }
        crate::log::info(&format!("[core:screens] Steam's own controller log {}", if !read { "couldn't be read" }
            else if named > 0 { "names its Desktop layout since: it heard Core" } else { "doesn't name its Desktop layout since: it may not have heard Core" }));
    }).ok();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steam_is_held_only_for_a_game_and_never_from_someone_playing_on_the_tv() {
        assert!(holds(true, true, true, false));
        for (away, game, steam, other) in [(false, true, true, false), (true, false, true, false), (true, true, false, false), (true, true, true, true)] {
            assert!(!holds(away, game, steam, other));
        }
        let now = Instant::now();
        let used: BTreeMap<u32, Instant> = [(1, now), (2, now)].into_iter().collect();
        assert!(playing(&used, now, |id| id == 1), "the second controller plays on the TV");
        assert!(!playing(&used, now, |_| true));
        assert!(!playing(&used, now + PLAYING, |id| id == 1), "left on the table since");
    }

    #[test]
    fn steams_log_is_only_counted() {
        assert_eq!(names_desktop("[2027-01-01] Loaded config for app 413080\nLoaded config for app 2668510\n"), 1);
        assert_eq!(names_desktop(""), 0);
    }
}
