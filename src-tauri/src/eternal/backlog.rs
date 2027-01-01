//! Core 4.1.0 (drawings 114 to 116): the backlog's one file, his journal notes included. It lives in Core's own folder on this
//! PC (never OneDrive: core_folders picks a root outside it), goes into each settings restore point, and comes back from one
//! only when this PC has none. The front end owns what's in it (src/eternal/backlog/rules.ts); this keeps it safe: a save
//! goes through a temporary file, the copy before it stays beside it, and a file that can't be read is never written over.
//! Nothing of what it holds is ever logged.

use std::io::BufRead;
use std::path::{Path, PathBuf};

const FILE: &str = "backlog.json";
const BEFORE: &str = "backlog.before.json";
const MAX: usize = 32 * 1024 * 1024;

fn folder() -> Option<PathBuf> { super::core_folders::root().map(|root| root.join("backlog")) }

fn is_backlog(text: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(text).ok().is_some_and(|value| value["version"].is_u64() && value["entries"].is_object())
}

/// The saved backlog, or None on a PC that has none yet. A broken file falls back to the copy before it; with neither
/// readable this is an error, and the front end then saves nothing over them.
fn read_from(dir: &Path) -> Result<Option<String>, String> {
    let mut there = false;
    for name in [FILE, BEFORE] {
        match std::fs::read_to_string(dir.join(name)) {
            Ok(text) if is_backlog(&text) => return Ok(Some(text)),
            Ok(_) => there = true,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => there = true,
        }
    }
    if there { Err("The backlog's file couldn't be read".into()) } else { Ok(None) }
}

fn write_to(dir: &Path, text: &str) -> Result<(), String> {
    if text.len() > MAX || !is_backlog(text) { return Err("That isn't a backlog".into()); }
    let path = dir.join(FILE);
    // Only a good copy becomes the one before: a broken file never pushes the last good one out.
    if std::fs::read_to_string(&path).is_ok_and(|now| is_backlog(&now)) {
        super::safe_files::copy_replace(&path, &dir.join(BEFORE)).map_err(|_| "The backlog couldn't be saved".to_owned())?;
    }
    super::safe_files::write_replace(&path, text.as_bytes()).map_err(|_| "The backlog couldn't be saved".to_owned())
}

/// Into a restore point, beside the settings (backup.rs).
pub fn copy_into(point_dir: &Path) {
    let Some(dir) = folder() else { return };
    if let Ok(Some(text)) = read_from(&dir) { let _ = super::safe_files::write_replace(&point_dir.join(FILE), text.as_bytes()); }
}

/// Nothing of his in it yet: Core itself writes one on a fresh PC before he gets to a restore point.
fn is_bare(text: &str) -> bool {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(text) else { return false };
    ["entries", "finishes", "notes", "goals"].iter().all(|part| match &value[*part] {
        serde_json::Value::Object(map) => map.is_empty(), serde_json::Value::Array(list) => list.is_empty(), other => other.is_null() })
}

/// From a restore point, only when this PC has no backlog of its own: newer notes are never replaced by older ones. A file
/// that can't be read is put beside it, never thrown away.
pub fn restore_from(point_dir: &Path) {
    let Some(dir) = folder() else { return };
    if restore_between(point_dir, &dir) { crate::log::info("[core:backlog] brought back from a restore point"); }
}

fn restore_between(point_dir: &Path, dir: &Path) -> bool {
    let Some(text) = std::fs::read_to_string(point_dir.join(FILE)).ok().filter(|text| is_backlog(text)) else { return false };
    match read_from(dir) {
        Ok(Some(own)) if !is_bare(&own) => return false,
        Ok(_) => {}
        Err(_) => for name in [FILE, BEFORE] {
            let path = dir.join(name);
            if path.exists() && std::fs::rename(&path, dir.join(format!("{name}.unread"))).is_err() { return false; }
        },
    }
    write_to(dir, &text).is_ok()
}

#[derive(serde::Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlayedDay { pub day: String, pub minutes: f64, /** When he first and last began that day. */ pub first: Option<i64>, pub last: Option<i64>,
    /** The achievements unlocked that day, in order: where he was. */ pub achievements: Vec<String> }

/// The days one game was played, from the dated log's months, oldest first.
fn days_in(log: &Path, game_id: &str) -> Vec<PlayedDay> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(log).into_iter().flatten().flatten().map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "jsonl")).collect();
    files.sort();
    // The id as the log's lines write it, quotes and escapes included.
    let Ok(needle) = serde_json::to_string(game_id) else { return Vec::new() };
    let mut days: std::collections::BTreeMap<String, PlayedDay> = Default::default();
    for path in files {
        let Ok(file) = std::fs::File::open(path) else { continue };
        for line in std::io::BufReader::new(file).lines().map_while(Result::ok) {
            // Most lines are songs and other games: read only the ones that name this game.
            if !line.contains(&needle) { continue; }
            let Ok(entry) = serde_json::from_str::<super::dated_log::Entry>(&line) else { continue };
            if !matches!(entry.kind.as_str(), "game" | "achievement") || entry.id.as_deref() != Some(game_id) { continue; }
            let day = days.entry(entry.day.clone()).or_insert_with(|| PlayedDay { day: entry.day, minutes: 0.0, first: None, last: None, achievements: Vec::new() });
            if entry.kind == "achievement" { if day.achievements.len() < 40 { day.achievements.push(entry.name); } continue; }
            day.minutes += entry.minutes.unwrap_or(0.0).max(0.0);
            if let Some(at) = entry.at {
                day.first = Some(day.first.map_or(at, |first| first.min(at)));
                day.last = Some(day.last.map_or(at, |last| last.max(at)));
            }
        }
    }
    days.into_values().filter(|day| day.minutes > 0.0 || !day.achievements.is_empty()).collect()
}

