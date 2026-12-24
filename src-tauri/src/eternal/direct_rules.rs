//! Core 3.3.0, direct downloads: the rules alone, with no Windows, files, settings or crates besides serde's derive, so
//! they can be compiled and tested by themselves. direct_downloads.rs keeps the state and asks them.
//!
//! "One game first": a store's switch starts as a trial on one game he picks. Until that game installed directly, shows in
//! the store's own app, started once and started again after a Windows restart, every other game goes today's way. Only then
//! Core offers to make direct the usual way for that store, and only his press does it.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Mode {
    /// Today's way for every game.
    #[default]
    Off,
    /// Direct for the one game he picked, today's way for every other.
    Trying,
    /// Direct is this store's usual way; the store's app is the backup.
    Usual,
}

/// The one game a store is tried on. Each stamp is when that step was first seen (Unix seconds), 0 while it wasn't.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Trial {
    pub id: String,
    pub name: String,
    /// Core downloaded and installed it itself.
    pub installed: i64,
    /// The store's own app has it on record as installed.
    pub seen: i64,
    pub started: i64,
    /// Started again after Windows was restarted.
    pub again: i64,
    /// Direct didn't work for it ("refused"), or it was uninstalled before the trial ended ("removed").
    pub failed: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct StoreState {
    pub mode: Mode,
    pub trial: Option<Trial>,
    /// The game that passed the whole trial once: turning the switch on again needs no second one.
    pub proven: String,
}

/// Where a trial stands: the step he or Core does next.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Step { Pick, Install, Seen, Start, Restart, Again, Ready, Failed }

/// What a look at the PC found for the trial's game.
#[derive(Clone, Copy, Debug, Default)]
pub struct Facts {
    pub installed: bool,
    pub seen: bool,
    pub running: bool,
    /// When Windows last started (Unix seconds).
    pub boot: i64,
}

impl StoreState {
    /// Whether this game may go the direct way now.
    pub fn allows(&self, id: &str) -> bool {
        match self.mode {
            Mode::Off => false,
            Mode::Usual => true,
            Mode::Trying => self.trial.as_ref().is_some_and(|trial| trial.id == id && trial.failed.is_empty()),
        }
    }

    pub fn step(&self) -> Step {
        let Some(trial) = &self.trial else { return Step::Pick };
        if !trial.failed.is_empty() { Step::Failed }
        else if trial.installed == 0 { Step::Install }
        else if trial.started == 0 { Step::Start }
        else if trial.seen == 0 { Step::Seen }
        else if trial.again == 0 { Step::Restart }
        else { Step::Ready }
    }

    /// The step in words that change with Windows' restart: after it, only starting the game again is left.
    pub fn step_now(&self, boot: i64) -> Step {
        match (self.step(), &self.trial) {
            (Step::Restart, Some(trial)) if restarted(boot, trial.started) => Step::Again,
            (step, _) => step,
        }
    }

    /// His switch. On needs the store's sign-in, and starts the trial unless a game already passed it.
    pub fn switch(&mut self, on: bool, signed_in: bool) -> Result<(), &'static str> {
        if !on {
            self.mode = Mode::Off;
            self.trial = None;
            return Ok(());
        }
        if !signed_in { return Err("Sign in first"); }
        if self.mode == Mode::Off {
            self.mode = if self.proven.is_empty() { Mode::Trying } else { Mode::Usual };
            self.trial = None;
        }
        Ok(())
    }

    /// The one game to try, or another one in its place.
    pub fn pick(&mut self, id: &str, name: &str) -> Result<(), &'static str> {
        if self.mode != Mode::Trying { return Err("Turn direct downloads on first"); }
        self.trial = Some(Trial { id: id.to_owned(), name: name.to_owned(), ..Trial::default() });
        Ok(())
    }

    /// Core's own download of `id` ended with the game installed.
    pub fn installed(&mut self, id: &str, now: i64) -> bool {
        match self.trial_mut(id) {
            Some(trial) if trial.installed == 0 => { trial.installed = now.max(1); trial.failed.clear(); true }
            _ => false,
        }
    }

    /// Core's own download of `id` failed or was refused: the store's app takes that game.
    pub fn refused(&mut self, id: &str) -> bool {
        match self.trial_mut(id) {
            Some(trial) if trial.installed == 0 && trial.failed.is_empty() => { trial.failed = "refused".into(); true }
            _ => false,
        }
    }

    /// One look at the PC. True when something changed.
    pub fn look(&mut self, facts: Facts, now: i64) -> bool {
        if self.mode != Mode::Trying { return false; }
        let Some(trial) = self.trial.as_mut().filter(|trial| trial.installed > 0 && trial.failed.is_empty()) else { return false };
        let before = trial.clone();
        if !facts.installed {
            // Not at once after the install: the library may not have read it yet.
            if trial.again == 0 && now - trial.installed > SETTLE { trial.failed = "removed".into(); }
            return *trial != before;
        }
        if facts.seen && trial.seen == 0 { trial.seen = now; }
        if facts.running {
            if trial.started == 0 { trial.started = now; }
            else if trial.again == 0 && restarted(facts.boot, trial.started) { trial.again = now; }
        }
        *trial != before
    }

    /// His press on "make it the usual way": only once the whole trial is through.
    pub fn make_usual(&mut self) -> Result<(), &'static str> {
        if self.mode != Mode::Trying || self.step() != Step::Ready { return Err("The trial isn't finished yet"); }
        self.proven = self.trial.take().map(|trial| trial.name).unwrap_or_default();
        self.mode = Mode::Usual;
        Ok(())
    }

    fn trial_mut(&mut self, id: &str) -> Option<&mut Trial> {
        if self.mode != Mode::Trying { return None; }
        self.trial.as_mut().filter(|trial| trial.id == id)
    }
}

