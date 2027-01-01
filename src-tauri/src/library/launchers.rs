//! The libraries of Hydra, Kryoto and Ascendara, read from the files they keep on this PC.
//!
//! Aster only reads them, and asks nothing online: games are installed, updated and removed in their own
//! launcher. Sign-ins kept in the same places are never looked at. After ykyritsis' aster-patched
//! (GPL-3.0-or-later).
use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::Value;

use super::Scan;
use crate::model::{Achievement, Achievements, Game, Launch};

pub(crate) const SOURCES: [&str; 3] = ["hydra", "kryoto", "ascendara"];

/// Each launcher's links, and the names its program has.
#[cfg_attr(not(windows), allow(dead_code))]
const CLIENTS: [(&str, &str, &[&str]); 3] = [
    ("hydra", "hydralauncher", &["hydra neo.exe", "hydra.exe"]),
    ("kryoto", "kryoto", &["kryoto-desktop.exe"]),
    ("ascendara", "ascendara", &["ascendara.exe"]),
];

#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn client_names(source: &str) -> &'static [&'static str] {
    CLIENTS.iter().find(|(own, ..)| *own == source).map_or(&[], |(.., names)| names)
}

/// Whether a program, by its name in small letters, is one of these launchers.
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn is_client(name: &str) -> bool { CLIENTS.iter().any(|(.., names)| names.contains(&name)) }

/// The launcher's program: the one Windows opens its links with.
#[cfg(windows)]
pub(crate) fn client(source: &str) -> Option<PathBuf> {
    if !crate::eternal::aster_guards::reads_launcher(source) { return None; } // Core 4.1.0
    let (_, scheme, names) = CLIENTS.iter().find(|(own, ..)| *own == source)?;
    let key = format!(r"Software\Classes\{scheme}\shell\open\command");
    let command = super::reg::hkcu_str(&key, "").or_else(|| super::reg::hklm_str(&key, ""))?;
    let program = PathBuf::from(command.trim().strip_prefix('"')?.split_once('"')?.0);
    let own = program.file_name().is_some_and(|name| names.iter().any(|own| name.eq_ignore_ascii_case(own)));
    (own && here(&program) && program.is_file()).then_some(program)
}

/// What the library already has. A launcher can list a game another store installed, or one of the player's own:
/// it would be there twice, and Aster could no longer tell which of the two is running.
pub(crate) struct Known { stores: HashSet<PathBuf>, steam: HashSet<u32>, roms: HashSet<PathBuf>, others: Vec<Other> }

/// A game of the player's own, or of a launcher and its place among them.
struct Other { folder: PathBuf, exes: Vec<String>, title: String, rank: Option<usize> }

impl Other {
    /// One gives the game's whole folder, another the one its program is in. Two games can also be side by side in
    /// one folder: then neither the program nor the title is the same.
    fn is(&self, folder: &Path, game: &Game) -> bool {
        (folder.starts_with(&self.folder) || self.folder.starts_with(folder))
            && (game.exe_names.iter().any(|exe| self.exes.contains(exe)) || title_of(game) == self.title)
    }
}

fn title_of(game: &Game) -> String { game.name.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect() }

impl Known {
    pub(crate) fn of<'a>(games: impl Iterator<Item = &'a Game>) -> Self {
        let mut known = Known { stores: HashSet::new(), steam: HashSet::new(), roms: HashSet::new(), others: Vec::new() };
        for game in games.filter(|game| !game.is_app()) {
            if game.source == "steam" { known.steam.extend(game.steam_app_id); }
            let rank = rank(game);
            if rank.is_none() { known.roms.extend(game.emulated_title_path.as_deref().map(plain)); }
            let Some(folder) = folder_of(game) else { continue };
            if rank.is_some() || game.source == "custom" {
                known.others.push(Other { folder, exes: game.exe_names.clone(), title: title_of(game), rank });
            } else { known.stores.insert(folder); }
        }
        known
    }

    pub(crate) fn has(&self, game: &Game) -> bool {
        let Some(rank) = rank(game) else { return false };
        // Of a PS3 game Aster keeps the program, and Hydra the folder it is in.
        if let Some(rom) = &game.emulated_title_path { let rom = plain(rom); return self.roms.iter().any(|own| own.starts_with(&rom)); }
        // While a game is being updated it can't be started, but it is still the one in that folder.
        match game.install_dir.as_deref().filter(|folder| !folder.is_empty()).map(plain) {
            Some(folder) => folder.ancestors().any(|folder| self.stores.contains(folder))
                || self.others.iter().any(|other| other.rank.is_none_or(|first| first < rank) && other.is(&folder, game)),
            None => !game.installed && game.steam_app_id.is_some_and(|app| self.steam.contains(&app)),
        }
    }
}

fn rank(game: &Game) -> Option<usize> { SOURCES.iter().position(|source| game.source == *source) }

fn folder_of(game: &Game) -> Option<PathBuf> {
    game.install_dir.as_deref().filter(|folder| game.installed && !folder.is_empty())
        .map(plain)
}

fn plain(path: &str) -> PathBuf { Path::new(&path.to_lowercase()).components().collect() }

pub(super) type Lists = HashMap<String, Vec<Achievement>>;
pub(crate) type Earned = HashMap<String, Option<i64>>;

/// The achievement lists of the last reading, by store and game. They stay here: a library of hundreds of
/// games would carry thousands of them to the screen for one page that shows one list.
static LISTS: Mutex<BTreeMap<&'static str, Lists>> = Mutex::new(BTreeMap::new());

pub(super) fn keep_lists(source: &'static str, lists: Lists) {
    LISTS.lock().unwrap_or_else(|error| error.into_inner()).insert(source, lists);
}

/// Whether a game's achievements come from its launcher's files.
pub(crate) fn has_lists(id: &str) -> bool {
    id.split_once(':').is_some_and(|(source, _)| source == "recomp" || SOURCES.contains(&source))
}

/// A game's achievements, for its page. The library shown at start is the last one kept: its launcher may not
/// have been read yet.
pub(crate) fn achievements(id: &str) -> Vec<Achievement> {
    let known = || LISTS.lock().unwrap_or_else(|error| error.into_inner())
        .iter().find(|(source, _)| id.split_once(':').is_some_and(|(own, _)| own == **source))
        .map(|(_, lists)| lists.get(id).cloned().unwrap_or_default());
    known().unwrap_or_else(|| {
        match id.split_once(':').map(|(source, _)| source) {
            #[cfg(windows)]
            Some("recomp") => { super::recomp::scan(); }
            Some(source) => if let Some(source) = SOURCES.into_iter().find(|own| *own == source) { scan(source); },
            None => {}
        }
        known().unwrap_or_default()
    })
}

