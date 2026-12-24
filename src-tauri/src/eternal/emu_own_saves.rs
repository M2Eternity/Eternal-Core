//! Core 3.3.0: saves that stay with the games. mGBA and melonDS on their own write each game's save (and save states)
//! beside the ROM, unless their settings name a folder of their own: mGBA's `savegamePath` and `savestatePath`
//! (config.ini), melonDS's `SaveFilePath` and `SavestatePath` (melonDS.toml). backup.rs copies those files only (never the
//! games beside them), emu_move.rs refuses a move that would leave a folder of its own behind, and save sync (places.rs)
//! follows the folder.

use std::path::{Path, PathBuf};

/// Whether this emulator keeps its saves this way.
pub fn beside_games(preset: &str) -> bool { matches!(preset, "mgba" | "melonds") }

/// Which emulator a program is, for the callers that only have its path.
pub fn preset_of(program: &Path) -> Option<&'static str> {
    let name = program.file_name()?.to_str()?.to_ascii_lowercase();
    match name.as_str() { "mgba.exe" => Some("mgba"), "melonds.exe" => Some("melonds"), _ => None }
}

/// A save or a save state of either (`.sav`, mGBA's `.ss0` to `.ss9`, melonDS's `.ml1` to `.ml8`).
pub fn is_save(name: &str) -> bool {
    let Some((stem, extension)) = name.rsplit_once('.') else { return false };
    !stem.is_empty() && matches!(extension.to_ascii_lowercase().as_bytes(), b"sav" | [b's', b's', b'0'..=b'9'] | [b'm', b'l', b'0'..=b'9'])
}

/// Pure: one value of mGBA's config.ini (any section), when it's set.
pub fn mgba_value(config: &str, key: &str) -> Option<String> {
    config.lines().find_map(|line| {
        let (name, value) = line.trim().split_once('=')?;
        (name.trim().eq_ignore_ascii_case(key)).then(|| value.trim().trim_matches('"').to_owned())
    }).filter(|value| !value.is_empty())
}

/// Pure: one value of melonDS.toml, at the top or inside one of its tables (`[Instance0]`), when it's set.
pub fn melonds_value(config: &str, key: &str) -> Option<String> {
    fn find(table: &dyn toml_edit::TableLike, key: &str, depth: usize) -> Option<String> {
        if let Some(value) = table.get(key).and_then(|item| item.as_str()).map(str::trim).filter(|value| !value.is_empty()) { return Some(value.to_owned()); }
        if depth == 0 { return None; }
        table.iter().filter_map(|(_, item)| item.as_table_like()).find_map(|inner| find(inner, key, depth - 1))
    }
    let document = config.parse::<toml_edit::DocumentMut>().ok()?;
    find(document.as_table(), key, 2)
}

/// The settings files the emulator may read, the portable one first.
fn configs(preset: &str, program: &Path) -> Vec<PathBuf> {
    let Some(base) = program.parent() else { return Vec::new() };
    let known = |name: &str| std::env::var_os(name).map(PathBuf::from).filter(|path| path.is_absolute());
    let mut list = Vec::new();
    match preset {
        "mgba" => {
            if base.join("portable.ini").is_file() { return vec![base.join("config.ini")]; }
            list.extend(known("APPDATA").map(|dir| dir.join(r"mGBA").join("config.ini")));
        }
        "melonds" => {
            if base.join("portable").is_dir() { return vec![base.join("portable").join("melonDS.toml")]; }
            list.push(base.join("melonDS.toml"));
            list.extend(known("LOCALAPPDATA").map(|dir| dir.join("melonDS").join("melonDS").join("melonDS.toml")));
        }
        _ => {}
    }
    list
}