/// How long after an install the library may still not list the game.
const SETTLE: i64 = 10 * 60;

/// Windows started after `since`. (A shutdown with Windows' fast start-up keeps the old session and doesn't count; a
/// restart does.)
pub fn restarted(boot: i64, since: i64) -> bool { since > 0 && boot > since }

// ---- Direct Steam downloads across a restart of Core --------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AfterStart { Resume, ShowPaused }

/// A direct download the journal still holds when Core starts: one that was running goes on, one he paused stays paused, and
/// without the switch or the sign-in it waits as paused (Resume then asks Steam).
pub fn after_start(paused: bool, allowed: bool, linked: bool) -> AfterStart {
    if !paused && allowed && linked { AfterStart::Resume } else { AfterStart::ShowPaused }
}

/// Whether a cancelled download's own folder may go: `<library>\steamapps\common\<one name>`, made by this download, with no
/// Steam record of any game in it.
pub fn may_clear(library: &str, dir: &str, made_here: bool, recorded: &[String]) -> bool {
    let plain = |text: &str| text.replace('/', "\\").trim_end_matches('\\').to_lowercase();
    let (library, dir) = (plain(library), plain(dir));
    let Some(name) = dir.strip_prefix(&format!("{library}\\steamapps\\common\\")) else { return false };
    made_here && !library.is_empty() && !name.is_empty() && !name.contains('\\') && name != "." && name != ".."
        && !recorded.iter().any(|other| plain(other) == name)
}

// ---- A sign-in too long for one entry of Windows' Credential Manager ----------------------------------------------------

/// Credential Manager holds 2,560 bytes an entry.
pub const PART: usize = 2400;
/// More parts than this isn't a sign-in.
pub const MAX_PARTS: usize = 12;

/// The value cut into parts of at most `PART` bytes, never inside a letter.
pub fn split_parts(text: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut rest = text;
    while rest.len() > PART {
        let mut at = PART;
        while !rest.is_char_boundary(at) { at -= 1; }
        let (part, left) = rest.split_at(at);
        parts.push(part);
        rest = left;
    }
    if !rest.is_empty() { parts.push(rest); }
    parts
}

/// The entry that says where the parts are: the set ("a" or "b"), how many, and a check of the whole value, so a half-written
/// one is never read back as a sign-in.
pub fn head(set: char, text: &str) -> String { format!("{set}:{}:{:016x}", split_parts(text).len(), check(text)) }

pub fn read_head(head: &str) -> Option<(char, usize, u64)> {
    let mut fields = head.split(':');
    let set = fields.next()?.chars().next().filter(|set| matches!(set, 'a' | 'b'))?;
    let count = fields.next()?.parse().ok().filter(|count| (1..=MAX_PARTS).contains(count))?;
    let check = u64::from_str_radix(fields.next()?, 16).ok()?;
    fields.next().is_none().then_some((set, count, check))
}

/// The set the next write goes to, so the one in use stays whole until the new one is.
pub fn other_set(set: Option<char>) -> char { if set == Some('a') { 'b' } else { 'a' } }