/// Gives a game its count, and keeps its list for its page. `unlocked` and `total` are the launcher's own count.
pub(super) fn count(game: &mut Game, list: Vec<Achievement>, unlocked: Option<u32>, total: Option<u32>, lists: &mut Lists) {
    let earned = list.iter().filter(|achievement| achievement.unlocked).count() as u32;
    // A list with less in it than the launcher counted is an old one: the launcher's count is still right.
    let whole = !list.is_empty() && total.is_none_or(|total| total as usize <= list.len()) && unlocked.is_none_or(|unlocked| unlocked <= earned);
    let count = if whole { Some((earned, list.len() as u32)) } else { unlocked.map(|unlocked| (unlocked, total.unwrap_or(0))) };
    if let Some((unlocked, total)) = count.filter(|(unlocked, total)| if *total == 0 { *unlocked > 0 } else { unlocked <= total }) {
        let mut summary = Achievements::default();
        summary.count(unlocked, total);
        game.achievements = Some(summary);
    }
    if whole { lists.insert(game.id.clone(), list); }
}

/// The games, and why some could not be read, when some could not.
type Reading = Result<(Vec<Found>, Option<String>), String>;
struct Found { game: Game, list: Vec<Achievement>, unlocked: Option<u32>, total: Option<u32>, pictures: Option<PathBuf> }

pub(super) fn scan(source: &'static str) -> Scan {
    if !crate::eternal::aster_guards::reads_launcher(source) { return Scan::default(); } // Core 4.1.0
    let mut out = Scan::default();
    let found = match source {
        "hydra" => hydra(),
        "kryoto" => kryoto(),
        _ => ascendara(),
    };
    match found {
        Ok((found, skipped)) => {
            if let Some(why) = skipped { out.skip_record(source, &why); }
            let mut lists = Lists::new();
            for mut row in found {
                count(&mut row.game, row.list, row.unlocked, row.total, &mut lists);
                if let Some(folder) = row.pictures.filter(|folder| !out.asset_dirs.contains(folder)) { out.asset_dirs.push(folder); }
                out.games.push(row.game);
            }
            keep_lists(source, lists);
        }
        Err(error) => out.store_unreadable(source, &error),
    }
    out
}

/// The launcher's own folder, for one that is installed later.
#[cfg_attr(not(windows), allow(dead_code))]
pub(super) fn home(source: &str) -> Option<PathBuf> {
    if !crate::eternal::aster_guards::reads_launcher(source) { return None; } // Core 4.1.0
    roaming(match source { "hydra" => "hydralauncher-native", "kryoto" => "to.kryo.desktop", _ => "ascendara" })
}

/// The folders whose changes mean a launcher's library has to be read again, and whether to look inside them too.
/// Never the folders the games are in: a download or a game being played writes there all the time.
#[cfg_attr(not(windows), allow(dead_code))]
pub(super) fn watched_folders(source: &str) -> Vec<(PathBuf, bool)> {
    if !crate::eternal::aster_guards::reads_launcher(source) { return Vec::new(); } // Core 4.1.0
    let mut out = Vec::new();
    match source {
        "hydra" => if let Some(data) = hydra_data().filter(|data| data.join("hydra-db").is_dir()) {
            out.push((data.join("hydra-db"), false));
            out.extend(hydra_hook().map(|folder| (folder, true)));
            out.extend(emulator_saves().into_iter().map(|folder| (folder, true)));
        },
        "kryoto" => if let Some(data) = roaming("to.kryo.desktop").filter(|data| data.is_dir()) {
            out.push((data.join("achievements"), false));
            out.extend(kryoto_store(&data).map(|folder| (folder, false)));
            out.push((data, false));
            out.extend(emulator_saves().into_iter().map(|folder| (folder, true)));
        },
        _ => if let Some(data) = roaming("ascendara").filter(|data| data.is_dir()) {
            out.extend(ascendara_folders(&data).into_iter().flatten().map(|folder| (folder, false)));
            out.push((data, false));
        },
    }
    out.retain(|(folder, _)| folder.is_dir());
    out
}

// ---- What they share ------------------------------------------------------------------------------

fn roaming(folder: &str) -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(PathBuf::from).filter(|path| path.is_absolute()).map(|path| path.join(folder))
}

/// A file as JSON; None when it isn't there.
pub(crate) fn json(path: &Path) -> Result<Option<Value>, String> {
    let told = |error: &dyn std::fmt::Display| format!("{}: {error}", path.file_name().unwrap_or_default().to_string_lossy());
    let file = match std::fs::File::open(path) {
        Ok(file) => file,
        Err(error) if super::read_failed(&error) => return Err(told(&error)),
        Err(_) => return Ok(None),
    };
    let mut bytes = Vec::new();
    file.take(64 << 20).read_to_end(&mut bytes).map_err(|error| told(&error))?;
    serde_json::from_slice(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes)).map(Some).map_err(|error| told(&error))
}

/// The same for what a game can do without.
fn extra(path: &Path) -> Value { json(path).ok().flatten().unwrap_or(Value::Null) }

/// A field whatever its capitals: the launchers and the emulators don't agree on them.
pub(crate) fn field<'a>(value: &'a Value, key: &str) -> &'a Value {
    static NONE: Value = Value::Null;
    value.as_object().and_then(|fields| fields.get(key)
        .or_else(|| fields.iter().find(|(name, _)| name.eq_ignore_ascii_case(key)).map(|(_, value)| value))).unwrap_or(&NONE)
}

pub(crate) fn text<'a>(value: &'a Value, key: &str) -> &'a str { field(value, key).as_str().map_or("", str::trim) }

/// Words, or the same words in several languages.
fn words<'a>(value: &'a Value, key: &str) -> &'a str {
    let own = field(value, key);
    own.as_str().or_else(|| own.get("english")?.as_str()).map_or("", str::trim)
}

fn first<'a>(values: &[&'a str]) -> &'a str { values.iter().copied().find(|value| !value.is_empty()).unwrap_or("") }

pub(crate) fn yes(value: &Value) -> bool { value.as_bool().unwrap_or(false) || value.as_f64() == Some(1.0) || value.as_str() == Some("1") }

/// A date, or seconds or milliseconds since 1970.
pub(crate) fn when(value: &Value) -> Option<i64> {
    let number = value.as_f64().or_else(|| value.as_str()?.trim().parse().ok());
    let at = match number {
        Some(number) if number > 1e11 => (number / 1000.0) as i64,
        Some(number) => number as i64,
        None => crate::accounts::parse_iso(value.as_str()?.trim())?,
    };
    (at > 0).then_some(at)
}

fn minutes(seconds: f64) -> u64 { if seconds.is_finite() && seconds > 0.0 { (seconds / 60.0) as u64 } else { 0 } }

/// On a drive of this PC. A share that is gone takes long to say so.
pub(crate) fn here(path: &Path) -> bool {
    let text = path.to_string_lossy();
    path.is_absolute() && !text.starts_with(r"\\") && !text.starts_with("//")
        && !path.components().any(|part| part == std::path::Component::ParentDir)
}

/// The game's program, when it is there.
fn program(path: &Path) -> Option<&Path> {
    let runs = path.extension().is_some_and(|kind| ["exe", "bat", "cmd"].iter().any(|own| kind.eq_ignore_ascii_case(own)));
    (runs && here(path) && path.is_file()).then_some(path)
}

