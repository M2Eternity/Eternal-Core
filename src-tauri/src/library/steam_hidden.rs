// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! The games the player hid in Steam («Manage → Hide this game»), so they stay out of Aster too.
//!
//! Steam keeps its collections in `userdata/<account>/config/cloudstorage/cloud-storage-namespace-1.json`:
//! a list of `[key, entry]` pairs, where `user-collections.hidden` holds the hidden app ids as JSON text.
//! Changes Steam has not sent to its cloud yet are in `cloud-storage-namespace-1.modified.json`, whose
//! entries win. Aster only reads them.
use std::collections::HashSet;
use std::path::Path;

use serde_json::Value;

use crate::model::Game;
use crate::store::{Cache, Settings, UserData};

const KEY: &str = "user-collections.hidden";
const FILES: [&str; 2] = ["cloud-storage-namespace-1.json", "cloud-storage-namespace-1.modified.json"];

/// On until the player turns it off in Settings → Library.
fn enabled(settings: &Settings) -> bool {
    settings.aster.as_ref().and_then(|prefs| prefs.get("steamHiddenGames")).and_then(Value::as_bool).unwrap_or(true)
}

/// Whose list it is, and the app ids in it: None when Steam's files can't be read.
pub(crate) struct Reading { account: u32, hidden: Option<HashSet<u32>> }

/// The games hidden in Steam by the linked player, or by whoever uses Steam here.
pub(crate) fn read(linked: Option<u64>) -> Option<Reading> {
    let (account, folder) = super::steam::cloud_storage(linked)?;
    Some(Reading { account, hidden: folder.and_then(|folder| read_folder(&folder)) })
}

fn read_folder(folder: &Path) -> Option<HashSet<u32>> {
    let mut read_any = false;
    let mut hidden = HashSet::new();
    for file in FILES {
        let text = match std::fs::read_to_string(folder.join(file)) {
            Ok(text) => text,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(_) => return None,
        };
        // Steam may be halfway through writing it.
        let entries = serde_json::from_str::<Vec<Value>>(&text).ok()?;
        read_any = true;
        if let Some(entry) = entries.iter().filter(|pair| pair[0] == KEY).map(|pair| &pair[1]).next_back() {
            hidden = apps(entry)?;
        }
    }
    read_any.then_some(hidden)
}

/// Added and not removed again. A deleted collection holds nothing; one that can't be read is None.
fn apps(entry: &Value) -> Option<HashSet<u32>> {
    if entry["is_deleted"] == true { return Some(HashSet::new()); }
    let collection: Value = serde_json::from_str(entry["value"].as_str()?).ok()?;
    let ids = |field: &str| -> HashSet<u32> {
        collection[field].as_array().into_iter().flatten()
            .filter_map(|id| u32::try_from(id.as_u64()?).ok()).collect()
    };
    let removed = ids("removed");
    Some(ids("added").into_iter().filter(|id| !removed.contains(id)).collect())
}

/// Saves a fresh list; one that can't be read leaves the last known one, if it is the same player's. A game shown
/// again in Steam also forgets that the player had shown it in Aster, so hiding it in Steam later works again:
/// never because another player's list came in its place. True when something changed.
pub(crate) fn remember(cache: &mut Cache, user: &mut UserData, reading: Option<Reading>) -> bool {
    let Some(Reading { account, hidden }) = reading else { return false };
    let same = cache.steam_hidden_account == Some(account);
    let fresh = match hidden {
        Some(hidden) => hidden,
        None if same => return false,
        None => HashSet::new(),
    };
    let mut list: Vec<u32> = fresh.iter().copied().collect();
    list.sort_unstable();
    if same && cache.steam_hidden == list { return false; }
    for id in cache.steam_hidden.iter().filter(|id| same && !fresh.contains(id)) {
        if let Some(meta) = user.meta.get_mut(&format!("steam:{id}")) { meta.steam_hidden_shown = false; }
    }
    cache.steam_hidden_account = Some(account);
    crate::log::info(&format!("steam hidden games: {}", list.len()));
    cache.steam_hidden = list;
    true
}

/// The library ids Steam's choice hides now: not those the player has shown again in Aster.
pub(crate) fn ids(user: &UserData, cache: &Cache) -> HashSet<String> {
    if !enabled(&user.settings) { return HashSet::new(); }
    cache.steam_hidden.iter().map(|id| format!("steam:{id}"))
        .filter(|id| !user.meta.get(id).is_some_and(|meta| meta.steam_hidden_shown)).collect()
}

