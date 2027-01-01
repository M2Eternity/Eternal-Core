// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! The achievements of a game the player added from this PC, when it keeps them itself through Goldberg or its
//! successor gbe_fork: the list is in the game's own folder, what was unlocked where they save it. Both are only read.
//! https://github.com/Detanup01/gbe_fork/blob/dev/post_build/README.release.md
use std::collections::{HashMap, VecDeque};
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;

use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::library::launchers::{emulator_saves, field, here, json, listed, text, when, yes};
use crate::model::{Achievement, AchievementProgress, Game};

const MAX_FOLDERS: usize = 400;
const MAX_DEPTH: usize = 7;
const MAX_ICON: u64 = 4 * 1024 * 1024;

/// A game of the player's own that no emulator of a console runs.
pub(crate) fn may_have(game: &Game) -> bool {
    game.source == "custom" && !game.is_app() && game.install_dir.as_deref().is_some_and(|folder| !folder.is_empty())
        && game.emulation_platform.is_none() && game.emulated_title_path.is_none() && !game.id.starts_with("custom:emu-")
        && crate::emulator_achievements::Provider::for_game(game).is_none()
}

/// Whether there is anything to tell while the game runs: it carries a list, and does not tell of it on its own.
pub(crate) fn to_follow(game: &Game) -> bool { may_have(game) && Place::of(game).is_some_and(|place| !place.announces()) }

/// None for a game that keeps no achievements.
pub(crate) fn get(game: &Game, language: &str) -> Result<Option<Vec<Achievement>>, String> {
    if !may_have(game) { return Ok(None); }
    let Some(place) = Place::of(game) else { return Ok(None) };
    place.list(language, &crate::rpcs3_trophies::icon_cache()).map(Some)
}

struct Place { settings: PathBuf, app: u32, saves: Vec<PathBuf> }

impl Place {
    fn of(game: &Game) -> Option<Self> {
        // Searched for once: the page and the notices ask again and again.
        static FOUND: Mutex<Option<HashMap<String, PathBuf>>> = Mutex::new(None);
        let folder = game.install_dir.as_deref()?;
        // Two games can share a folder.
        let key = format!("{folder}|{}", game.exe_names.join("|"));
        let known = FOUND.lock().unwrap_or_else(|error| error.into_inner()).as_ref().and_then(|found| found.get(&key).cloned());
        let program = Path::new(folder);
        let settings = known.filter(|settings| settings.join("achievements.json").is_file()).or_else(|| {
            let settings = settings_folder(program, &game.exe_names)?;
            FOUND.lock().unwrap_or_else(|error| error.into_inner()).get_or_insert_default().insert(key, settings.clone());
            Some(settings)
        })?;
        Self::read(settings, program, emulator_saves())
    }

    fn read(settings: PathBuf, program: &Path, usual: Vec<PathBuf>) -> Option<Self> {
        let library = settings.parent()?.to_owned();
        // 480 is Steam's own test game: many games say they are it, and would share what was unlocked.
        let app = [&settings, &program.to_owned(), &library].iter()
            .find_map(|folder| small(&folder.join("steam_appid.txt"))?.lines().next()?.trim().parse::<u32>().ok())
            .filter(|app| *app != 0 && *app != 480)?;
        let ini = small(&settings.join("configs.user.ini")).unwrap_or_default();
        let own = setting(&ini, "user::saves", "local_save_path")
            .or_else(|| small(&library.join("local_save.txt"))?.lines().next().map(|line| line.trim().to_owned()).filter(|line| !line.is_empty()))
            .map(|path| plain(&library.join(path)))
            // Or the player's own name for the usual folder.
            .or_else(|| {
                let name = setting(&ini, "user::saves", "saves_folder_name")?;
                let mut parts = Path::new(&name).components();
                let one = matches!((parts.next(), parts.next()), (Some(Component::Normal(_)), None));
                usual.first()?.parent().filter(|_| one).map(|folder| folder.join(&name))
            });
        // The game saves in one place only: what is in the others belongs to another copy of it.
        let saves = own.map_or(usual, |folder| vec![folder]);
        Some(Self { settings, app, saves: saves.into_iter().filter(|folder| here(folder)).collect() })
    }