#[tauri::command]
pub async fn backlog_load() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| read_from(&folder().ok_or("Core's folder couldn't be found")?)).await.map_err(|_| "The backlog's file couldn't be read".to_owned())?
}

#[tauri::command]
pub async fn backlog_save(text: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || write_to(&folder().ok_or("Core's folder couldn't be found")?, &text)).await.map_err(|_| "The backlog couldn't be saved".to_owned())?
}

#[tauri::command]
pub async fn journal_days(game_id: String) -> Vec<PlayedDay> {
    tauri::async_runtime::spawn_blocking(move || super::core_folders::root().map(|root| days_in(&root.join("dated-log"), &game_id)).unwrap_or_default()).await.unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Temp(PathBuf);
    impl Drop for Temp { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); } }
    fn temp(name: &str) -> Temp {
        let dir = std::env::temp_dir().join(format!("core-backlog-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Temp(dir)
    }
    const ONE: &str = r#"{"version":1,"entries":{}}"#;
    const TWO: &str = r#"{"version":1,"entries":{"game:a":{}}}"#;

    #[test]
    fn a_broken_file_falls_back_and_is_never_taken_for_none() {
        let dir = temp("read");
        assert_eq!(read_from(&dir.0), Ok(None));
        write_to(&dir.0, ONE).unwrap();
        write_to(&dir.0, TWO).unwrap();
        assert_eq!(read_from(&dir.0), Ok(Some(TWO.into())));
        std::fs::write(dir.0.join(FILE), "{\"version\":1,\"ent").unwrap();
        assert_eq!(read_from(&dir.0), Ok(Some(ONE.into())), "the copy before it");
        // A save over the broken file keeps the last good copy, not the broken one.
        write_to(&dir.0, TWO).unwrap();
        assert_eq!(std::fs::read_to_string(dir.0.join(BEFORE)).unwrap(), ONE);
        std::fs::write(dir.0.join(FILE), "").unwrap();
        std::fs::write(dir.0.join(BEFORE), "x").unwrap();
        assert!(read_from(&dir.0).is_err());
        assert!(write_to(&dir.0, "[]").is_err());
    }

    #[test]
    fn a_restore_point_never_replaces_what_is_there() {
        let (point, dir) = (temp("point"), temp("own"));
        std::fs::write(point.0.join(FILE), TWO).unwrap();
        assert!(restore_between(&point.0, &dir.0));
        const OWN: &str = r#"{"version":1,"entries":{},"notes":[{"text":"his"}]}"#;
        write_to(&dir.0, OWN).unwrap();
        assert!(!restore_between(&point.0, &dir.0));
        assert_eq!(read_from(&dir.0), Ok(Some(OWN.into())));
    }

    #[test]
    fn an_empty_or_unreadable_one_gives_way_to_a_restore_point() {
        let (point, dir) = (temp("point2"), temp("own2"));
        std::fs::write(point.0.join(FILE), TWO).unwrap();
        write_to(&dir.0, r#"{"version":1,"entries":{},"finishes":[],"goals":{},"asked":["game:a"],"notes":[]}"#).unwrap();
        assert!(restore_between(&point.0, &dir.0), "nothing of his was in it");
        assert_eq!(read_from(&dir.0), Ok(Some(TWO.into())));
        for name in [FILE, BEFORE] { std::fs::write(dir.0.join(name), "cut sh").unwrap(); }
        assert!(restore_between(&point.0, &dir.0));
        assert_eq!(read_from(&dir.0), Ok(Some(TWO.into())));
        assert_eq!(std::fs::read_to_string(dir.0.join("backlog.json.unread")).unwrap(), "cut sh", "kept beside it");
    }

    #[test]
    fn a_games_days_add_up_across_months() {
        let dir = temp("days");
        let line = |kind: &str, day: &str, at: i64, minutes: f64, id: &str| format!("{{\"kind\":\"{kind}\",\"day\":\"{day}\",\"at\":{at},\"minutes\":{minutes},\"name\":\"n\",\"detail\":null,\"source\":null,\"id\":\"{id}\"}}\n");
        std::fs::write(dir.0.join("2027-01.jsonl"), line("game", "2027-01-02", 50, 30.0, "a") + &line("game", "2027-01-02", 90, 15.0, "a") + &line("game", "2027-01-02", 95, 15.0, "b")
            + &line("achievement", "2027-01-02", 95, 1.0, "a") + "not a line\n").unwrap();
        std::fs::write(dir.0.join("2026-12.jsonl"), line("game", "2026-12-30", 10, 50.0, "a")).unwrap();
        assert_eq!(days_in(&dir.0, "a"), vec![
            PlayedDay { day: "2026-12-30".into(), minutes: 50.0, first: Some(10), last: Some(10), achievements: vec![] },
            PlayedDay { day: "2027-01-02".into(), minutes: 45.0, first: Some(50), last: Some(90), achievements: vec!["n".into()] }]);
        assert!(days_in(&dir.0.join("none"), "a").is_empty());
    }
}
