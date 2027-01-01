//! Core 4.0.1: Core's folders can't be lost to a read that comes too early.
//!
//! What went wrong in 4.0.0 (his report, 31 Dec: "after a restart it put me on 3.5"): the plugin's setup runs before
//! lib.rs's own setup, where `paths::init` is. A new check there (amd_driver::watch) read `paths::get()` at once, and the
//! old `get` then fixed a throwaway folder in Temp for the whole run; `init` after it did nothing and said nothing. So
//! sign-ins looked gone, the update's record wasn't seen, and the version before was put back over a working Core.
//!
//! Now Core's own starts run after the folders are set (`eternal::start`, one line in lib.rs), and a read before that,
//! should one ever come back, gets a throwaway folder for itself only: `set` always wins for everything after it, and the
//! log names the line of code that asked too early. scripts/eternal/start_check.ps1 starts the built Core and fails the
//! build on that line or on a folder in Temp.

use crate::paths::Paths;
use std::sync::{Mutex, OnceLock};

/// How many early readers are remembered by name.
const NAMES: usize = 20;

pub struct Folders {
    set: OnceLock<Paths>,
    early: OnceLock<Paths>,
    early_by: Mutex<Vec<String>>,
}

impl Folders {
    #[allow(clippy::new_without_default)]
    pub const fn new() -> Self { Folders { set: OnceLock::new(), early: OnceLock::new(), early_by: Mutex::new(Vec::new()) } }

    /// The real folders. False: they were set already, and stay as they were.
    pub fn set(&self, paths: Paths) -> bool { self.set.set(paths).is_ok() }

    /// The real folders, or (before `set`) a throwaway one that never stands in for them later.
    #[track_caller]
    pub fn get(&self) -> &Paths {
        if let Some(paths) = self.set.get() { return paths; }
        let at = std::panic::Location::caller();
        if let Ok(mut by) = self.early_by.lock() {
            let name = format!("{}:{}", at.file(), at.line());
            if by.len() < NAMES && !by.contains(&name) { by.push(name); }
        }
        self.early.get_or_init(|| Paths::isolated(&std::env::temp_dir().join(format!("aster-paths-{}", std::process::id()))))
    }

    /// Who asked before `set` (file and line), since last asked.
    pub fn early_readers(&self) -> Vec<String> { self.early_by.lock().map(|mut by| std::mem::take(&mut *by)).unwrap_or_default() }
}

/// Said in the log once the folders are set and the log is open (`eternal::start`). start_check.ps1 looks for these words.
pub fn report(folders: &Folders) {
    let by = folders.early_readers();
    if !by.is_empty() { crate::log::warn(&format!("[core:folders] Core's folders were read before they were set, by {}", by.join(", "))); }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn a_read_too_early_never_takes_the_real_folders_place() {
        let folders = Folders::new();
        let early = folders.get().cache().to_path_buf();
        assert!(early.to_string_lossy().contains("aster-paths-"), "before they're set: a throwaway folder");
        let real = Paths::unified(Path::new("/l/Aster"), None);
        assert!(folders.set(real.clone()), "4.0.0: this was refused, silently");
        assert_eq!(folders.get(), &real);
        assert_eq!(folders.get().cache(), Path::new("/l/Aster").join("Cache"));
        let by = folders.early_readers();
        assert_eq!(by.len(), 1, "one early reader, named once: {by:?}");
        assert!(by[0].contains("paths_guard.rs"), "named by its own line: {by:?}");
        assert!(!folders.set(Paths::isolated(Path::new("/other"))), "set once");
        assert_eq!(folders.get(), &real);
    }

    #[test]
    fn nothing_of_cores_starts_before_the_folders_are_set() {
        let plugin = include_str!("mod.rs").replace("\r\n", "\n");
        let init = plugin.find("pub fn init() -> TauriPlugin<Wry> {").expect("the plugin");
        let init = &plugin[init..];
        let init = &init[..init.find("\n}\n").expect("its end")];
        assert!(!init.contains(".setup("), "the plugin's setup runs before paths::init: starts belong in eternal::start");
        let lib = include_str!("../lib.rs").replace("\r\n", "\n");
        let run = &lib[lib.find("\npub fn run() {").expect("run")..];
        let set = run.find("paths::init(folders.clone());").expect("the folders are set in run");
        let start = run.find("eternal::start(app.handle())").expect("Core's starts run in run");
        assert!(set < start, "the folders first, then Core's starts");
        assert!(!run[..set].contains("paths::get()"), "nothing in run reads the folders before they're set");
    }
}