    /// Its own notices are on in the game: one or the other, never both.
    fn announces(&self) -> bool {
        let files: Vec<String> = std::iter::once(self.settings.clone()).chain(self.saves.first().map(|folder| folder.join("settings")))
            .filter_map(|folder| small(&folder.join("configs.overlay.ini"))).collect();
        let on = |key: &str| files.iter().find_map(|ini| setting(ini, "overlay::general", key))
            .is_some_and(|value| value == "1" || value.eq_ignore_ascii_case("true"));
        on("enable_experimental_overlay") && !on("disable_achievement_notification")
    }

    fn list(&self, language: &str, pictures: &Path) -> Result<Vec<Achievement>, String> {
        type Stamp = Option<(SystemTime, u64)>;
        type Kept = (Stamp, Stamp, String, Vec<Achievement>);
        static LAST: Mutex<Option<HashMap<PathBuf, Kept>>> = Mutex::new(None);
        let stamp = |file: &Path| std::fs::metadata(file).ok().and_then(|meta| Some((meta.modified().ok()?, meta.len())));
        let definitions = self.settings.join("achievements.json");
        let saved = self.saves.iter().map(|folder| folder.join(self.app.to_string()).join("achievements.json")).filter(|file| file.is_file())
            // A game moved from one to the other leaves the old file behind.
            .max_by_key(|file| std::fs::metadata(file).and_then(|meta| meta.modified()).ok());
        // Taken before the reading: a file written meanwhile is read again the next time.
        let now = (stamp(&definitions), saved.as_deref().and_then(stamp));
        if let Some((first, second, own, list)) = LAST.lock().unwrap_or_else(|error| error.into_inner()).as_ref().and_then(|last| last.get(&self.settings)) {
            if (*first, *second) == now && own == language { return Ok(list.clone()); }
        }
        let mut rows = match json(&definitions)? { Some(Value::Array(rows)) => rows, _ => Vec::new() };
        rows.truncate(5000);
        for row in &mut rows { speak(row, language); }
        // The game may be writing it at this very moment: a file read by half is an error, never «nothing unlocked».
        let saved = match &saved { Some(file) => json(file)?.unwrap_or(Value::Null), None => Value::Null };
        let earned = saved.as_object().into_iter().flatten().filter(|(_, one)| yes(field(one, "earned")))
            .map(|(name, one)| (name.to_lowercase(), when(field(one, "earned_time")))).collect();
        let mut list = listed(&rows, &earned);
        let by_name: HashMap<&str, &Value> = rows.iter().rev().map(|row| (text(row, "name"), row)).collect();
        let kept = pictures.join(format!("local-{}", self.app));
        for one in &mut list {
            let name = one.provider_id.as_deref().unwrap_or_default();
            if !one.unlocked { one.progress = progress(field(&saved, name)); }
            let Some(row) = by_name.get(name).filter(|_| one.icon.is_none() && !one.secret) else { continue };
            let keys: &[&str] = if one.unlocked { &["icon"] } else { &["icon_gray", "icongray", "icon"] };
            one.icon = keys.iter().map(|key| text(row, key)).filter(|own| !own.is_empty()).find_map(|own| picture(&self.settings, own, &kept));
        }
        LAST.lock().unwrap_or_else(|error| error.into_inner()).get_or_insert_default()
            .insert(self.settings.clone(), (now.0, now.1, language.to_owned(), list.clone()));
        Ok(list)
    }
}