fn steam_app(value: &Value) -> Option<u32> {
    // 480 is Steam's own test game: many games say they are it.
    value.as_u64().and_then(|id| u32::try_from(id).ok()).or_else(|| value.as_str()?.trim().parse().ok()).filter(|id| *id != 0 && *id != 480)
}

fn installed_at(game: &mut Game, program: &Path) {
    game.installed = true;
    game.install_dir = program.parent().map(|folder| folder.to_string_lossy().into_owned());
    game.exe_names.extend(crate::model::exe_name(&program.to_string_lossy()));
}

fn about_steam(game: &mut Game, app: Option<u32>) {
    let Some(app) = app else { return };
    game.steam_app_id = Some(app);
    game.art.extend(&super::steam_cdn_art(app));
}

/// The pictures of one kind: from the web, or files inside `folder`.
fn pictures(own: &[&str], folder: &Path, used: &mut bool) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for picture in own {
        let found = if picture.starts_with("https://") { (*picture).to_owned() } else {
            // Hydra writes `local:` before a file's path.
            let path: PathBuf = Path::new(picture.strip_prefix("local:").unwrap_or(picture)).components().collect();
            if !here(&path) || !path.starts_with(folder) || !path.is_file() { continue; }
            *used = true;
            path.to_string_lossy().into_owned()
        };
        if !out.contains(&found) { out.push(found); }
    }
    out
}

// ---- Achievements of games played outside Steam ---------------------------------------------------

/// Where Goldberg and its successor gbe_fork, used by all three launchers' games, save what was unlocked.
pub(crate) fn emulator_saves() -> Vec<PathBuf> { ["GSE Saves", "Goldberg SteamEmu Saves"].into_iter().filter_map(roaming).collect() }

/// What was unlocked, from the first of `folders` that has it.
fn earned(app: u32, folders: &[PathBuf]) -> Option<Earned> {
    folders.iter().find_map(|folder| {
        let saved = extra(&folder.join(app.to_string()).join("achievements.json"));
        Some(saved.as_object()?.iter().filter(|(_, one)| yes(field(one, "earned")))
            .map(|(name, one)| (name.to_lowercase(), when(field(one, "earned_time")))).collect())
    })
}

/// The list the game itself carries for the emulator.
fn definitions(program: Option<&Path>) -> Vec<Value> {
    let Some(folder) = program.and_then(Path::parent) else { return Vec::new() };
    ["", "steam_api64", "steam_api"].iter()
        .find_map(|inner| extra(&folder.join(inner).join("steam_settings").join("achievements.json")).as_array().filter(|list| !list.is_empty()).cloned())
        .unwrap_or_default()
}

pub(crate) fn listed(definitions: &[Value], earned: &Earned) -> Vec<Achievement> {
    let mut seen = HashSet::new();
    definitions.iter().filter_map(|one| {
        let own = text(one, "name");
        let key = own.to_lowercase();
        if key.is_empty() || !seen.insert(key.clone()) { return None; }
        let got = earned.get(&key);
        let icon = if got.is_some() { text(one, "icon") } else { first(&[text(one, "icongray"), text(one, "icon_gray")]) };
        Some(Achievement {
            provider_id: Some(own.to_owned()),
            name: first(&[words(one, "displayName"), words(one, "display_name"), own]).to_owned(),
            description: words(one, "description").to_owned(),
            icon: Some(icon.to_owned()).filter(|icon| icon.starts_with("https://")),
            unlocked: got.is_some(), unlocked_at: got.copied().flatten(),
            rarity: field(one, "percent").as_f64().filter(|share| (0.0..=100.0).contains(share)).map(|share| share as f32),
            gamerscore: None, progress: None,
            secret: got.is_none() && yes(field(one, "hidden")),
        })
    }).collect()
}

// ---- Hydra ----------------------------------------------------------------------------------------

fn hydra_data() -> Option<PathBuf> {
    match std::env::var_os("HYDRA_USER_DATA").filter(|folder| !folder.is_empty()) {
        Some(folder) => Some(PathBuf::from(folder)).filter(|folder| here(folder)),
        // Hydra Neo first; the Hydra before it keeps the same records in its own folder.
        None => ["hydralauncher-native", "hydralauncher"].into_iter().filter_map(roaming).find(|data| data.join("hydra-db").join("CURRENT").is_file()),
    }
}

/// Where Hydra notes the achievements it sees unlocked in a game.
fn hydra_hook() -> Option<PathBuf> {
    Some(PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("hydra-neo").join("achievement-hook")).filter(|folder| here(folder))
}

fn hydra() -> Reading {
    let Some(data) = hydra_data().filter(|data| data.join("hydra-db").join("CURRENT").is_file()) else { return Ok((Vec::new(), None)) };
    let entries = super::level_db::read(&data.join("hydra-db"), &[b"!games!", b"!gameShopAssets!", b"!emulators!", b"!retroarch!config"])?;
    let saves: Vec<PathBuf> = hydra_hook().into_iter().chain(emulator_saves()).collect();
    Ok((hydra_games(&entries, &data.join("Assets"), &saves), None))
}

/// Hydra's name for the emulator of a console, and the consoles that share it.
fn hydra_emulator(platform: &str) -> Option<&'static [&'static str]> {
    let name: String = platform.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect();
    let is = |parts: &[&str]| parts.iter().any(|part| name.contains(part));
    Some(if is(&["playstationportable", "psp"]) { &["psp"] }
        else if is(&["playstationvita", "psvita", "playstation5", "ps5"]) { return None }
        else if is(&["playstation4", "ps4"]) { &["ps4"] } else if is(&["playstation3", "ps3"]) { &["ps3"] }
        else if is(&["playstation2", "ps2"]) { &["ps2"] } else if is(&["playstation", "ps1", "psx"]) { &["ps1"] }
        else if is(&["gamecube"]) || matches!(name.as_str(), "wii" | "nintendowii") { &["dolphin"] }
        else if is(&["gameboy", "nintendo64", "supernintendo", "nintendoentertainmentsystem", "famicom"])
            || matches!(name.as_str(), "gb" | "gbc" | "gba" | "n64" | "snes" | "nes") { &["retroarch"] } else { return None })
}