/// FNV-1a: only to notice a torn write, not to protect anything.
pub fn check(text: &str) -> u64 {
    text.bytes().fold(0xcbf2_9ce4_8422_2325, |hash, byte| (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn trying(id: &str) -> StoreState {
        let mut store = StoreState::default();
        store.switch(true, true).unwrap();
        store.pick(id, "Hollow Knight").unwrap();
        store
    }

    #[test]
    fn a_store_is_off_until_he_signs_in_and_turns_it_on() {
        let mut store = StoreState::default();
        assert!(!store.allows("steam:1"));
        assert_eq!(store.switch(true, false), Err("Sign in first"));
        assert_eq!(store.mode, Mode::Off);
        store.switch(true, true).unwrap();
        assert_eq!((store.mode, store.step()), (Mode::Trying, Step::Pick));
        assert!(!store.allows("steam:1"), "no game goes direct before he picked the one to try");
    }

    #[test]
    fn only_the_picked_game_goes_direct_while_trying() {
        let store = trying("steam:1");
        assert!(store.allows("steam:1") && !store.allows("steam:2"));
    }

    #[test]
    fn every_step_is_needed_before_direct_can_be_the_usual_way() {
        let mut store = trying("steam:1");
        assert!(store.make_usual().is_err());
        // Running before Core installed it says nothing.
        assert!(!store.look(Facts { installed: true, seen: true, running: true, boot: 5 }, 10));
        assert!(store.installed("steam:1", 100) && !store.installed("steam:1", 101) && !store.installed("steam:2", 100));
        assert_eq!(store.step(), Step::Start);
        store.look(Facts { installed: true, seen: false, running: true, boot: 50 }, 200);
        assert_eq!(store.step(), Step::Seen);
        store.look(Facts { installed: true, seen: true, running: true, boot: 50 }, 210);
        assert_eq!((store.step(), store.step_now(50)), (Step::Restart, Step::Restart));
        assert!(store.make_usual().is_err(), "the same Windows session is no proof");
        // Windows restarted: still not enough until the game started again.
        assert!(!store.look(Facts { installed: true, seen: true, running: false, boot: 300 }, 400));
        assert_eq!(store.step_now(300), Step::Again);
        assert!(store.make_usual().is_err());
        assert!(store.look(Facts { installed: true, seen: true, running: true, boot: 300 }, 500));
        assert_eq!(store.step(), Step::Ready);
        assert_eq!(store.mode, Mode::Trying, "Core offers it, his press makes it so");
        store.make_usual().unwrap();
        assert!(store.allows("steam:2") && store.proven == "Hollow Knight" && store.trial.is_none());
    }

    #[test]
    fn a_passed_trial_isnt_asked_twice() {
        let mut store = StoreState { mode: Mode::Usual, trial: None, proven: "Hollow Knight".into() };
        store.switch(false, true).unwrap();
        assert!(!store.allows("steam:1"));
        store.switch(true, true).unwrap();
        assert_eq!(store.mode, Mode::Usual);
        // Pressing on when it is on changes nothing.
        store.switch(true, true).unwrap();
        assert_eq!(store.mode, Mode::Usual);
        assert!(store.pick("steam:1", "x").is_err());
    }

    #[test]
    fn a_refused_or_removed_game_goes_todays_way_and_another_can_be_picked() {
        let mut store = trying("steam:1");
        assert!(store.refused("steam:1") && !store.refused("steam:1"));
        assert_eq!(store.step(), Step::Failed);
        assert!(!store.allows("steam:1"));
        store.pick("steam:2", "Celeste").unwrap();
        assert!(store.allows("steam:2"));
        store.installed("steam:2", 1000);
        assert!(!store.look(Facts::default(), 1000 + SETTLE), "the library may not list it yet");
        assert!(store.look(Facts::default(), 1001 + SETTLE));
        assert_eq!(store.trial.as_ref().unwrap().failed, "removed");
        // A failure after the install isn't the direct download's.
        let mut store = trying("steam:3");
        store.installed("steam:3", 5);
        assert!(!store.refused("steam:3"));
    }

    #[test]
    fn after_core_restarts_only_what_was_running_goes_on() {
        assert_eq!(after_start(false, true, true), AfterStart::Resume);
        assert_eq!(after_start(true, true, true), AfterStart::ShowPaused);
        assert_eq!(after_start(false, false, true), AfterStart::ShowPaused);
        assert_eq!(after_start(false, true, false), AfterStart::ShowPaused);
    }

    #[test]
    fn cancel_clears_only_the_folder_this_download_made() {
        let none: [String; 0] = [];
        assert!(may_clear(r"D:\SteamLibrary", r"D:\SteamLibrary\steamapps\common\Celeste", true, &none));
        assert!(may_clear("D:/SteamLibrary/", "d:/steamlibrary/steamapps/common/Celeste", true, &["Portal 2".into()]));
        assert!(!may_clear(r"D:\SteamLibrary", r"D:\SteamLibrary\steamapps\common\Celeste", false, &none));
        assert!(!may_clear(r"D:\SteamLibrary", r"D:\SteamLibrary\steamapps\common\Celeste", true, &["celeste".into()]));
        for other in [r"D:\SteamLibrary\steamapps\common", r"D:\SteamLibrary\steamapps\common\", r"D:\SteamLibrary\steamapps\common\A\B",
            r"D:\Other\steamapps\common\Celeste", r"D:\SteamLibrary\steamapps\common\.."] {
            assert!(!may_clear(r"D:\SteamLibrary", other, true, &none), "{other}");
        }
        assert!(!may_clear("", r"\steamapps\common\Celeste", true, &none));
    }

    #[test]
    fn a_long_sign_in_comes_back_whole_or_not_at_all() {
        let text = "é".repeat(3000);
        let parts = split_parts(&text);
        assert!(parts.len() == 3 && parts.iter().all(|part| part.len() <= PART));
        assert_eq!(parts.concat(), text);
        assert_eq!(split_parts("short"), ["short"]);
        assert!(split_parts("").is_empty());
        let (set, count, sum) = read_head(&head('b', &text)).unwrap();
        assert_eq!((set, count, sum), ('b', 3, check(&text)));
        assert_ne!(check(&text[2..]), sum);
        for bad in ["", "c:1:00", "a:0:00", "a:99:00", "a:1", "a:1:zz", "a:1:00:1"] { assert!(read_head(bad).is_none(), "{bad}"); }
        assert_eq!((other_set(None), other_set(Some('a')), other_set(Some('b'))), ('a', 'b', 'a'));
    }
}
