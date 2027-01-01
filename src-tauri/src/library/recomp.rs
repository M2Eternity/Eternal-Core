//! PC recompilations installed with RecompLauncher (https://github.com/elripalda/RecompLauncher).
//!
//! Aster reads the launcher's own library.json and, for titles and covers, its copy of the catalog.
//! Games start with `recomplauncher.exe --play <id>`, as the launcher's own shortcuts do, so its play
//! time, achievements, launch options and save backups keep working. Ported from ykyritsis' Xbox app
//! library manager (steamgriddb-xbox, RecompLauncherLibrary.cs).
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{BufReader, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::SystemTime;

use serde::de::{DeserializeSeed, Deserializer, IgnoredAny, MapAccess, SeqAccess, Visitor};
use serde_json::Value;

use super::Scan;
use crate::model::{Achievement, AchievementProgress, Game, Launch};

const SOURCE: &str = "recomp";

type Entries = HashMap<String, Value>;

const PROGRAM: &str = "recomplauncher.exe";
/// Where the pictures of its achievements are.
const SITE: &str = "https://recomplauncher.com";

/// RecompLauncher moves with the controller by itself, unless its setting «Controller as a Mouse» is on.
static READS_PAD: AtomicBool = AtomicBool::new(true);

#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn is_launcher(exe: &str) -> bool {
    exe.rsplit(['\\', '/']).next().is_some_and(|name| name.eq_ignore_ascii_case(PROGRAM))
}

/// Whether this program is RecompLauncher taking the controller itself: Aster's pointer and keys on top of
/// it would press everything twice.
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn takes_pad(exe: &str) -> bool { is_launcher(exe) && READS_PAD.load(Ordering::Relaxed) }

/// The launcher's program: the one that registered its recomplauncher:// links the last time it ran, so
/// another folder and a portable copy are found too, or the installer's usual place.
#[cfg(windows)]
pub(crate) fn launcher() -> Option<PathBuf> {
    let command = super::reg::hkcu_str(r"Software\Classes\recomplauncher\shell\open\command", "")
        .or_else(|| super::reg::hklm_str(r"SOFTWARE\Classes\recomplauncher\shell\open\command", ""));
    command.as_deref().and_then(program_of).filter(|exe| exe.is_file())
        .or_else(|| Some(Path::new(&std::env::var_os("LOCALAPPDATA")?).join("RecompLauncher").join(PROGRAM)).filter(|exe| exe.is_file()))
}

/// The program in a registered `"C:\…\recomplauncher.exe" "%1"`.
#[cfg_attr(not(windows), allow(dead_code))]
fn program_of(command: &str) -> Option<PathBuf> {
    let command = command.trim();
    let path = match command.strip_prefix('"') {
        Some(rest) => rest.split_once('"')?.0,
        None => command.split(" \"").next()?.trim_end_matches("%1").trim(),
    };
    is_launcher(path).then(|| PathBuf::from(path))
}

/// Where `launcher` keeps library.json: a portable copy beside itself, any other in the user's folder.
#[cfg_attr(not(windows), allow(dead_code))]
fn data_of(launcher: &Path, roaming: Option<PathBuf>) -> Option<PathBuf> {
    let folder = launcher.parent()?;
    if folder.join("portable").is_file() || folder.join("portable.txt").is_file() { return Some(folder.join("data")); }
    Some(roaming?.join("com.recomplauncher.app"))
}

/// Where library.json is; the watcher follows it.
#[cfg(windows)]
pub(crate) fn data_folder() -> Option<PathBuf> { // Core 4.1.0: eternal/pc_versions.rs
    let roaming = std::env::var_os("APPDATA").map(PathBuf::from);
    match launcher() {
        Some(launcher) => data_of(&launcher, roaming),
        None => Some(roaming?.join("com.recomplauncher.app")),
    }
}

#[cfg(windows)]
pub fn scan() -> Scan {
    let (Some(launcher), Some(data)) = (launcher(), data_folder()) else { return Scan::default() };
    scan_folder(&data, &launcher)
}

/// The id RecompLauncher's links take: the release's, also for one of the several games in it.
pub(crate) fn owner(id: &str) -> &str { id.split_once("--").map_or(id, |(owner, _)| owner) }

/// What a link asks RecompLauncher for. It opens the page by itself, and asks the player before the other two.
#[cfg_attr(not(windows), allow(dead_code))]
#[derive(Clone, Copy)]
pub(crate) enum Ask { Page, Update, Uninstall }