/// What Hydra starts for one of its console games: the emulator and the file, or a program of its own.
fn hydra_console(entries: &super::level_db::Entries, game: &Value) -> Option<(PathBuf, Option<PathBuf>)> {
    let discs = field(game, "discs").as_array().filter(|discs| !discs.is_empty())?;
    let chosen = first(&[text(game, "selectedDiscPath"), text(&discs[0], "path")]);
    let disc = discs.iter().find(|disc| text(disc, "path") == chosen).unwrap_or(&discs[0]);
    let path = PathBuf::from(chosen);
    if yes(field(disc, "isExecutable")) { return Some((program(&path)?.to_owned(), None)); }
    // One made into a program for this PC is started by Hydra in a way of its own: nothing says which program it is.
    if !text(disc, "recompilationSlug").is_empty() || !here(&path) || !path.exists() { return None; }
    let systems = hydra_emulator(text(game, "platform"))?;
    // Hydra starts a PS4 game only from its unpacked folder.
    if systems[0] == "ps4" && !path.join("eboot.bin").is_file() { return None; }
    let emulator = systems.iter().find_map(|system| {
        let key = if *system == "retroarch" { "!retroarch!config".to_owned() } else { format!("!emulators!{system}") };
        let config: Value = serde_json::from_slice(entries.get(key.as_bytes())?).ok()?;
        program(Path::new(text(&config, "executablePath"))).map(Path::to_owned)
    })?;
    Some((emulator, Some(path)))
}

fn hydra_games(entries: &super::level_db::Entries, own_pictures: &Path, saves: &[PathBuf]) -> Vec<Found> {
    entries.iter().filter(|(key, _)| key.starts_with(b"!games!")).filter_map(|(key, value)| {
        let game: Value = serde_json::from_slice(value).ok()?;
        let (shop, object) = (text(&game, "shop"), text(&game, "objectId"));
        if shop.is_empty() || object.is_empty() || key.as_slice() != format!("!games!{shop}:{object}").as_bytes()
            || yes(field(&game, "isDeleted")) || yes(field(&game, "isConcealed")) { return None; }
        let assets: Value = entries.get(format!("!gameShopAssets!{shop}:{object}").as_bytes())
            .and_then(|value| serde_json::from_slice(value).ok()).unwrap_or(Value::Null);
        let title = first(&[text(&game, "title"), text(&assets, "title")]);
        if title.is_empty() { return None; }
        let coded = |text: &str| percent_encoding::utf8_percent_encode(text, percent_encoding::NON_ALPHANUMERIC).to_string();
        let id: String = format!("{shop}-{object}").chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '-' }).collect();
        let mut row = Game::new("hydra", id, title, Launch::Uri { uri: format!("hydralauncher://run?shop={}&objectId={}", coded(shop), coded(object)) });
        row.installed = false;
        let path = PathBuf::from(text(&game, "executablePath"));
        let program = program(&path);
        if let Some(program) = program { installed_at(&mut row, program); }
        if shop == "launchbox" && program.is_none() {
            // A game that is emulated is never one to download: without its file or its emulator it isn't there.
            let (starts, rom) = hydra_console(entries, &game)?;
            installed_at(&mut row, &starts);
            if let Some(rom) = rom {
                // shadPS4's own launcher starts another program, and the game's window is that one's.
                if row.exe_names.iter().any(|exe| exe.eq_ignore_ascii_case("shadps4qtlauncher.exe")) { row.exe_names = vec!["shadps4.exe".into()]; }
                // The folder is the emulator's, and other games start from it.
                row.install_dir = None;
                row.emulated_title_path = Some(rom.to_string_lossy().into_owned());
            }
        }
        let played: f64 = ["playTimeInMilliseconds", "steamPlayTimeInMilliseconds", "epicPlayTimeInMilliseconds"].iter()
            .filter_map(|key| field(&game, key).as_f64()).filter(|time| *time > 0.0).sum();
        row.playtime_minutes = minutes(played / 1000.0);
        row.last_played = when(field(&game, "lastTimePlayed"));
        // Pictures the player chose in Hydra come first, as they do there.
        let mut used = false;
        let mut chosen = |own: &str, key: &str| pictures(&[text(&game, own), text(&assets, key), text(&game, key)], own_pictures, &mut used);
        row.art.cover = chosen("customCoverImageUrl", "coverImageUrl");
        row.art.hero = chosen("customHeroImageUrl", "libraryHeroImageUrl");
        row.art.logo = chosen("customLogoImageUrl", "logoImageUrl");
        row.art.icon = chosen("customIconUrl", "iconUrl");
        // A wide picture: only for a game with no real cover anywhere.
        let wide = chosen("", "libraryImageUrl");
        let app = Some(field(&game, "objectId")).filter(|_| shop == "steam").and_then(steam_app);
        about_steam(&mut row, app);
        if row.art.cover.is_empty() { row.art.cover = wide; }
        let list = app.and_then(|app| Some(listed(&definitions(program), &earned(app, saves)?))).unwrap_or_default();
        let count = |key: &str| field(&game, key).as_f64().filter(|count| *count >= 0.0 && *count < 1e6).map(|count| count as u32);
        Some(Found { game: row, list, unlocked: count("unlockedAchievementCount"), total: count("achievementCount"), pictures: used.then(|| own_pictures.to_owned()) })
    }).collect()
}

// ---- Kryoto ---------------------------------------------------------------------------------------

fn kryoto() -> Reading {
    let Some(data) = roaming("to.kryo.desktop") else { return Ok((Vec::new(), None)) };
    Ok((kryoto_games(&data, &emulator_saves())?, None))
}

/// The folder the player keeps their unlocks in, instead of their account.
fn kryoto_store(data: &Path) -> Option<PathBuf> {
    let settings = extra(&data.join("settings.json"));
    Some(PathBuf::from(text(&settings, "savesLocalDir"))).filter(|folder| text(&settings, "achievementsMode") == "local" && here(folder))
}

/// What Kryoto last noted as saved: one file for its account, one more for each server or folder of the player's own,
/// named after a key of Kryoto's. Without a choice in its settings, the one written last.
fn kryoto_ledger(data: &Path) -> Value {
    let account = data.join("achievements-cloud.json");
    if text(&extra(&data.join("settings.json")), "achievementsMode") == "account" { return extra(&account); }
    let written = |path: &Path| std::fs::metadata(path).and_then(|meta| meta.modified()).ok();
    std::fs::read_dir(data).into_iter().flatten().flatten().filter(|entry| {
        let name = entry.file_name().to_string_lossy().to_lowercase();
        name.starts_with("achievements-cloud") && name.ends_with(".json")
    }).map(|entry| entry.path()).max_by_key(|path| written(path)).map_or(Value::Null, |path| extra(&path))
}