pub(crate) fn apply(games: &mut [Game], user: &UserData, cache: &Cache) {
    let hidden = ids(user, cache);
    if hidden.is_empty() { return; }
    for game in games.iter_mut().filter(|game| hidden.contains(&game.id)) { game.hidden = true; }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Launch;

    struct Temp(std::path::PathBuf);
    impl Drop for Temp { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); } }

    fn temp(name: &str) -> Temp {
        let dir = std::env::temp_dir().join(format!("aster-steam-hidden-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        Temp(dir)
    }

    fn namespace(collection: &str) -> String {
        serde_json::json!([
            ["showcases.1", {"key": "showcases.1", "timestamp": 1, "value": "{}"}],
            [KEY, {"key": KEY, "timestamp": 2, "value": collection, "version": "7"}],
        ]).to_string()
    }

    #[test]
    fn reads_the_hidden_collection_and_the_changes_not_sent_yet() {
        let dir = temp("read");
        assert_eq!(read_folder(&dir.0), None);
        std::fs::write(dir.0.join(FILES[0]), namespace(r#"{"id":"hidden","added":[10,20,30],"removed":[20]}"#)).unwrap();
        assert_eq!(read_folder(&dir.0), Some([10, 30].into()));
        std::fs::write(dir.0.join(FILES[1]), namespace(r#"{"id":"hidden","added":[10,40],"removed":[]}"#)).unwrap();
        assert_eq!(read_folder(&dir.0), Some([10, 40].into()));
        // Pending changes to something else leave the hidden games as they are.
        std::fs::write(dir.0.join(FILES[1]), "[]").unwrap();
        assert_eq!(read_folder(&dir.0), Some([10, 30].into()));
        std::fs::write(dir.0.join(FILES[1]), serde_json::json!([[KEY, {"is_deleted": true}]]).to_string()).unwrap();
        assert_eq!(read_folder(&dir.0), Some(HashSet::new()));
        // Half written: not an empty list.
        std::fs::write(dir.0.join(FILES[1]), "[[\"user-coll").unwrap();
        assert_eq!(read_folder(&dir.0), None);
    }

    #[test]
    fn the_choice_made_in_aster_wins_until_steam_shows_the_game_again() {
        let mut games = vec![
            Game::new("steam", "10", "Hidden", Launch::Uri { uri: String::new() }),
            Game::new("steam", "20", "Shown", Launch::Uri { uri: String::new() }),
        ];
        let hidden = |games: &mut Vec<Game>, user: &UserData, cache: &Cache| {
            games.iter_mut().for_each(|game| game.hidden = false);
            apply(games, user, cache);
            games.iter().map(|game| game.hidden).collect::<Vec<_>>()
        };
        let (mut cache, mut user) = (Cache::default(), UserData::default());
        let of = |account: u32, hidden: Option<Vec<u32>>| Some(Reading { account, hidden: hidden.map(|ids| ids.into_iter().collect()) });
        assert!(remember(&mut cache, &mut user, of(1, Some(vec![10]))));
        assert!(!remember(&mut cache, &mut user, of(1, Some(vec![10]))));
        assert_eq!(hidden(&mut games, &user, &cache), [true, false]);
        // Unreadable files change nothing.
        assert!(!remember(&mut cache, &mut user, None) && !remember(&mut cache, &mut user, of(1, None)));
        assert_eq!(hidden(&mut games, &user, &cache), [true, false]);
        user.meta.entry("steam:10".into()).or_default().steam_hidden_shown = true;
        assert_eq!(hidden(&mut games, &user, &cache), [false, false]);
        // Another player: neither the first one's list nor the loss of what the first one chose.
        assert!(remember(&mut cache, &mut user, of(2, None)) && cache.steam_hidden.is_empty());
        remember(&mut cache, &mut user, of(2, Some(vec![20])));
        assert_eq!(hidden(&mut games, &user, &cache), [false, true]);
        remember(&mut cache, &mut user, of(1, Some(vec![10])));
        assert_eq!(hidden(&mut games, &user, &cache), [false, false]);
        remember(&mut cache, &mut user, of(1, Some(Vec::new())));
        remember(&mut cache, &mut user, of(1, Some(vec![10])));
        assert_eq!(hidden(&mut games, &user, &cache), [true, false]);
        user.settings.aster = Some(serde_json::json!({"steamHiddenGames": false}));
        assert_eq!(hidden(&mut games, &user, &cache), [false, false]);
    }
}