/// `steam_settings` is beside the library the game loads: with the program, or where the engines keep it. Only folders
/// with one of those names are looked into, so a program in a folder of games never takes another game's list.
fn settings_folder(program: &Path, programs: &[String]) -> Option<PathBuf> {
    let named = |folder: &Path, own: &str| folder.file_name().is_some_and(|name| name.eq_ignore_ascii_case(own));
    // Unreal: <game>\<project>\Binaries\Win64\<program>, with the library in <game>\Engine.
    let whole = program.parent().filter(|folder| named(folder, "Binaries")).and_then(|folder| folder.parent()?.parent())
        .filter(|root| root.join("Engine").is_dir());
    let unity: Vec<String> = programs.iter().map(|exe| {
        let exe = exe.to_lowercase();
        format!("{}_data", exe.strip_suffix(".exe").unwrap_or(&exe))
    }).collect();
    let mut todo: VecDeque<(PathBuf, usize)> = [Some(program), whole].into_iter().flatten().map(|folder| (folder.to_owned(), 0)).collect();
    let mut seen = 0;
    while let Some((folder, depth)) = todo.pop_front() {
        let settings = folder.join("steam_settings");
        if settings.join("achievements.json").is_file() { return Some(settings); }
        seen += 1;
        if depth >= MAX_DEPTH || seen >= MAX_FOLDERS { continue; }
        let unreal = depth == 0 && folder.join("Engine").is_dir();
        for entry in std::fs::read_dir(&folder).into_iter().flatten().flatten().take(4000) {
            if !entry.file_type().is_ok_and(|kind| kind.is_dir()) { continue; }
            let name = entry.file_name().to_string_lossy().to_lowercase();
            let known = matches!(name.as_str(), "engine" | "binaries" | "thirdparty" | "steamworks" | "win64" | "win32" | "x64" | "x86" | "x86_64"
                    | "bin" | "bin64" | "bin32" | "plugins" | "lib" | "libs" | "redist" | "redistributable_bin" | "steam" | "steam_api" | "steam_api64" | "game")
                || name.starts_with("steamv") || depth == 0 && unity.contains(&name)
                || unreal && entry.path().join("Binaries").is_dir();
            if known { todo.push_back((entry.path(), depth + 1)); }
        }
    }
    None
}

fn small(path: &Path) -> Option<String> {
    let mut bytes = Vec::new();
    std::fs::File::open(path).ok()?.take(64 * 1024).read_to_end(&mut bytes).ok()?;
    Some(String::from_utf8_lossy(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes)).into_owned())
}

/// One value of an .ini file, when it has any.
fn setting(ini: &str, section: &str, key: &str) -> Option<String> {
    let mut inside = false;
    ini.lines().map(str::trim).filter(|line| !line.starts_with(['#', ';'])).find_map(|line| {
        if let Some(name) = line.strip_prefix('[') { inside = name.trim_end_matches(']').trim().eq_ignore_ascii_case(section); return None; }
        let (name, value) = line.split_once('=').filter(|_| inside)?;
        name.trim().eq_ignore_ascii_case(key).then(|| value.trim().to_owned()).filter(|value| !value.is_empty())
    })
}

/// The same path without `.` and `..`.
fn plain(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for part in path.components() {
        match part { Component::CurDir => {} Component::ParentDir => { out.pop(); } part => out.push(part) }
    }
    out
}

/// The words of a row in the player's language, then in English, then in any other.
fn speak(row: &mut Value, language: &str) {
    for (name, value) in row.as_object_mut().into_iter().flatten() {
        if !["displayname", "display_name", "description"].contains(&name.to_lowercase().as_str()) { continue; }
        let Some(said) = value.as_object() else { continue };
        let own = |wanted: &str| said.iter().find(|(key, _)| key.eq_ignore_ascii_case(wanted)).and_then(|(_, words)| words.as_str()).filter(|words| !words.trim().is_empty());
        let words = own(language).or_else(|| own("english"))
            .or_else(|| said.iter().filter(|(key, _)| *key != "token").find_map(|(_, words)| words.as_str())).unwrap_or_default().to_owned();
        *value = Value::String(words);
    }
}