fn kryoto_games(data: &Path, saves: &[PathBuf]) -> Result<Vec<Found>, String> {
    let Some(library) = json(&data.join("library.json"))? else { return Ok(Vec::new()) };
    let games = library.as_array().ok_or("library.json: not a list")?;
    let kept = kryoto_store(data).map(|folder| extra(&folder.join("achievements.json"))).unwrap_or(Value::Null);
    let account = kryoto_ledger(data);
    Ok(games.iter().filter_map(|game| {
        let (id, title) = (text(game, "id"), text(game, "title"));
        let plain = !id.is_empty() && id.len() <= 160 && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
        // A game it lists for another launcher is that launcher's: Aster has it from there.
        if !plain || title.is_empty() || yes(field(game, "hidden")) || !text(game, "launcher").is_empty() { return None; }
        let mut row = Game::new("kryoto", id, title, Launch::Uri { uri: format!("kryoto://library/{id}") });
        row.installed = false;
        let folder = PathBuf::from(text(game, "installDir"));
        let entries = field(game, "entries").as_array().map_or(&[][..], Vec::as_slice);
        let picked = field(game, "preferredEntry").as_u64().and_then(|at| entries.get(at as usize));
        let own = first(&[text(game, "executable"), picked.or(entries.first()).map_or("", |entry| text(entry, "executable"))]);
        let path = folder.join(own);
        let program = program(&path).filter(|_| !own.is_empty());
        if let Some(program) = program {
            installed_at(&mut row, program);
            // The program may be further inside; the whole folder is the game's.
            if here(&folder) && folder.parent().is_some() { row.install_dir = Some(folder.to_string_lossy().into_owned()); }
        }
        row.playtime_minutes = minutes(field(game, "playtimeSeconds").as_f64().unwrap_or(0.0));
        row.last_played = when(field(game, "lastPlayed"));
        let mut used = false;
        row.art.cover = pictures(&[text(game, "customCover"), text(game, "cover")], data, &mut used);
        row.art.hero = pictures(&[text(game, "customHero"), text(game, "hero")], data, &mut used);
        row.art.logo = pictures(&[text(game, "logo")], data, &mut used);
        row.art.icon = pictures(&[text(game, "customIcon"), text(game, "icon")], data, &mut used);
        let app = steam_app(field(game, "steamAppid")).or_else(|| ["cover", "hero", "header", "logo"].iter().find_map(|key| {
            let (_, rest) = text(game, key).split_once("/apps/")?;
            steam_app(&rest.split('/').next()?.into())
        }));
        about_steam(&mut row, app);
        let (mut list, mut unlocked) = (Vec::new(), None);
        if let Some(app) = app {
            let key = app.to_string();
            let mut got = earned(app, saves);
            let names = field(field(&account, "saved"), &key).as_array().into_iter().flatten().filter_map(|name| Some((name.as_str()?, None)));
            let own = field(field(&kept, &key), "unlocks").as_array().into_iter().flatten().map(|one| (text(one, "name"), when(field(one, "unlockedAt"))));
            for (name, at) in own.chain(names).filter(|(name, _)| !name.is_empty()) {
                let known = got.get_or_insert_with(Earned::new).entry(name.to_lowercase()).or_insert(at);
                if known.is_none() { *known = at; }
            }
            let cached = extra(&data.join("achievements").join(format!("{key}.json"))).as_array().cloned().unwrap_or_default();
            // Nothing unlocked, and nothing that says otherwise: a game played with an emulator Aster can't read
            // would show a list stuck at zero.
            if got.is_none() && !cached.is_empty() && (row.playtime_minutes == 0 || saves.iter().any(|folder| folder.join(&key).is_dir())) {
                got = Some(Earned::new());
            }
            if let Some(got) = got {
                list = listed(&if cached.is_empty() { definitions(program) } else { cached }, &got);
                unlocked = Some(got.len() as u32).filter(|_| list.is_empty());
            }
        }
        Some(Found { game: row, list, unlocked, total: None, pictures: used.then(|| data.to_owned()) })
    }).collect())
}

// ---- Ascendara ------------------------------------------------------------------------------------

/// The folders the player lets Ascendara keep games in. None when it was never set up.
fn ascendara_folders(data: &Path) -> Option<Vec<PathBuf>> {
    let settings = extra(&data.join("ascendarasettings.json"));
    let more = field(&settings, "additionalDirectories").as_array().into_iter().flatten().filter_map(Value::as_str);
    let mut out: Vec<PathBuf> = Vec::new();
    for folder in std::iter::once(text(&settings, "downloadDirectory")).chain(more).map(PathBuf::from) {
        if here(&folder) && folder.parent().is_some() && !out.contains(&folder) { out.push(folder); }
    }
    (!out.is_empty()).then_some(out)
}

/// The program that starts Ascendara's games: it counts the time, looks after the saves and the achievements.
#[cfg(windows)]
fn ascendara_handler() -> Option<PathBuf> {
    let registered = client("ascendara").and_then(|program| Some(program.parent()?.to_owned()));
    let usual = [("LOCALAPPDATA", r"Programs\Ascendara"), ("ProgramFiles", "Ascendara")].into_iter()
        .filter_map(|(root, folder)| Some(PathBuf::from(std::env::var_os(root)?).join(folder)));
    registered.into_iter().chain(usual).filter(|folder| here(folder))
        .map(|folder| folder.join("resources").join(HANDLER)).find(|program| program.is_file())
}
#[cfg(not(windows))]
fn ascendara_handler() -> Option<PathBuf> { None }

const HANDLER: &str = "AscendaraGameHandler.exe";

/// The handler is not the game: the game's own program and folder tell when it runs.
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn starts_for_the_game(game: &Game) -> bool {
    game.source == "ascendara" && matches!(&game.launch, Launch::Exe { path, .. }
        if Path::new(path).file_name().is_some_and(|name| name.eq_ignore_ascii_case(HANDLER)))
}

fn ascendara() -> Reading {
    let Some(folders) = roaming("ascendara").and_then(|data| ascendara_folders(&data)) else { return Ok((Vec::new(), None)) };
    ascendara_games(&folders, ascendara_handler().as_deref())
}