/// The folders its settings name for saves and save states, as (what, folder): none means beside each game.
pub fn own_folders(preset: &str, program: &Path) -> Vec<(&'static str, PathBuf)> {
    let Some(base) = program.parent() else { return Vec::new() };
    let Some(text) = configs(preset, program).into_iter().find(|path| path.is_file())
        .and_then(|path| std::fs::read_to_string(path).ok()) else { return Vec::new() };
    let read = |mgba: &str, melonds: &str| if preset == "mgba" { mgba_value(&text, mgba) } else { melonds_value(&text, melonds) };
    [("saves", read("savegamePath", "SaveFilePath")), ("states", read("savestatePath", "SavestatePath"))].into_iter()
        .filter_map(|(what, value)| Some((what, base.join(value?)))).collect()
}

/// The one folder every game's save goes to, when the settings name one.
pub fn save_folder(preset: &str, program: &Path) -> Option<PathBuf> {
    own_folders(preset, program).into_iter().find(|(what, _)| *what == "saves").map(|(_, folder)| folder)
}

/// Copies the save files under `from` into `to`, folders kept, never anything else (the games stay out). Returns how many.
pub fn copy_saves(from: &Path, to: &Path, budget: &mut u64) -> u32 {
    let mut seen = 0;
    walk(from, to, budget, 4, &mut seen)
}

fn walk(from: &Path, to: &Path, budget: &mut u64, depth: u32, seen: &mut u32) -> u32 {
    let mut copied = 0;
    for entry in std::fs::read_dir(from).into_iter().flatten().flatten() {
        *seen += 1;
        if *seen > 100_000 { return copied; }
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_symlink() { continue; }
        let target = to.join(entry.file_name());
        if kind.is_dir() {
            if depth > 0 { copied += walk(&entry.path(), &target, budget, depth - 1, seen); }
            continue;
        }
        if !entry.file_name().to_str().is_some_and(is_save) { continue; }
        let size = entry.metadata().map(|meta| meta.len()).unwrap_or(u64::MAX);
        if size > *budget || std::fs::create_dir_all(to).is_err() { continue; }
        // A save the emulator holds open is skipped, not fatal.
        if std::fs::copy(entry.path(), &target).is_ok() { *budget -= size; copied += 1; }
    }
    copied
}

/// Where the games of a copied folder were, written beside the copies so they go back to the same place.
const PLACE: &str = "folder.txt";

/// Copies the saves of one emulator into a restore point (`target` is its folder there). `folders`: its games' folders.
pub fn keep(preset: &str, program: &Path, folders: &[String], target: &Path, budget: &mut u64) -> bool {
    let mut copied = 0;
    for (what, folder) in own_folders(preset, program) { copied += copy_saves(&folder, &target.join("own").join(what), budget); }
    for (index, folder) in folders.iter().enumerate().filter(|(_, folder)| Path::new(folder.as_str()).is_absolute()) {
        let into = target.join("games").join(index.to_string());
        let found = copy_saves(Path::new(folder), &into.join("files"), budget);
        if found > 0 && std::fs::write(into.join(PLACE), folder).is_ok() { copied += found; }
    }
    copied > 0
}

/// Puts them back: only into a folder that's still one of the emulator's own or his games', never into OneDrive.
pub fn put_back(preset: &str, program: &Path, folders: &[String], source: &Path) -> Result<(), String> {
    const FAILED: &str = "Couldn't put the saves back";
    let mut budget = u64::MAX;
    let mut put = |from: &Path, to: &Path| -> Result<(), String> {
        if !from.is_dir() { return Ok(()); }
        if crate::eternal::core_folders::is_onedrive(to) { return Err("Those saves were in OneDrive, where Core never writes".into()); }
        if copy_saves(from, to, &mut budget) == 0 { return Err(FAILED.into()); }
        Ok(())
    };
    for (what, folder) in own_folders(preset, program) { put(&source.join("own").join(what), &folder)?; }
    for entry in std::fs::read_dir(source.join("games")).into_iter().flatten().flatten() {
        let Ok(was) = std::fs::read_to_string(entry.path().join(PLACE)) else { continue };
        let was = was.trim();
        if !folders.iter().any(|folder| same(folder, was)) {
            crate::log::warn(&format!("[core] backup: {preset} saves not put back into {was}: its games aren't there any more"));
            continue;
        }
        put(&entry.path().join("files"), Path::new(was))?;
    }
    Ok(())
}