fn progress(saved: &Value) -> Option<AchievementProgress> {
    let number = |key: &str| {
        let value = field(saved, key);
        value.as_f64().or_else(|| value.as_str()?.trim().parse().ok()).filter(|number| (0.0..1e15).contains(number)).map(|number| number.round() as u64)
    };
    let (current, target) = (number("progress")?, number("max_progress")?);
    (target > 0).then_some(AchievementProgress { current: current.min(target), target })
}

/// Aster's own copy of a picture in the game's folder: the page shows files from there only.
fn picture(settings: &Path, own: &str, kept: &Path) -> Option<String> {
    let inside = Path::new(own);
    if !inside.components().all(|part| matches!(part, Component::Normal(_) | Component::CurDir)) { return None; }
    let kind = inside.extension()?.to_str()?.to_lowercase();
    if !["png", "jpg", "jpeg"].contains(&kind.as_str()) { return None; }
    let root = settings.canonicalize().ok()?;
    let file = [settings.join(inside), settings.join("achievement_images").join(inside)].iter()
        .find_map(|file| file.canonicalize().ok().filter(|file| file.starts_with(&root) && file.is_file()))?;
    let size = std::fs::metadata(&file).ok()?.len();
    let name = Sha256::digest(own.to_lowercase().as_bytes()).iter().take(8).fold(String::new(), |name, byte| format!("{name}{byte:02x}"));
    let target = kept.join(format!("{name}.{kind}"));
    // A new version of the game can change a picture: the copy follows its size.
    if !std::fs::metadata(&target).is_ok_and(|copy| copy.is_file() && copy.len() == size) {
        if size == 0 || size > MAX_ICON { return None; }
        let bytes = std::fs::read(&file).ok()?;
        if !(bytes.starts_with(b"\x89PNG\r\n\x1a\n") || bytes.starts_with(b"\xff\xd8\xff")) || !crate::rpcs3_trophies::keep_icon(&target, &bytes) { return None; }
    }
    Some(target.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    struct Temp(PathBuf);
    impl Drop for Temp { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); } }

    fn temp(name: &str) -> Temp {
        let folder = std::env::temp_dir().join(format!("aster-local-achievements-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        Temp(folder)
    }
    fn put(path: PathBuf, content: impl AsRef<[u8]>) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, content).unwrap();
    }

    #[test]
    fn a_local_game_shows_what_it_saved() {
        let root = temp("list");
        let (game, saves) = (root.0.join("Game"), root.0.join("GSE Saves"));
        let settings = game.join("Game_Data/Plugins/x86_64/steam_settings");
        put(settings.join("steam_appid.txt"), "1030300\r\n");
        put(settings.join("images/one.jpg"), b"\xff\xd8\xff picture");
        put(root.0.join("outside.png"), b"\x89PNG\r\n\x1a\n");
        put(settings.join("achievements.json"), json!([
            {"name": "ONE", "displayName": {"english": "One", "italian": "Uno", "token": "T"}, "description": "First.", "hidden": "0", "icon": "images/one.jpg", "icongray": "images/one.jpg"},
            {"name": "TWO", "displayName": {"english": "Two"}, "hidden": 0, "icon": "../../../../../outside.png"},
            {"name": "THREE", "displayName": "Three", "hidden": "1", "icon": "images/one.jpg"}]).to_string());
        assert!(settings_folder(&game, &["Other.exe".into()]).is_none());
        let found = settings_folder(&game, &["Game.exe".into()]).unwrap();
        assert_eq!(found, settings.components().collect::<PathBuf>());
        let place = Place::read(found, &game, vec![saves.clone()]).unwrap();
        let cache = root.0.join("cache");
        assert!(place.list("italian", &cache).unwrap().iter().all(|one| !one.unlocked));

        put(saves.join("1030300/achievements.json"), json!({"ONE": {"earned": true, "earned_time": 1_780_000_000}, "TWO": {"earned": false, "earned_time": 0, "progress": 3, "max_progress": "10"}}).to_string());
        let list = place.list("italian", &cache).unwrap();
        assert_eq!(list.iter().map(|one| (one.name.as_str(), one.unlocked, one.unlocked_at, one.secret)).collect::<Vec<_>>(),
            [("Uno", true, Some(1_780_000_000), false), ("Two", false, None, false), ("Three", false, None, true)]);
        assert_eq!(list[1].progress, Some(AchievementProgress { current: 3, target: 10 }));
        let kept = PathBuf::from(list[0].icon.as_deref().unwrap());
        assert!(kept.starts_with(&cache) && std::fs::read(kept).unwrap().starts_with(b"\xff\xd8\xff"));
        assert!(list[1].icon.is_none() && list[2].icon.is_none());

        // Half written: the list on screen stays, instead of losing everything for a moment.
        put(saves.join("1030300/achievements.json"), "{\"ONE\": {\"ear");
        assert!(place.list("italian", &cache).is_err());
    }

    #[test]
    fn the_saves_can_be_kept_with_the_game() {
        let root = temp("saves");
        let (usual, settings) = (root.0.join("AppData/GSE Saves"), root.0.join("Game/bin/steam_settings"));
        let place = || Place::read(settings.clone(), &root.0.join("Game"), vec![usual.clone()]).unwrap();
        put(root.0.join("Game/steam_appid.txt"), "20");
        put(settings.join("achievements.json"), "[]");
        assert_eq!((place().app, place().saves), (20, vec![usual.clone()]));
        put(settings.join("configs.user.ini"), "[user::general]\nlocal_save_path=no\n[user::saves]\n# local_save_path=no\nsaves_folder_name = Mine \n");
        assert_eq!(place().saves, [plain(&root.0.join("AppData/Mine"))]);
        put(root.0.join("Game/bin/local_save.txt"), "kept");
        assert_eq!(place().saves, [plain(&root.0.join("Game/bin/kept"))]);
        put(settings.join("configs.user.ini"), "[user::saves]\nlocal_save_path=../saves\n");
        assert_eq!(place().saves, [plain(&root.0.join("Game/saves"))]);
        put(root.0.join("Game/steam_appid.txt"), "480");
        assert!(Place::read(settings.clone(), &root.0.join("Game"), vec![usual.clone()]).is_none());
    }

    #[test]
    fn two_games_in_one_folder_keep_their_own() {
        let root = temp("two");
        put(root.0.join("One_Data/Plugins/steam_settings/achievements.json"), "[]");
        put(root.0.join("One_Data/Plugins/steam_settings/steam_appid.txt"), "20");
        let game = |exe: &str| {
            let mut game = Game::new("custom", exe, exe, crate::model::Launch::Uri { uri: String::new() });
            game.install_dir = Some(root.0.to_string_lossy().into_owned());
            game.exe_names = vec![exe.to_owned()];
            game
        };
        assert!(Place::of(&game("One.exe")).is_some() && Place::of(&game("Two.exe")).is_none());
        assert!(to_follow(&game("One.exe")));
        put(root.0.join("One_Data/Plugins/steam_settings/configs.overlay.ini"), "[overlay::general]\nenable_experimental_overlay=1\n");
        assert!(!to_follow(&game("One.exe")));
    }

    #[test]
    fn a_program_among_other_games_takes_none_of_theirs() {
        let root = temp("folders");
        put(root.0.join("Another game/steam_settings/achievements.json"), "[]");
        put(root.0.join("Unreal/Project/Binaries/Win64/Game.exe"), "");
        put(root.0.join("Unreal/Engine/Binaries/ThirdParty/Steamworks/Steamv153/Win64/steam_settings/achievements.json"), "[]");
        assert!(settings_folder(&root.0, &["Tool.exe".into()]).is_none());
        for program in ["Unreal", "Unreal/Project/Binaries/Win64"] {
            assert!(settings_folder(&root.0.join(program), &["Game.exe".into()]).is_some_and(|found| found.ends_with("Win64/steam_settings")));
        }
    }
}