fn ascendara_games(folders: &[PathBuf], handler: Option<&Path>) -> Reading {
    // With the games folder that lists it, for one the player added.
    let mut rows: Vec<(Value, PathBuf, Option<&PathBuf>)> = Vec::new();
    let mut skipped = None;
    let mut added = Vec::new();
    for (at, root) in folders.iter().enumerate() {
        let entries = match std::fs::read_dir(root) {
            Ok(entries) => entries,
            // The main folder's drive isn't there now: the games keep the entry they had.
            Err(error) if at == 0 => return Err(format!("the games folder: {error}")),
            // Another folder may be gone for good: its games come back with it.
            Err(error) => { if super::read_failed(&error) { skipped = Some(format!("another games folder: {error}")); } continue; }
        };
        // The games the player added themselves.
        match json(&root.join("games.json")) {
            Ok(own) => for game in field(&own.unwrap_or(Value::Null), "games").as_array().into_iter().flatten() {
                let Some(folder) = Path::new(text(game, "executable")).parent().map(Path::to_owned) else { continue };
                added.push((game.clone(), folder, Some(root)));
            },
            Err(error) => skipped = Some(error),
        }
        for folder in entries.flatten().map(|entry| entry.path()).filter(|path| path.is_dir()) {
            let Some(name) = folder.file_name().map(|name| name.to_string_lossy().into_owned()) else { continue };
            match json(&folder.join(format!("{name}.ascendara.json"))) {
                Ok(Some(game)) => rows.push((game, folder, None)),
                Ok(None) => {}
                Err(_) => skipped = Some("a game's file".to_owned()),
            }
        }
    }
    rows.append(&mut added);
    let (mut seen, mut ids) = (HashSet::new(), HashSet::new());
    let found = rows.into_iter().filter_map(|(game, folder, added)| {
        let custom = added.is_some();
        if yes(field(&game, "_isDeleted")) { return None; }
        // One still downloading, or whose files are gone, has nothing to start.
        let path = folder.join(text(&game, "executable"));
        let program = program(&path)?;
        if !seen.insert(program.to_string_lossy().to_lowercase()) { return None; }
        let folder_name = folder.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
        let title = first(&[text(&game, "game"), text(&game, "name"), &folder_name]).to_owned();
        if title.is_empty() { return None; }
        let own = program.to_string_lossy().into_owned();
        let (starts, args) = match handler {
            // As Ascendara's own shortcuts call it.
            Some(handler) => (handler, vec![own.clone(), if custom { "1" } else { "0" }.to_owned(), "--shortcut".to_owned()]),
            None => (program, Vec::new()),
        };
        // Known as Ascendara knows it, by its folder or by the name the player gave it: its program can change with an update.
        let mut key = if custom { format!("added:{title}") } else { folder_name }.to_lowercase();
        if !ids.insert(key.clone()) { key = own.to_lowercase(); }
        let mut row = Game::new("ascendara", format!("{:016x}", stable(&key)), title.as_str(), Launch::Exe {
            path: starts.to_string_lossy().into_owned(), args, cwd: starts.parent().map(|folder| folder.to_string_lossy().into_owned()) });
        installed_at(&mut row, program);
        if !custom { row.install_dir = Some(folder.to_string_lossy().into_owned()); }
        // Its files are being changed: it waits, and Ascendara shows how far it is.
        let work = field(&game, "downloadingData");
        row.installed = !["downloading", "extracting", "updating", "verifying"].iter().any(|step| yes(field(work, step)));
        let seconds = |key: &str| field(&game, key).as_f64().unwrap_or(0.0);
        row.playtime_minutes = minutes(seconds("playTime") + seconds("playTimeAdjustment"));
        row.last_played = when(field(&game, "lastPlayed"));
        let (mut used, mut pictured) = (false, folder.clone());
        if let Some(root) = added {
            let shelf = root.join("games");
            let files = ["jpg", "jpeg", "png"].map(|end| shelf.join(format!("{title}.ascendara.{end}")).to_string_lossy().into_owned());
            row.art.cover = pictures(&files.each_ref().map(String::as_str), &shelf, &mut used);
            pictured = shelf;
        } else { for (kind, names) in [(&mut row.art.cover, &["grid", "header"][..]), (&mut row.art.hero, &["hero"]), (&mut row.art.logo, &["logo"])] {
            let files: Vec<String> = names.iter().flat_map(|name| ["jpg", "png"].map(|end| folder.join(format!("{name}.ascendara.{end}")).to_string_lossy().into_owned())).collect();
            *kind = pictures(&files.iter().map(String::as_str).collect::<Vec<_>>(), &folder, &mut used);
        } }
        let mut watcher = field(&game, "achievementWatcher").clone();
        if watcher.is_null() { watcher = extra(&folder.join("achievements.ascendara.json")); }
        about_steam(&mut row, steam_app(field(&watcher, "appid")));
        let mut known = HashSet::new();
        let list = field(&watcher, "achievements").as_array().into_iter().flatten().filter_map(|one| {
            let (id, unlocked) = (text(one, "achID"), yes(field(one, "achieved")));
            let name = first(&[words(one, "message"), id]);
            if name.is_empty() || (!id.is_empty() && !known.insert(id.to_owned())) { return None; }
            Some(Achievement {
                provider_id: Some(id.to_owned()).filter(|id| !id.is_empty()),
                name: name.to_owned(), description: words(one, "description").to_owned(),
                icon: Some(text(one, "icon").to_owned()).filter(|icon| icon.starts_with("https://")),
                unlocked, unlocked_at: when(field(one, "unlockTime")).filter(|_| unlocked),
                rarity: None, gamerscore: None, progress: None, secret: !unlocked && yes(field(one, "hidden")),
            })
        }).collect();
        Some(Found { game: row, list, unlocked: None, total: None, pictures: used.then_some(pictured) })
    }).collect();
    Ok((found, skipped))
}