fn same(a: &str, b: &str) -> bool {
    let plain = |text: &str| text.replace('/', "\\").trim_end_matches('\\').to_lowercase();
    plain(a) == plain(b)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_saves_and_states_count() {
        for name in ["Zelda.sav", "Zelda.SAV", "Zelda.ss1", "Mario Kart DS.ml3"] { assert!(is_save(name), "{name}"); }
        for name in ["Zelda.gba", "Zelda.nds", "Zelda.srm", ".sav", "sav", "Zelda.ssx", "Zelda.ml", "Zelda.ss10"] { assert!(!is_save(name), "{name}"); }
    }

    #[test]
    fn folders_of_their_own_are_read_from_the_settings() {
        let mgba = "[ports.qt]\nsavegamePath=C:/Saves/GBA\nsavestatePath=\n";
        assert_eq!(mgba_value(mgba, "savegamePath").as_deref(), Some("C:/Saves/GBA"));
        assert_eq!(mgba_value(mgba, "savestatePath"), None);
        let melonds = "Other = 1\n[Instance0]\nSaveFilePath = 'D:\\Saves\\DS'\nSavestatePath = \"\"\n";
        assert_eq!(melonds_value(melonds, "SaveFilePath").as_deref(), Some(r"D:\Saves\DS"));
        assert_eq!(melonds_value(melonds, "SavestatePath"), None);
        assert_eq!(melonds_value("not toml [", "SaveFilePath"), None);
        assert_eq!(preset_of(Path::new("C:/e/mGBA.exe")), Some("mgba"));
        assert_eq!(preset_of(Path::new("C:/e/retroarch.exe")), None);
    }

    #[test]
    fn saves_beside_the_games_come_and_go_without_the_games() {
        let root = std::env::temp_dir().join(format!("core-own-saves-{}", std::process::id()));
        let games = root.join("roms").join("gba");
        std::fs::create_dir_all(games.join("hacks")).unwrap();
        std::fs::create_dir_all(root.join("mgba")).unwrap();
        std::fs::write(root.join("mgba").join("portable.ini"), "").unwrap();
        for (name, bytes) in [("Zelda.gba", "game"), ("Zelda.sav", "save"), ("Zelda.ss1", "state"), ("hacks/Emerald.sav", "hack")] {
            std::fs::write(games.join(name), bytes).unwrap();
        }
        let program = root.join("mgba").join("mGBA.exe");
        let folders = vec![games.to_string_lossy().into_owned()];
        let point = root.join("point");
        let mut budget = u64::MAX;
        assert!(keep("mgba", &program, &folders, &point, &mut budget));
        assert!(!point.join("games").join("0").join("files").join("Zelda.gba").exists(), "the game stays out");
        std::fs::write(games.join("Zelda.sav"), "newer").unwrap();
        put_back("mgba", &program, &folders, &point).unwrap();
        assert_eq!(std::fs::read(games.join("Zelda.sav")).unwrap(), b"save");
        assert_eq!(std::fs::read(games.join("hacks").join("Emerald.sav")).unwrap(), b"hack");
        assert_eq!(std::fs::read(games.join("Zelda.gba")).unwrap(), b"game");
        // Another folder than the one they came from is never written.
        std::fs::write(games.join("Zelda.sav"), "mine").unwrap();
        put_back("mgba", &program, &[root.join("elsewhere").to_string_lossy().into_owned()], &point).unwrap();
        assert_eq!(std::fs::read(games.join("Zelda.sav")).unwrap(), b"mine");
        let _ = std::fs::remove_dir_all(&root);
    }
}
