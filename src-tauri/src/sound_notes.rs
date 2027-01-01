// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! The level every sound had before a helper of launch_audio.rs lowered it, written down first. Windows keeps a lowered
//! level even when the program or the PC is closed: if the helper can't put it back (the power goes, or the headphones
//! are taken off in that moment), Aster does from this note as soon as that sound is there again.
use std::{collections::BTreeMap, fs, io::Write, path::{Path, PathBuf}, sync::{atomic::{AtomicBool, Ordering}, Mutex}, time::Duration};

struct Note { key: String, levels: Vec<f32>, down: u32 }

/// This helper's own.
static MINE: Mutex<Vec<Note>> = Mutex::new(Vec::new());
/// Whether notes may be waiting: at the start, and after every helper.
static LOOK: AtomicBool = AtomicBool::new(true);
/// A program that never comes back is forgotten.
const KEPT: Duration = Duration::from_secs(90 * 24 * 60 * 60);

fn folder() -> Option<PathBuf> { Some(PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("Aster").join("sound-levels")) }

fn own_file() -> Option<PathBuf> {
    let pid = std::process::id();
    Some(folder()?.join(format!("{pid}-{}.txt", crate::launch_curtain::live_process_creation(pid)?)))
}

fn text<'a>(notes: impl Iterator<Item = (&'a String, &'a Vec<f32>)>) -> String {
    notes.map(|(key, levels)| format!("{}\t{key}\n", levels.iter().map(f32::to_string).collect::<Vec<_>>().join(","))).collect()
}

fn read(text: &str) -> BTreeMap<String, Vec<f32>> {
    text.lines().filter_map(|line| {
        let (levels, key) = line.split_once('\t')?;
        let levels: Vec<f32> = levels.split(',').map(|level| level.parse().ok()).collect::<Option<_>>()?;
        (!key.is_empty() && (1..=32).contains(&levels.len()) && levels.iter().all(|level| (0.0..=1.0).contains(level)))
            .then(|| (key.to_owned(), levels))
    }).collect()
}

/// On the drive before the level changes: a note still in memory would go with the power too.
fn write(path: &Path, text: &str) {
    if text.is_empty() { let _ = fs::remove_file(path); return; }
    let _ = path.parent().map(fs::create_dir_all);
    // Beside it first: emptying the note to write it again could lose it.
    let beside = path.with_extension("tmp");
    let _ = fs::File::create(&beside).and_then(|mut file| { file.write_all(text.as_bytes())?; file.sync_all() }).and_then(|()| fs::rename(&beside, path));
}

fn save(notes: &[Note]) {
    if let Some(path) = own_file() { write(&path, &text(notes.iter().map(|note| (&note.key, &note.levels)))); }
}

/// This sound is about to go down from `levels`.
pub(crate) fn take(key: &str, levels: &[f32]) {
    let mut notes = MINE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(note) = notes.iter_mut().find(|note| note.key == key) {
        note.down += 1;
        if note.down > 1 || note.levels == levels { return; }
        note.levels = levels.to_vec();
    } else { notes.push(Note { key: key.to_owned(), levels: levels.to_vec(), down: 1 }); }
    save(&notes);
}

/// The level this helper itself noted: headphones taken off and put on again come back as low as they were.
pub(crate) fn mine(key: &str) -> Option<Vec<f32>> {
    MINE.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|note| note.key == key).map(|note| note.levels.clone())
}

/// It is back. The note stays until the helper ends: a level that is already right is left as it is.
pub(crate) fn back(key: &str) {
    if let Some(note) = MINE.lock().unwrap_or_else(|e| e.into_inner()).iter_mut().find(|note| note.key == key) { note.down = note.down.saturating_sub(1); }
}

/// The helper ends: only what could not be put back stays written.
pub(crate) fn finish() {
    let mut notes = MINE.lock().unwrap_or_else(|e| e.into_inner());
    let any = !notes.is_empty();
    notes.retain(|note| note.down > 0);
    if any { save(&notes); }
}