/// The same number for the same name in every version of Aster: the game keeps its favourites and its artwork (FNV-1a).
fn stable(text: &str) -> u64 {
    text.bytes().fold(0xcbf2_9ce4_8422_2325, |hash, byte| (hash ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01b3))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    struct Temp(PathBuf);
    impl Drop for Temp { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); } }

    fn temp(name: &str) -> Temp {
        let folder = std::env::temp_dir().join(format!("aster-launchers-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        Temp(folder)
    }
    fn put(path: PathBuf, content: impl ToString) -> String {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, content.to_string()).unwrap();
        path.components().collect::<PathBuf>().to_string_lossy().into_owned()
    }

    #[test]
    fn hydra_lists_its_games_with_what_was_unlocked() {
        let root = temp("hydra");
        let exe = put(root.0.join("game").join("Game.exe"), "");
        put(root.0.join("game/steam_settings/achievements.json"), json!([
            {"name": "ACH_ONE", "displayName": {"english": "One"}, "description": "First.", "hidden": "0"},
            {"name": "ACH_TWO", "displayName": "Two", "hidden": 1}, {"name": "ach_one"}]));
        put(root.0.join("saves/1030300/achievements.json"), json!({"ach_one": {"earned": true, "earned_time": 1_780_000_000}, "ACH_TWO": {"earned": false}}));
        let hero = put(root.0.join("Assets/custom-games/hero-1.png"), "");
        let (rom, emulator) = (put(root.0.join("roms/Ico.iso"), ""), put(root.0.join("pcsx2/pcsx2-qt.exe"), ""));
        let (package, orbis) = (put(root.0.join("roms/Packed.pkg"), ""), put(root.0.join("ps4/shadPS4QtLauncher.exe"), ""));
        put(root.0.join("roms/CUSA1/eboot.bin"), "");
        let entries: super::super::level_db::Entries = [
            ("!games!steam:1030300", json!({"shop": "steam", "objectId": "1030300", "title": "Silksong", "executablePath": exe, "customHeroImageUrl": format!("local:{}", hero.replace('\\', "/")),
                "playTimeInMilliseconds": 3_600_000, "steamPlayTimeInMilliseconds": 120_000, "lastTimePlayed": "2026-05-28T20:26:40.000Z",
                "achievementCount": 2, "unlockedAchievementCount": 1})),
            ("!gameShopAssets!steam:1030300", json!({"coverImageUrl": "https://example.com/cover.jpg", "libraryImageUrl": "https://example.com/wide.jpg", "logoImageUrl": "javascript:no"})),
            ("!games!epic:a b", json!({"shop": "epic", "objectId": "a b", "title": "Elsewhere", "executablePath": null, "libraryImageUrl": "https://example.com/wide.jpg", "customIconUrl": "local:C:/Windows/win.ini", "unlockedAchievementCount": 3, "achievementCount": 9})),
            ("!games!launchbox:7", json!({"shop": "launchbox", "objectId": "7", "title": "Ico", "platform": "Sony Playstation 2", "selectedDiscPath": rom, "discs": [{"path": "C:/else.iso"}, {"path": rom}]})),
            ("!games!launchbox:8", json!({"shop": "launchbox", "objectId": "8", "title": "No emulator", "platform": "Nintendo 64", "discs": [{"path": rom}]})),
            ("!games!launchbox:9", json!({"shop": "launchbox", "objectId": "9", "title": "No file", "platform": "Sony Playstation 2", "discs": [{"path": "C:/gone.iso"}]})),
            ("!games!launchbox:5", json!({"shop": "launchbox", "objectId": "5", "title": "Packed", "platform": "Sony Playstation 4", "discs": [{"path": package}]})),
            ("!games!launchbox:6", json!({"shop": "launchbox", "objectId": "6", "title": "Unpacked", "platform": "Sony Playstation 4", "discs": [{"path": root.0.join("roms/CUSA1")}]})),
            ("!emulators!ps4", json!({"system": "ps4", "binary": "shadps4", "executablePath": orbis})),
            ("!emulators!ps2", json!({"system": "ps2", "binary": "pcsx2", "executablePath": emulator})),
            ("!games!steam:1", json!({"shop": "steam", "objectId": "1", "title": "Gone", "isDeleted": true})),
            ("!games!steam:2", json!({"shop": "steam", "objectId": "3", "title": "Another's"})),
        ].into_iter().map(|(key, value)| (key.as_bytes().to_vec(), value.to_string().into_bytes())).collect();
        let mut found = hydra_games(&entries, &root.0.join("Assets"), &[root.0.join("nowhere"), root.0.join("saves")]);
        found.sort_by(|a, b| b.game.name.cmp(&a.game.name));
        assert_eq!(found.iter().map(|row| row.game.id.as_str()).collect::<Vec<_>>(), ["hydra:launchbox-6", "hydra:steam-1030300", "hydra:launchbox-7", "hydra:epic-a-b"]);
        assert_eq!(found.remove(0).game.exe_names, ["shadps4.exe"]);
        let ico = found.remove(1).game;
        assert_eq!((ico.installed, ico.install_dir, ico.emulated_title_path, ico.exe_names), (true, None, Some(rom), vec!["pcsx2-qt.exe".to_owned()]));
        let silksong = &found[0];
        assert_eq!((silksong.game.installed, silksong.game.playtime_minutes, silksong.game.last_played), (true, 62, Some(1_780_000_000)));
        assert_eq!((silksong.game.steam_app_id, silksong.game.art.cover[0].as_str()), (Some(1_030_300), "https://example.com/cover.jpg"));
        assert_eq!((&silksong.game.art.hero[0], silksong.pictures.as_ref()), (&hero, Some(&root.0.join("Assets"))));
        assert!(!silksong.game.art.cover.iter().any(|cover| cover.ends_with("wide.jpg")));
        assert!(found[1].game.art.cover == ["https://example.com/wide.jpg"] && found[1].game.art.icon.is_empty() && found[1].pictures.is_none());
        assert!(!silksong.game.art.logo.iter().any(|logo| logo.starts_with("javascript")));
        assert_eq!(silksong.list.iter().map(|one| (one.name.as_str(), one.unlocked, one.secret)).collect::<Vec<_>>(), [("One", true, false), ("Two", false, true)]);
        assert!(!found[1].game.installed && found[1].list.is_empty() && found[1].total == Some(9));
        assert!(matches!(&found[1].game.launch, Launch::Uri { uri } if uri == "hydralauncher://run?shop=epic&objectId=a%20b"));
    }

    #[test]
    fn a_game_is_never_there_twice() {
        let game = |source: &str, id: &str, folder: Option<&str>, app: Option<u32>| {
            let mut game = Game::new(source, id, id, Launch::Uri { uri: String::new() });
            game.exe_names = vec![format!("{}.exe", folder.unwrap_or_default().to_lowercase().split('/').nth(2).unwrap_or_default())];
            game.installed = folder.is_some();
            game.install_dir = folder.map(str::to_owned);
            game.steam_app_id = app;
            game
        };
        let rom = |source: &str, path: &str| {
            let mut game = game(source, path, None, None);
            game.installed = true;
            game.emulated_title_path = Some(path.to_owned());
            game
        };
        let library = [
            game("steam", "10", Some("/steam/common/One"), Some(10)), game("steam", "20", None, Some(20)), game("custom", "c", Some("/mine/Two"), None),
            game("hydra", "one", Some("/steam/common/one/bin"), Some(10)), game("hydra", "two", Some("/mine/two"), None),
            game("hydra", "owned", None, Some(20)), game("hydra", "other", None, Some(30)), game("hydra", "copy", Some("/hydra/One"), Some(10)),
            game("hydra", "inner", Some("/mine/two/bin"), None), game("ascendara", "same", Some("/hydra/one"), None), game("kryoto", "alone", Some("/kryoto/x"), None),
            game("kryoto", "whole", Some("/hydra"), None), rom("custom", "/roms/Ico.iso"), rom("hydra", "/roms/ico.iso"), rom("hydra", "/roms/Okami.iso"),
        ];
        let known = Known::of(library.iter());
        let left: Vec<&str> = library.iter().filter(|game| !known.has(game)).map(|game| game.source_id.as_str()).collect();
        assert_eq!(left, ["10", "20", "c", "other", "copy", "alone", "whole", "/roms/Ico.iso", "/roms/Okami.iso"]);
        // Side by side in one folder, and told apart; or the same one started by two programs.
        let mut two = [game("custom", "Alpha", Some("/loose"), None), game("hydra", "Beta", Some("/loose"), None), game("kryoto", "Al-pha", Some("/loose"), None)];
        for (game, exe) in two.iter_mut().zip(["a.exe", "b.exe", "launcher.exe"]) { game.exe_names = vec![exe.into()]; }
        let known = Known::of(two.iter());
        assert_eq!(two.iter().map(|game| known.has(game)).collect::<Vec<_>>(), [false, false, true]);
        // A PS3 game: its program in Aster, its folder in Hydra. And one being updated keeps its place.
        let mut updating = game("ascendara", "updating", Some("/steam/common/one"), Some(10));
        updating.installed = false;
        let mut alone = game("ascendara", "alone", Some("/ascendara/x"), Some(10));
        alone.installed = false;
        let more = [game("steam", "10", Some("/steam/common/One"), Some(10)), updating, alone,
            rom("custom", "/ps3/Ico/PS3_GAME/USRDIR/EBOOT.BIN"), rom("hydra", "/ps3/ico/PS3_GAME"), rom("hydra", "/ps3/ico 2/PS3_GAME")];
        let known = Known::of(more.iter());
        assert_eq!(more.iter().map(|game| known.has(game)).collect::<Vec<_>>(), [false, true, false, false, true, false]);
    }

    #[test]
    fn kryoto_leaves_other_launchers_games_to_them() {
        let root = temp("kryoto");
        assert!(kryoto_games(&root.0, &[]).unwrap().is_empty());
        put(root.0.join("games/hades/bin/Hades.exe"), "");
        let cover = put(root.0.join("covers/own.jpg"), "");
        put(root.0.join("library.json"), json!([
            {"id": "hades", "title": "Hades", "installDir": root.0.join("games/hades"), "executable": "bin/Hades.exe", "playtimeSeconds": 7260,
             "cover": "https://cdn.example.com/steam/apps/1145360/library.jpg", "customCover": cover, "lastPlayed": 1_780_000_000},
            {"id": "from-steam", "title": "From Steam", "launcher": "steam"}, {"id": "secret", "title": "Secret", "hidden": true}, {"id": "../bad", "title": "Bad"}]));
        put(root.0.join("achievements/1145360.json"), json!([{"name": "A", "displayName": "Ay"}, {"name": "B", "displayName": "Bee"}]));
        put(root.0.join("achievements-cloud.json"), json!({"saved": {"1145360": ["B"]}}));
        let found = kryoto_games(&root.0, &[]).unwrap();
        assert_eq!(found.len(), 1);
        let hades = &found[0];
        assert_eq!((hades.game.id.as_str(), hades.game.installed, hades.game.playtime_minutes), ("kryoto:hades", true, 121));
        assert_eq!((hades.game.steam_app_id, &hades.game.art.cover[0]), (Some(1_145_360), &cover));
        assert_eq!(hades.pictures.as_ref(), Some(&root.0));
        assert_eq!(hades.list.iter().map(|one| one.unlocked).collect::<Vec<_>>(), [false, true]);
        // A server of the player's own has notes of its own; a game never played shows its list with nothing unlocked.
        std::fs::File::options().write(true).open(root.0.join("achievements-cloud.json")).unwrap()
            .set_modified(std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_000_000_000)).unwrap();
        put(root.0.join("achievements-cloud-ab12.json"), json!({"saved": {"1145360": ["A"]}}));
        put(root.0.join("achievements/400.json"), json!([{"name": "A"}]));
        put(root.0.join("library.json"), json!([{"id": "hades", "title": "Hades", "steamAppid": 1145360}, {"id": "new", "title": "New", "steamAppid": "400"},
            {"id": "played", "title": "Played", "steamAppid": 400, "playtimeSeconds": 600, "installDir": root.0.join("games/hades"), "executable": "",
             "entries": [{"executable": "gone.exe"}, {"executable": "bin/Hades.exe"}], "preferredEntry": 1}]));
        let list = |row: &Found| row.list.iter().map(|one| one.unlocked).collect::<Vec<_>>();
        let found = kryoto_games(&root.0, &[]).unwrap();
        assert_eq!((list(&found[0]), list(&found[1]), list(&found[2])), (vec![true, false], vec![false], vec![]));
        assert!(found[2].game.installed && !found[1].game.installed);
        put(root.0.join("settings.json"), json!({"achievementsMode": "account"}));
        assert_eq!(list(&kryoto_games(&root.0, &[]).unwrap()[0]), [false, true]);
        put(root.0.join("library.json"), "[{\"id\":");
        assert!(kryoto_games(&root.0, &[]).is_err());
    }

    #[test]
    fn ascendara_starts_games_as_its_own_shortcuts_do() {
        let root = temp("ascendara");
        let games = root.0.join("games");
        put(games.join("Portal/portal.exe"), "");
        put(games.join("Portal/Portal.ascendara.json"), json!({"game": "Portal", "executable": "portal.exe", "playTime": 600, "playTimeAdjustment": 60}));
        put(games.join("Portal/achievements.ascendara.json"), json!({"appid": 400, "achievements": [
            {"achID": "A", "message": "Ay", "achieved": true, "unlockTime": 1_780_000_000}, {"achID": "B", "message": "Bee", "achieved": false, "hidden": true}]}));
        put(games.join("Portal/grid.ascendara.jpg"), "");
        put(games.join("Half/Half.ascendara.json"), json!({"game": "Half", "executable": "half.exe", "downloadingData": {}}));
        let own = put(root.0.join("else/own.exe"), "");
        put(games.join("games.json"), json!({"games": [{"game": "Own", "executable": own}, {"game": "Left", "executable": own, "_isDeleted": true}]}));
        let handler = root.0.join(HANDLER);
        let (found, skipped) = ascendara_games(&[games.clone()], Some(&handler)).unwrap();
        assert!(skipped.is_none());
        assert_eq!(found.iter().map(|row| row.game.name.as_str()).collect::<Vec<_>>(), ["Portal", "Own"]);
        let portal = &found[0];
        assert_eq!((portal.game.playtime_minutes, portal.game.steam_app_id), (11, Some(400)));
        assert_eq!(portal.list.iter().map(|one| (one.unlocked, one.secret)).collect::<Vec<_>>(), [(true, false), (false, true)]);
        assert!(starts_for_the_game(&portal.game));
        let args = |row: &Found| match &row.game.launch { Launch::Exe { args, .. } => args[1..].to_vec(), _ => Vec::new() };
        assert_eq!((args(&found[0]), args(&found[1])), (vec!["0".to_owned(), "--shortcut".into()], vec!["1".to_owned(), "--shortcut".into()]));
        let alone = ascendara_games(&[games.clone()], None).unwrap().0;
        assert!(!starts_for_the_game(&alone[0].game) && alone[0].game.id == portal.game.id);
        // Another program, or an update under way, and it is the same game.
        put(games.join("Portal/portal2.exe"), "");
        put(games.join("Portal/Portal.ascendara.json"), json!({"game": "Portal", "executable": "portal2.exe", "downloadingData": {"updating": true, "downloading": false}}));
        let cover = put(root.0.join("more/games/Own Two.ascendara.png"), "");
        let own_two = put(root.0.join("else/two.exe"), "");
        put(root.0.join("more/games.json"), json!({"games": [{"game": "Own Two", "executable": own_two}]}));
        let (found, _) = ascendara_games(&[games.clone(), root.0.join("more")], None).unwrap();
        assert!(found[0].game.id == portal.game.id && !found[0].game.installed && found[1].game.installed);
        assert_eq!((found[2].game.name.as_str(), &found[2].game.art.cover, found[2].pictures.as_ref()), ("Own Two", &vec![cover], Some(&root.0.join("more/games"))));
        // A drive that isn't there is not an empty library.
        assert!(ascendara_games(&[root.0.join("gone")], None).is_err());
        // One damaged file, or another folder that isn't there, leaves the other games in the library.
        put(games.join("Half/Half.ascendara.json"), "{\"game\":");
        let (found, skipped) = ascendara_games(&[games.clone(), root.0.join("gone")], None).unwrap();
        assert!(found.len() == 2 && skipped.is_some());
    }
}
