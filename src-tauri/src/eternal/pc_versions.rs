//! Core 4.1.0 (drawing 108, board M41Forge): PC versions of console games. What RecompLauncher's own catalog on this PC
//! offers for games he owns (nothing is asked online, and only RecompLauncher: Hydra, Kryoto and Ascendara stay unread), and
//! opening it on one of them. RecompLauncher checks his game file and sets the version up in its own window; Core never
//! copies, changes or sends the file. What's installed there is in the library already (library/recomp.rs).

use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::io::Read;

/// Text, or nothing when the catalog holds something else there: one odd entry never loses the whole list.
fn text<'de, D: Deserializer<'de>>(from: D) -> Result<String, D::Error> {
    Ok(Value::deserialize(from)?.as_str().map(|text| text.trim().to_owned()).unwrap_or_default())
}
fn about_name<'de, D: Deserializer<'de>>(from: D) -> Result<String, D::Error> {
    Ok(Value::deserialize(from)?["name"].as_str().map(|text| text.trim().to_owned()).unwrap_or_default())
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct App {
    #[serde(deserialize_with = "text")] id: String,
    #[serde(deserialize_with = "text")] name: String,
    #[serde(deserialize_with = "text")] author: String,
    #[serde(deserialize_with = "text")] blurb: String,
    #[serde(deserialize_with = "text")] cover: String,
    #[serde(deserialize_with = "text")] grid: String,
    #[serde(deserialize_with = "about_name")] about: String,
}
#[derive(Deserialize, Default)]
#[serde(default)]
struct Catalog { apps: Vec<App> }

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PcVersion { pub id: String, pub name: String, /** The original game. */ pub game: String, pub author: String, pub about: String, pub cover: Option<String> }

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PcVersions { /** RecompLauncher is on this PC. */ pub launcher: bool, pub versions: Vec<PcVersion> }

/// Letters and digits only, lower case, single spaces: as newgames/rules.ts plainName.
fn plain(text: &str) -> String {
    text.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|part| !part.is_empty()).collect::<Vec<_>>().join(" ")
}

/// An id RecompLauncher's own links take (recomp.rs `link` checks it again).
fn link_id(id: &str) -> bool { !id.is_empty() && id.len() <= 80 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') }

/// The catalog's versions of the games named, and the known ones by id.
fn versions(reader: impl Read, games: &HashSet<String>, ids: &HashSet<String>) -> serde_json::Result<Vec<PcVersion>> {
    let catalog: Catalog = serde_json::from_reader(reader)?;
    let mut out: Vec<PcVersion> = catalog.apps.into_iter().filter(|app| link_id(&app.id))
        .filter(|app| ids.contains(&plain(&app.id)) || ids.contains(&plain(&app.name)) || (!app.about.is_empty() && games.contains(&plain(&app.about))))
        .map(|app| PcVersion { cover: [app.cover, app.grid].into_iter().find(|url| url.starts_with("https://")),
            name: if app.name.is_empty() { app.id.clone() } else { app.name }, id: app.id, game: app.about, author: app.author, about: app.blurb.chars().take(240).collect() })
        .collect();
    out.truncate(120);
    Ok(out)
}

/// `games`: the plain titles of the console games he has, here or on his server. `known`: the versions Core knows itself.
#[tauri::command]
pub async fn pc_versions(games: Vec<String>, known: Vec<String>) -> PcVersions {
    tauri::async_runtime::spawn_blocking(move || {
        let games: HashSet<String> = games.iter().take(20_000).map(|name| plain(name)).filter(|name| name.len() > 2).collect();
        let known: HashSet<String> = known.iter().map(|name| plain(name)).collect();
        read(&games, &known)
    }).await.unwrap_or_default()
}

#[cfg(windows)]
fn read(games: &HashSet<String>, known: &HashSet<String>) -> PcVersions {
    if crate::library::recomp::launcher().is_none() {
        crate::log::info("[core:forge] PC versions: RecompLauncher isn't on this PC, so none can be set up yet");
        return PcVersions::default();
    }
    let found = crate::library::recomp::data_folder().and_then(|data| std::fs::File::open(data.join("cache").join("pc-catalog.json")).ok())
        .map(|file| versions(std::io::BufReader::new(file), games, known));
    let versions = match found {
        Some(Ok(list)) => list,
        Some(Err(_)) => { crate::log::warn("[core:forge] RecompLauncher's catalog couldn't be read; only the versions Core knows are shown"); Vec::new() }
        None => Vec::new(),
    };
    crate::log::info(&format!("[core:forge] PC versions: RecompLauncher is here, {} in its catalog for games he has", versions.len()));
    PcVersions { launcher: true, versions }
}
#[cfg(not(windows))]
fn read(_games: &HashSet<String>, _known: &HashSet<String>) -> PcVersions { PcVersions::default() }

/// Opens RecompLauncher on a version's page, or on its own question about setting it up (`add`), from his press.
#[tauri::command]
pub async fn pc_version_open(app: tauri::AppHandle, id: String, add: bool) -> Result<(), String> {
    if !link_id(&id) { return Err("RecompLauncher has no page for that one".into()); }
    #[cfg(windows)]
    {
        use crate::library::recomp::Ask;
        crate::log::info(&format!("[core:forge] PC versions: RecompLauncher opened on {id} ({})", if add { "add" } else { "about" }));
        return tauri::async_runtime::spawn_blocking(move || crate::launcher::open_recomp_launcher(&app, &id, if add { Ask::Update } else { Ask::Page }))
            .await.map_err(|_| "RecompLauncher didn't open".to_owned())?;
    }
    #[cfg(not(windows))]
    { let _ = (app, add); Err("Needs Windows".into()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_versions_of_games_he_has_and_only_ids_a_link_can_carry() {
        let catalog = br#"{"generated":[1],"apps":[
            {"id":"starship","name":"Starship","about":{"name":"Star Fox 64"},"cover":"javascript:no","grid":"https://example.com/g.jpg","blurb":"A port."},
            {"id":"other","name":"Other","about":{"name":"A Game He Hasn't"}},
            {"id":"bad id","name":"Bad","about":{"name":"Star Fox 64"}},
            {"id":"odd","name":7,"about":"Star Fox 64"},
            {"id":"soh","name":"Ship of Harkinian","about":null},
            {"id":"sf-two","name":"Another","about":{"name":"STAR FOX: 64"},"author":["x"]}]}"#;
        let set = |names: &[&str]| names.iter().map(|name| plain(name)).collect::<HashSet<String>>();
        let found = versions(&catalog[..], &set(&["Star Fox 64"]), &set(&["Ship of Harkinian"])).unwrap();
        assert_eq!(found.iter().map(|version| version.id.as_str()).collect::<Vec<_>>(), ["starship", "soh", "sf-two"]);
        assert_eq!(found[0].cover.as_deref(), Some("https://example.com/g.jpg"));
        assert_eq!(plain("The Legend of Zelda: Majora's Mask"), "the legend of zelda majora s mask");
        assert!(versions(&b"{\"apps\":["[..], &HashSet::new(), &HashSet::new()).is_err());
    }
}