/// `recomplauncher://game/<id>`, for the launcher's command line.
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn link(id: &str, ask: Ask) -> Option<String> {
    let id = owner(id);
    // The launcher takes letters, numbers and dashes in a link, up to 80.
    let plain = !id.is_empty() && id.len() <= 80 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    plain.then(|| format!("recomplauncher://{}/{id}", match ask {
        Ask::Page => "game",
        // For a recomp already installed the launcher's question is whether to update it.
        Ask::Update => "install",
        Ask::Uninstall => "uninstall",
    }))
}

/// Whether the launcher has let go of a recomp. False while its library can't be read.
#[cfg(windows)]
pub(crate) fn removed(id: &str) -> bool {
    data_folder().is_some_and(|data| removed_in(&data, id))
}

#[cfg_attr(not(windows), allow(dead_code))]
fn removed_in(data: &Path, id: &str) -> bool {
    std::fs::read_to_string(data.join("library.json")).ok()
        .and_then(|text| serde_json::from_str::<Value>(&text).ok())
        .is_some_and(|library| library["installed"].is_object() && !installed(&library).any(|(known, _)| known == owner(id)))
}

/// What the catalog on this PC says about a game, for its page: nothing is asked online.
#[cfg(windows)]
pub(crate) fn details(id: &str, english: bool) -> Option<Value> {
    details_in(&data_folder()?, id, english)
}

#[cfg_attr(not(windows), allow(dead_code))]
fn details_in(data: &Path, id: &str, english: bool) -> Option<Value> {
    let entries = catalog_entries(&data.join("cache").join("pc-catalog.json"), HashSet::from([owner(id).to_owned()]));
    let app = entries.get(owner(id))?;
    let part = id.split_once("--").and_then(|(_, part)| parts(app).into_iter().find(|entry| text(entry, "id") == part));
    let about = part.map(|part| &part["about"]).filter(|about| about.is_object()).unwrap_or(&app["about"]);
    let several = |key: &str| -> Vec<&str> { text(about, key).split(", ").filter(|name| !name.is_empty()).collect() };
    let list = |value: &Value| -> Vec<String> { value.as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_owned).collect() };
    // Studios are often called «Something, Inc.»: only publishers come as a list.
    let developers: Vec<&str> = Some(text(about, "developer")).filter(|name| !name.is_empty()).into_iter().collect();
    let mut page = serde_json::json!({
        "developers": developers,
        "publishers": several("publisher"), "genres": list(&about["genres"]), "features": list(&about["modes"]),
        "releaseDate": text(about, "released"),
    });
    // The catalog is in English: in another language the other sources go first (metadata_sources.rs).
    if english { page["description"] = first(&[text(about, "summary"), text(app, "blurb")]).into(); }
    Some(page)
}

/// The recomps whose checked release is newer than the installed one, as RecompLauncher would offer it:
/// never for a version the player chose to stay on, or files of their own.
#[cfg(windows)]
pub(crate) fn updates() -> HashMap<String, String> {
    data_folder().map(|data| updates_in(&data)).unwrap_or_default()
}

#[cfg_attr(not(windows), allow(dead_code))]
fn updates_in(data: &Path) -> HashMap<String, String> {
    let Some(library) = std::fs::read_to_string(data.join("library.json")).ok()
        .and_then(|text| serde_json::from_str::<Value>(&text).ok()) else { return HashMap::new() };
    let ids: HashSet<String> = installed(&library).map(|(id, _)| id.to_owned()).collect();
    if ids.is_empty() { return HashMap::new(); }
    let catalog = catalog_entries(&data.join("cache").join("pc-catalog.json"), ids);
    installed(&library).filter(|(_, entry)| entry["pinned"] != true && entry["local"] != true && !text(entry, "repo").is_empty())
        .filter_map(|(id, entry)| {
            let latest = text(catalog.get(id)?, "tag");
            (version(latest)? > version(text(entry, "tag"))?).then(|| (id.to_owned(), latest.to_owned()))
        }).collect()
}

/// "v1.4.11" as numbers. A nightly's name, or a version with words after it, can't be compared: None.
fn version(tag: &str) -> Option<[u64; 4]> {
    let mut out = [0; 4];
    for (at, part) in tag.trim().trim_start_matches(['v', 'V']).split('.').enumerate() { *out.get_mut(at)? = part.parse().ok()?; }
    Some(out)
}