/// Aster itself only puts levels back: the notes it read are the ones to keep.
pub(crate) fn forget() {
    let mut notes = MINE.lock().unwrap_or_else(|e| e.into_inner());
    if !notes.is_empty() { notes.clear(); save(&notes); }
}

/// A level Aster lowered is the one written down, times the same number on every channel.
pub(crate) fn lowered_from(noted: &[f32], now: &[f32]) -> bool {
    if noted.len() != now.len() || noted.iter().zip(now).any(|(was, is)| *was == 0. && *is != 0.) { return false; }
    let mut parts = noted.iter().zip(now).filter(|(was, _)| **was > 0.).map(|(was, is)| is / was);
    let Some(first) = parts.next() else { return false };
    first > 0. && first < 0.999 && parts.all(|part| (part - first).abs() <= first * 0.01)
}

pub(crate) fn look_again() { LOOK.store(true, Ordering::Release); }
pub(crate) fn may_wait() -> bool { LOOK.load(Ordering::Acquire) }
pub(crate) fn nothing_waits() { LOOK.store(false, Ordering::Release); }

/// The notes of helpers that ended without putting everything back, and whether another is still at work.
pub(crate) fn left() -> (BTreeMap<String, Vec<f32>>, bool) {
    let (mut found, mut busy) = (BTreeMap::new(), false);
    for path in files() {
        if at_work(&path) { busy = true; continue; }
        let old = fs::metadata(&path).and_then(|meta| meta.modified()).ok().and_then(|at| at.elapsed().ok()).is_some_and(|age| age > KEPT);
        let notes = if old { BTreeMap::new() } else { fs::read_to_string(&path).map(|text| read(&text)).unwrap_or_default() };
        if notes.is_empty() { let _ = fs::remove_file(&path); }
        found.extend(notes);
    }
    (found, busy)
}

/// These sounds have their level again.
pub(crate) fn settled(keys: &[String]) {
    if keys.is_empty() { return; }
    for path in files().into_iter().filter(|path| !at_work(path)) {
        let Ok(was) = fs::read_to_string(&path) else { continue };
        let notes: BTreeMap<_, _> = read(&was).into_iter().filter(|(key, _)| !keys.contains(key)).collect();
        write(&path, &text(notes.iter()));
    }
}

fn files() -> Vec<PathBuf> {
    folder().and_then(|dir| fs::read_dir(dir).ok()).into_iter().flatten().flatten().map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|kind| kind == "txt")).collect()
}

/// The helper that wrote it is still running.
fn at_work(path: &Path) -> bool {
    path.file_stem().and_then(|name| name.to_str()).and_then(|name| name.split_once('-'))
        .and_then(|(pid, birth)| Some((pid.parse().ok()?, birth.parse::<u64>().ok()?)))
        .is_some_and(|(pid, birth)| crate::launch_curtain::live_process_creation(pid) == Some(birth))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_note_is_read_back_as_it_was_written() {
        let notes = BTreeMap::from([("{0.0.0}|\\Device\\game.exe%b{0}".to_owned(), vec![0.8, 0.6, 0.]), ("b".to_owned(), vec![1.])]);
        assert_eq!(read(&text(notes.iter())), notes);
        for broken in ["", "1", "1,x\tkey", "2\tkey", "1\t", "NaN\tkey"] { assert!(read(broken).is_empty(), "{broken}"); }
    }

    #[test]
    fn only_a_level_lowered_as_a_whole_is_put_back() {
        let was = [0.8, 0.6, 0., 1.];
        for gain in [0.35, 0.001, 0.72] { assert!(lowered_from(&was, &was.map(|level| level * gain)), "{gain}"); }
        assert!(!lowered_from(&was, &was), "it is right already");
        assert!(!lowered_from(&was, &[0.8, 0.3, 0., 1.]), "somebody moved one channel");
        assert!(!lowered_from(&was, &[0.4, 0.3, 0.1, 0.5]) && !lowered_from(&was, &[0.4, 0.3]) && !lowered_from(&[0.], &[0.]));
    }
}