#[cfg_attr(not(windows), allow(dead_code))]
fn scan_folder(data: &Path, launcher: &Path) -> Scan {
    let mut out = Scan::default();
    if !launcher.is_file() { return out; }
    let library = match std::fs::read_to_string(data.join("library.json")) {
        Ok(text) => serde_json::from_str::<Value>(&text).map_err(|error| error.to_string()),
        Err(error) if super::read_failed(&error) => Err(error.to_string()),
        Err(_) => return out,
    };
    let library = match library {
        Ok(library) => library,
        Err(error) => {
            out.store_unreadable(SOURCE, &format!("library.json: {error}"));
            return out;
        }
    };
    READS_PAD.store(library["settings"]["pad_desktop"] != false, Ordering::Relaxed);
    let ids: HashSet<String> = installed(&library).map(|(id, _)| id.to_owned()).collect();
    if ids.is_empty() { return out; }
    let catalog = catalog_entries(&data.join("cache").join("pc-catalog.json"), ids);
    out.games = games(&library, &catalog, launcher);
    if let Some(lists) = achievements(&data.join("achievements"), &mut out.games) { super::launchers::keep_lists(SOURCE, lists); }
    // The pictures the player chose in RecompLauncher.
    out.asset_dirs.push(data.join("covers"));
    out
}

fn achievement_file(path: &Path) -> Option<Value> {
    serde_json::from_reader(BufReader::new(File::open(path).ok()?.take(64 << 20))).ok()
}

/// The achievements RecompLauncher keeps on this PC, as its own page shows them. None while its file is being
/// written: the lists already known stay. What a maker unlocks trying out a draft list is not the player's.
fn achievements(root: &Path, games: &mut [Game]) -> Option<super::launchers::Lists> {
    let mut lists = super::launchers::Lists::new();
    if !root.join("store.json").is_file() { return Some(lists); }
    let store = achievement_file(&root.join("store.json"))?;
    let at = |unlock: &Value| unlock["at"].as_i64().filter(|at| *at > 0);
    let mut earned: HashMap<&str, HashMap<u64, Option<i64>>> = HashMap::new();
    for unlock in store["unlocks"].as_array().into_iter().flatten().filter(|unlock| unlock["test"] != true) {
        let Some(id) = unlock["id"].as_u64() else { continue };
        // The same one can be there twice: the first time is when the player got it.
        let known = earned.entry(text(unlock, "game")).or_default().entry(id).or_insert(at(unlock));
        *known = [*known, at(unlock)].into_iter().flatten().min();
    }
    for game in games {
        // A copy the player added of a listed game goes by the listing's id.
        let key = first(&[text(&store["alias"], &game.source_id), &game.source_id]).to_owned();
        if !valid_id(&key) { continue; }
        let list = ["dev-lists", "lists"].iter().find_map(|folder| achievement_file(&root.join(folder).join(format!("{key}.json")))
            .filter(|list| list["achievements"].is_array() || list["source"] == "native")).unwrap_or(Value::Null);
        if list["draft"] == true { continue; }
        let mine = &store["mine"][&key];
        let mut got = earned.remove(key.as_str()).unwrap_or_default();
        for unlock in mine["unlocks"].as_array().into_iter().flatten() {
            if let Some(id) = unlock.as_u64().or_else(|| unlock["id"].as_u64()) { got.entry(id).or_insert(at(unlock)); }
        }
        // The names the game itself gave, for a list that has none.
        let named = store["native"][&key].as_array().map(Vec::as_slice).unwrap_or_default();
        let listed = list["achievements"].as_array().filter(|list| !list.is_empty()).map_or(named, Vec::as_slice);
        let mut seen = HashSet::new();
        let list: Vec<Achievement> = listed.iter().filter_map(|one| {
            let id = one["id"].as_u64().filter(|id| seen.insert(*id))?;
            let own = one["native"].as_u64().unwrap_or(id);
            let native = named.iter().find(|native| native["id"].as_u64() == Some(own)).unwrap_or(&Value::Null);
            let unlocked = got.contains_key(&id);
            let number = id.to_string();
            let progress = &store["progress"][&key][&number];
            Some(Achievement {
                name: first(&[text(one, "title"), text(native, "title"), text(one, "name"), &format!("#{id}")]).to_owned(),
                description: first(&[text(one, "description"), text(native, "description")]).to_owned(),
                icon: picture(text(one, "icon")),
                unlocked, unlocked_at: got.get(&id).copied().flatten(),
                rarity: share(&mine["rarity"][&number]["rate"]),
                gamerscore: one["gamerscore"].as_u64().or_else(|| native["gamerscore"].as_u64()).and_then(|score| score.try_into().ok()),
                progress: progress[0].as_u64().zip(progress[1].as_u64()).filter(|(_, target)| !unlocked && *target > 0)
                    .map(|(current, target)| AchievementProgress { current, target }),
                secret: !unlocked && (one["hidden"] == true || one["secret"] == true),
                provider_id: Some(number),
            })
        }).collect();
        let alone = (list.is_empty() && !got.is_empty()).then_some(got.len() as u32);
        super::launchers::count(game, list, alone, None, &mut lists);
    }
    Some(lists)
}

/// A picture a list's maker uploaded. The others are names of RecompLauncher's own drawings.
fn picture(icon: &str) -> Option<String> {
    let (game, file) = icon.strip_prefix("/media/ach/")?.split_once('/')?;
    let (hash, kind) = file.split_once('.')?;
    let plain = !game.is_empty() && !game.starts_with('-') && game.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && hash.len() == 16 && hash.bytes().all(|b| b.is_ascii_hexdigit()) && matches!(kind, "svg" | "png" | "webp");
    plain.then(|| format!("{SITE}{icon}"))
}

/// The share of players who have an achievement, in percent. RecompLauncher keeps it from 0 to 1; its older
/// answers were already in percent.
fn share(rate: &Value) -> Option<f32> {
    let rate = rate.as_f64()?;
    let percent = if rate > 1.0 { rate } else { rate * 100.0 };
    (percent > 0.0 && percent <= 100.0).then_some(percent as f32)
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str { value[key].as_str().map_or("", str::trim) }

fn first<'a>(values: &[&'a str]) -> &'a str { values.iter().copied().find(|value| !value.is_empty()).unwrap_or("") }

/// An id goes on the launcher's command line: letters, digits, dots, dashes and underscores only.
fn valid_id(id: &str) -> bool {
    id.len() <= 100 && id.starts_with(|c: char| c.is_ascii_alphanumeric())
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

fn installed(library: &Value) -> impl Iterator<Item = (&str, &Value)> {
    library["installed"].as_object().into_iter().flatten()
        .map(|(_, entry)| (text(entry, "id"), entry)).filter(|(id, _)| valid_id(id))
}

/// "LittleBigPlanet 3" for the recomp called "LBPPC".
fn original_title(app: &Value) -> &str { text(&app["about"], "name") }

/// The games inside one release, when it says it carries several.
fn parts(owner: &Value) -> Vec<&Value> {
    owner["games"].as_array().into_iter().flatten().filter(|part| !text(part, "id").is_empty()).collect()
}

fn games(library: &Value, catalog: &Entries, launcher: &Path) -> Vec<Game> {
    let mut out: Vec<(Game, [&str; 2])> = Vec::new();
    for (id, entry) in installed(library) {
        let folder = text(entry, "path");
        // Removed by hand, or on a drive that isn't there: RecompLauncher couldn't start it either.
        if folder.is_empty() || !Path::new(folder).is_dir() { continue; }
        let app = catalog.get(id).unwrap_or(&Value::Null);
        let name = text(entry, "name");
        // A release that carries several games lists them itself, or the catalog does.
        let mut several = parts(&entry["release_file"]);
        if several.len() < 2 { several = parts(app); }
        if several.len() < 2 {
            let title = first(&[original_title(app), text(entry, "game"), name, id]);
            if let Some(mut game) = game(id, title, entry, &[app], launcher) {
                // The running game is followed by its folder: the launcher may hand the start to a
                // copy of itself that was already open.
                game.install_dir = Some(folder.to_owned());
                game.exe_names.extend(crate::model::exe_name(text(entry, "exe")).filter(|exe| !shared_runtime(exe)));
                game.size_bytes = entry["size"].as_u64().filter(|size| *size > 0);
                played(&mut game, entry);
                out.push((game, [name, text(app, "author")]));
            }
            continue;
        }
        for part in several {
            let part_id = text(part, "id");
            let title = first(&[original_title(part), text(part, "name"), name, id]);
            // These share one folder: the one Aster starts is the one that runs (launcher.rs, sharing).
            // A cover of the player's own is the release's, not this game's.
            if let Some(mut game) = game(&format!("{id}--{part_id}"), title, &entry["games"][part_id], &[part, app], launcher) {
                game.install_dir = Some(folder.to_owned());
                played(&mut game, &entry["games"][part_id]);
                out.push((game, [name, text(app, "author")]));
            }
        }
    }
    // Two recomps of the same game need telling apart: both say which one they are, then who made them.
    for by in 0..2 {
        let mut titles: HashMap<String, usize> = HashMap::new();
        for (game, _) in &out { *titles.entry(game.name.to_lowercase()).or_default() += 1; }
        for (game, marks) in &mut out {
            if titles[&game.name.to_lowercase()] > 1 && !marks[by].is_empty() && marks[by] != game.name {
                game.name = format!("{} ({})", game.name, marks[by]);
            }
        }
    }
    out.into_iter().map(|(game, _)| game).collect()
}

/// Programs a recomp can start through that also run for anything else on the PC: such a name says nothing
/// about the game, and its folder still does.
fn shared_runtime(exe: &str) -> bool {
    matches!(exe.to_ascii_lowercase().as_str(), "python.exe" | "pythonw.exe" | "java.exe" | "javaw.exe" | "node.exe"
        | "cmd.exe" | "powershell.exe" | "pwsh.exe" | "wscript.exe" | "love.exe" | "explorer.exe")
}

fn game(id: &str, title: &str, own: &Value, art: &[&Value], launcher: &Path) -> Option<Game> {
    if !valid_id(id) { return None; }
    let mut game = Game::new(SOURCE, id, title, Launch::Exe {
        path: launcher.to_string_lossy().into_owned(),
        args: vec!["--play".into(), id.into()],
        cwd: launcher.parent().map(|dir| dir.to_string_lossy().into_owned()),
    });
    let picture = |keys: &[&str]| art.iter().flat_map(|app| keys.iter().map(|key| text(app, key)))
        .find(|url| url.starts_with("https://")).map(str::to_owned);
    // A picture the player chose in RecompLauncher comes first, as it does there.
    let chosen = |key: &str| Some(text(own, key)).filter(|file| !file.is_empty() && Path::new(file).is_file()).map(str::to_owned);
    game.art.cover.extend(chosen("cover_file").into_iter().chain(picture(&["cover", "grid"])));
    game.art.hero.extend(chosen("hero_file").into_iter().chain(picture(&["hero"])));
    game.art.logo.extend(chosen("logo_file").into_iter().chain(picture(&["logo"])));
    let about = art.iter().map(|app| &app["about"]).find(|about| about.is_object());
    if let Some(about) = about {
        game.genres = about["genres"].as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_owned).collect();
        game.release_date = Some(text(about, "released").to_owned()).filter(|date| !date.is_empty());
    }
    Some(game)
}

fn played(game: &mut Game, entry: &Value) {
    game.playtime_minutes = entry["played_secs"].as_u64().unwrap_or(0) / 60;
    game.last_played = entry["last_played"].as_i64().filter(|at| *at > 0);
}

/// The catalog entries of `ids`. The file is over 10 MB: it is read one entry at a time, and again only
/// when it changed or another recomp was installed.
fn catalog_entries(path: &Path, ids: HashSet<String>) -> Entries {
    struct Known { path: PathBuf, stamp: (u64, Option<SystemTime>), ids: HashSet<String>, entries: Entries }
    static KNOWN: Mutex<Option<Known>> = Mutex::new(None);
    // Being written again right now, or not readable: the games keep the names and covers they had.
    let asked = ids.clone();
    let pick = |entries: &Entries| asked.iter().filter_map(|id| Some((id.clone(), entries.get(id)?.clone()))).collect::<Entries>();
    let last = |known: Option<&Known>| known.filter(|known| known.path == path).map(|known| pick(&known.entries)).unwrap_or_default();
    let Ok(file) = File::open(path) else { return last(KNOWN.lock().unwrap_or_else(|e| e.into_inner()).as_ref()) };
    let stamp = file.metadata().map(|info| (info.len(), info.modified().ok())).unwrap_or_default();
    let mut known = KNOWN.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(known) = known.as_ref().filter(|known| known.path == path && known.stamp == stamp && ids.is_subset(&known.ids)) {
        return pick(&known.entries);
    }
    // The ones known from the same file stay known: a game's page asks for one, the library for all.
    let ids: HashSet<String> = match known.as_ref().filter(|known| known.path == path && known.stamp == stamp) {
        Some(known) => ids.union(&known.ids).cloned().collect(),
        None => ids,
    };
    match read_catalog(BufReader::new(file), &ids) {
        Ok(entries) => {
            let found = pick(&entries);
            *known = Some(Known { path: path.to_owned(), stamp, ids, entries });
            found
        }
        Err(error) => {
            // Without an earlier reading the games are still listed, by the names in library.json.
            crate::log::warn(&format!("recomp: catalog not read: {error}"));
            last(known.as_ref())
        }
    }
}

fn read_catalog(reader: impl Read, ids: &HashSet<String>) -> serde_json::Result<Entries> {
    struct Root<'a>(&'a HashSet<String>);
    struct Apps<'a>(&'a HashSet<String>, &'a mut Entries);

    impl<'de> Visitor<'de> for Root<'_> {
        type Value = Entries;
        fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str("the catalog") }
        fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Entries, A::Error> {
            let mut found = Entries::new();
            while let Some(key) = map.next_key::<String>()? {
                if key == "apps" { map.next_value_seed(Apps(self.0, &mut found))?; }
                else { map.next_value::<IgnoredAny>()?; }
            }
            Ok(found)
        }
    }
    impl<'de> DeserializeSeed<'de> for Apps<'_> {
        type Value = ();
        fn deserialize<D: Deserializer<'de>>(self, deserializer: D) -> Result<(), D::Error> { deserializer.deserialize_seq(self) }
    }
    impl<'de> Visitor<'de> for Apps<'_> {
        type Value = ();
        fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str("a list of apps") }
        fn visit_seq<A: SeqAccess<'de>>(self, mut list: A) -> Result<(), A::Error> {
            while let Some(app) = list.next_element::<Value>()? {
                let id = text(&app, "id");
                if self.0.contains(id) { self.1.insert(id.to_owned(), app); }
            }
            Ok(())
        }
    }
    serde_json::Deserializer::from_reader(reader).deserialize_map(Root(ids))
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Temp(PathBuf);
    impl Drop for Temp { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); } }

    #[test]
    fn reads_installed_recomps_with_the_catalogs_titles_and_covers() {
        let root = Temp(std::env::temp_dir().join(format!("aster-recomp-{}", std::process::id())));
        let (data, launcher) = (root.0.join("data"), root.0.join("recomplauncher.exe"));
        std::fs::create_dir_all(data.join("cache")).unwrap();
        for folder in ["zelda", "lbp", "pack", "twin"] { std::fs::create_dir_all(root.0.join(folder)).unwrap(); }
        let dir = |name: &str| root.0.join(name).to_string_lossy().into_owned();
        let library = serde_json::json!({"format": 3, "installed": {
            "a": {"id": "zelda64", "name": "Zelda 64: Recompiled", "tag": "v1", "path": dir("zelda"), "exe": "Zelda64Recompiled.exe", "size": 42, "played_secs": 7260, "last_played": 1_780_000_000},
            "b": {"id": "lbppc", "name": "LBPPC", "tag": "v1.2", "repo": "a/b", "path": dir("lbp"), "exe": "app/pythonw.exe", "cover_file": dir("own.jpg"), "hero_file": dir("missing.jpg")},
            "c": {"id": "cogbox", "name": "Cogbox", "tag": "v1", "path": dir("pack"),
                "games": {"gow2": {"played_secs": 120, "last_played": 1_770_000_000}}},
            "d": {"id": "other-lbp", "name": "Another LBP", "tag": "v1", "repo": "c/d", "pinned": true, "path": dir("twin")},
            "e": {"id": "gone", "name": "Gone", "tag": "v1", "path": dir("missing")},
            "f": {"id": "bad id & calc", "name": "Bad", "tag": "v1", "path": dir("zelda")},
        }});
        let catalog = serde_json::json!({"generated": [1, {"apps": []}], "apps": [
            {"id": "unrelated", "about": {"name": "No"}},
            {"id": "lbppc", "cover": "https://example.com/lbp.jpg", "hero": "https://example.com/hero.jpg", "logo": "javascript:no", "tag": "1.10.0", "blurb": "A port.",
                "about": {"name": "LittleBigPlanet 3", "genres": ["Platform"], "released": "2014-11-18", "developer": "Sumo Digital, Ltd.", "publisher": "Sony, Someone", "modes": ["Single player"], "summary": "Sackboy."}},
            {"id": "other-lbp", "tag": "v9", "cover": "", "grid": "https://example.com/grid.jpg", "about": {"name": "LittleBigPlanet 3"}},
            {"id": "cogbox", "cover": "https://example.com/pack.jpg", "games": [
                {"id": "gow1", "name": "Gears 1"}, {"id": "gow2", "name": "Gears 2", "about": {"summary": "Two."}, "cover": "https://example.com/2.jpg"}]},
        ], "after": {"x": 1}});
        std::fs::write(data.join("library.json"), library.to_string()).unwrap();
        std::fs::write(data.join("cache").join("pc-catalog.json"), catalog.to_string()).unwrap();
        // Without the launcher nothing could start them.
        assert!(scan_folder(&data, &launcher).games.is_empty());
        std::fs::write(&launcher, "").unwrap();
        std::fs::write(root.0.join("own.jpg"), "").unwrap();
        let scan = scan_folder(&data, &launcher);
        assert!(scan.unreadable.is_empty());
        let shown: Vec<(&str, &str)> = scan.games.iter().map(|game| (game.id.as_str(), game.name.as_str())).collect();
        assert_eq!(shown, [
            ("recomp:zelda64", "Zelda 64: Recompiled"), ("recomp:lbppc", "LittleBigPlanet 3 (LBPPC)"),
            ("recomp:cogbox--gow1", "Gears 1"), ("recomp:cogbox--gow2", "Gears 2"),
            ("recomp:other-lbp", "LittleBigPlanet 3 (Another LBP)"),
        ]);
        let zelda = &scan.games[0];
        assert_eq!((zelda.playtime_minutes, zelda.last_played, zelda.size_bytes), (121, Some(1_780_000_000), Some(42)));
        assert_eq!(zelda.install_dir.as_deref(), Some(dir("zelda").as_str()));
        assert_eq!(zelda.exe_names, ["zelda64recompiled.exe"]);
        assert!(matches!(&zelda.launch, Launch::Exe { args, .. } if *args == ["--play", "zelda64"]));
        assert_eq!(scan.games[1].art.cover, [dir("own.jpg"), "https://example.com/lbp.jpg".into()]);
        assert!(scan.games[1].exe_names.is_empty());
        assert_eq!((scan.games[1].genres.as_slice(), scan.games[1].release_date.as_deref()), (["Platform".to_owned()].as_slice(), Some("2014-11-18")));
        assert_eq!(scan.asset_dirs, [data.join("covers")]);
        assert_eq!(scan.games[1].art.hero, ["https://example.com/hero.jpg"]);
        assert!(scan.games[1].art.logo.is_empty());
        assert_eq!(scan.games[2].art.cover, ["https://example.com/pack.jpg"]);
        assert_eq!(scan.games[3].art.cover, ["https://example.com/2.jpg"]);
        assert_eq!((scan.games[3].playtime_minutes, scan.games[3].install_dir.as_deref()), (2, Some(dir("pack").as_str())));
        assert_eq!(scan.games[4].art.cover, ["https://example.com/grid.jpg"]);
        let page = details_in(&data, "lbppc", true).unwrap();
        assert_eq!(page["description"], "Sackboy.");
        assert_eq!(page["developers"], serde_json::json!(["Sumo Digital, Ltd."]));
        assert_eq!(page["publishers"], serde_json::json!(["Sony", "Someone"]));
        assert!(details_in(&data, "lbppc", false).unwrap()["description"].is_null());
        assert_eq!(details_in(&data, "cogbox--gow2", true).unwrap()["description"], "Two.");
        // The pinned one stays where the player left it.
        assert_eq!(updates_in(&data), HashMap::from([("lbppc".to_owned(), "1.10.0".to_owned())]));
        assert!(removed_in(&data, "not-here") && !removed_in(&data, "cogbox--gow2"));
        // A half-written library keeps the last known games; a half-written catalog the last known titles.
        std::fs::write(data.join("cache").join("pc-catalog.json"), "{\"apps\": [").unwrap();
        assert_eq!(scan_folder(&data, &launcher).games[1].name, "LittleBigPlanet 3 (LBPPC)");
        let elsewhere = root.0.join("elsewhere");
        std::fs::create_dir_all(&elsewhere).unwrap();
        std::fs::copy(data.join("library.json"), elsewhere.join("library.json")).unwrap();
        assert_eq!(scan_folder(&elsewhere, &launcher).games[1].name, "LBPPC");
        std::fs::write(data.join("library.json"), "{\"installed\":").unwrap();
        assert_eq!(scan_folder(&data, &launcher).unreadable, [SOURCE]);
        assert!(!removed_in(&data, "not-here") && updates_in(&data).is_empty());
    }

    #[test]
    fn achievements_follow_the_launchers_own_page() {
        let root = Temp(std::env::temp_dir().join(format!("aster-recomp-achievements-{}", std::process::id())));
        std::fs::create_dir_all(root.0.join("lists")).unwrap();
        let put = |name: &str, value: Value| std::fs::write(root.0.join(name), value.to_string()).unwrap();
        let games = || ["copy", "draft", "count", "native"].map(|id| Game::new(SOURCE, id, id, Launch::Uri { uri: String::new() }));
        assert!(achievements(&root.0, &mut games()).unwrap().is_empty());
        put("store.json", serde_json::json!({
            "alias": {"copy": "listed"},
            "unlocks": [{"game": "listed", "id": 1, "at": 200}, {"game": "listed", "id": 1, "at": 100}, {"game": "listed", "id": 2, "at": 5, "test": true},
                {"game": "draft", "id": 1, "at": 5}, {"game": "count", "id": 7, "at": 5}],
            "mine": {"listed": {"unlocks": [{"id": 3, "at": 300}], "rarity": {"1": {"rate": 0.14}, "2": {"rate": 12.5}, "3": {"rate": 1.0}, "4": {"rate": 0}}}},
            "progress": {"listed": {"1": [5, 5], "2": [12, 50]}},
            "native": {"native": [{"id": 9, "title": "Nine", "gamerscore": 10}], "listed": [{"id": 40, "title": "Forty"}]},
        }));
        put("lists/listed.json", serde_json::json!({"achievements": [
            {"id": 1, "title": "One", "icon": "/media/ach/sm64/0123456789abcdef.svg"}, {"id": 2, "title": "Two", "icon": "trophy", "hidden": true},
            {"id": 3, "title": "Three", "icon": "/media/ach/../../x.svg"}, {"id": 4, "native": 40}, {"id": 4, "title": "Again"}]}));
        put("lists/draft.json", serde_json::json!({"draft": true, "achievements": [{"id": 1, "title": "Draft"}]}));
        let mut found = games();
        let lists = achievements(&root.0, &mut found).unwrap();
        let counts: Vec<_> = found.iter().map(|game| game.achievements.as_ref().map(|count| (count.unlocked, count.total))).collect();
        assert_eq!(counts, [Some((2, 4)), None, Some((1, 0)), Some((0, 1))]);
        let list = &lists["recomp:copy"];
        assert_eq!(list.iter().map(|one| (one.name.as_str(), one.unlocked_at, one.secret)).collect::<Vec<_>>(),
            [("One", Some(100), false), ("Two", None, true), ("Three", Some(300), false), ("Forty", None, false)]);
        assert_eq!(list.iter().map(|one| one.rarity.map(|rarity| rarity.round())).collect::<Vec<_>>(), [Some(14.0), Some(13.0), Some(100.0), None]);
        assert_eq!(list.iter().map(|one| one.icon.is_some()).collect::<Vec<_>>(), [true, false, false, false]);
        assert_eq!((list[0].progress, list[1].progress), (None, Some(AchievementProgress { current: 12, target: 50 })));
        assert!(!lists.contains_key("recomp:count") && lists["recomp:native"][0].gamerscore == Some(10));
        std::fs::write(root.0.join("store.json"), "{\"unlocks\":").unwrap();
        assert!(achievements(&root.0, &mut games()).is_none());
    }

    #[test]
    fn finds_the_launcher_where_it_registered_itself() {
        for command in [r#""D:\Apps\Recomp Launcher\RecompLauncher.exe" "%1""#, r#"D:\Apps\Recomp Launcher\RecompLauncher.exe "%1""#] {
            assert_eq!(program_of(command), Some(PathBuf::from(r"D:\Apps\Recomp Launcher\RecompLauncher.exe")), "{command}");
        }
        for command in ["", "\"\"", r#""C:\Windows\System32\cmd.exe" "%1""#, r#""C:\recomplauncher.exe"#] { assert_eq!(program_of(command), None, "{command}"); }
        let root = Temp(std::env::temp_dir().join(format!("aster-recomp-portable-{}", std::process::id())));
        std::fs::create_dir_all(&root.0).unwrap();
        let launcher = root.0.join("recomplauncher.exe");
        assert_eq!(data_of(&launcher, Some("/roaming".into())), Some(PathBuf::from("/roaming/com.recomplauncher.app")));
        std::fs::write(root.0.join("portable.txt"), "").unwrap();
        assert_eq!(data_of(&launcher, None), Some(root.0.join("data")));
    }

    #[test]
    fn links_name_the_release_and_versions_compare_as_numbers() {
        assert_eq!(link("cogbox--gow2", Ask::Uninstall).as_deref(), Some("recomplauncher://uninstall/cogbox"));
        assert_eq!(link("lbppc", Ask::Page).as_deref(), Some("recomplauncher://game/lbppc"));
        for bad in ["", "a.b", "a_b", "a b", "--x"] { assert_eq!(link(bad, Ask::Update), None, "{bad}"); }
        assert!(version("v1.10") > version("1.9.9") && version("v1.2") == version("1.2.0"));
        for other in ["nightly-680", "", "1.0-rc1", "1.2.3.4.5"] { assert_eq!(version(other), None, "{other}"); }
    }

    #[test]
    fn recomps_with_the_same_name_say_who_made_them() {
        let folder = std::env::temp_dir();
        let path = folder.to_string_lossy();
        let library = serde_json::json!({"installed": {
            "a": {"id": "one", "name": "Kart Recompiled", "path": path}, "b": {"id": "two", "name": "Kart Recompiled", "path": path}}});
        let catalog: Entries = [("one", "ana"), ("two", "bo")].into_iter()
            .map(|(id, author)| (id.to_owned(), serde_json::json!({"id": id, "author": author, "about": {"name": "Kart"}}))).collect();
        let names: Vec<String> = games(&library, &catalog, &folder).into_iter().map(|game| game.name).collect();
        assert_eq!(names, ["Kart (Kart Recompiled) (ana)", "Kart (Kart Recompiled) (bo)"]);
    }
}
