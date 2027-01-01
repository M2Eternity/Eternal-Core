// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! The ear that knows names. The first one writes what it heard; the names of this PC, and of the best known musicians,
//! that sound like it are given to this one, which listens again: «Depash Nod» becomes «Depeche Mode». It is loaded when
//! somebody calls and freed when the conversation is over; without it the first ear is still enough.
use super::sound::{as_english, from_start, inside, sounds, Language, Name};
use super::understand::plain;
use super::voice::{to_wav, Door, Engine};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};

/// Musicians known in more than one country, from Wikidata, whose data belongs to everybody.
const MUSICIANS: &str = include_str!("musicians.txt");
/// How many names it is given at most from this PC, and from everybody's.
const OWN: usize = 8;
const OTHERS: usize = 6;
/// Past this it is the first ear's sentence that counts.
const LONGEST: Duration = Duration::from_millis(2500);

#[derive(Default)]
struct State { turn: u64, loading: bool, engine: Option<Engine> }

pub struct Sharp { folder: PathBuf, language: Language, state: Arc<Mutex<State>> }

fn hold(state: &Mutex<State>) -> MutexGuard<'_, State> { state.lock().unwrap_or_else(|error| error.into_inner()) }

fn musicians(language: Language) -> &'static [Name] {
    static ALL: OnceLock<Vec<Name>> = OnceLock::new();
    ALL.get_or_init(|| MUSICIANS.lines().filter(|name| !name.is_empty()).map(|name| Name::new(name, language, |text| plain(text, language))).collect())
}

/// How far a name is from the nearest place of the sentence it sounds like; long names are trusted a little more.
fn far(name: &Name, heard: &[Vec<char>]) -> f32 {
    let near = name.ways.iter().filter(|way| way.len() > 2).flat_map(|way| heard.iter().map(move |heard| inside(way, heard))).fold(9.0f32, f32::min);
    near - name.ways.first().map_or(0.0, |way| (way.len() as f32 * 0.008).min(0.12))
}

/// The names that sound most like a part of the sentence, the nearest first.
fn likely<'a>(words: &[String], names: impl Iterator<Item = &'a Name>, most: usize, language: Language) -> Vec<&'a str> {
    let said: Vec<String> = words.iter().flat_map(|word| plain(word, language)).collect();
    let heard: Vec<Vec<char>> = [sounds(&said, language), as_english(&said, language)].into_iter().filter(|heard| heard.len() > 1).collect();
    if heard.is_empty() { return vec![]; }
    let mut near: Vec<(f32, &str)> = names.map(|name| (far(name, &heard), name.name.as_str())).filter(|(far, _)| *far < 0.6).collect();
    near.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut known = HashSet::new();
    near.into_iter().map(|(_, name)| name).filter(|name| known.insert(*name)).take(most).collect()
}

/// Two writings of the same sound: a sentence made up from the suggested names is not one.
fn same(first: &[String], other: &[String], language: Language) -> bool {
    let sound = |words: &[String]| sounds(&words.iter().flat_map(|word| plain(word, language)).collect::<Vec<_>>(), language);
    let (a, b) = (sound(first), sound(other));
    !a.is_empty() && !b.is_empty() && from_start(&a, &b)[b.len()] / a.len().max(b.len()) as f32 <= 0.55
}

impl Sharp {
    pub fn new(folder: &Path, language: Language) -> Self { Self { folder: folder.to_owned(), language, state: Arc::default() } }

    /// Loaded on the graphics card while the person is still speaking.
    pub fn warm(&self) {
        let mut state = hold(&self.state);
        if state.loading || state.engine.is_some() { return; }
        let program = self.folder.join("voice-engine").join("crispasr.exe");
        let model = self.folder.join("ear-names.gguf");
        if !program.is_file() || !model.is_file() { return; }
        state.turn += 1;
        state.loading = true;
        let (mine, all, language) = (state.turn, self.state.clone(), self.language);
        drop(state);
        std::thread::spawn(move || {
            musicians(language);
            let engine = Engine::open("the ear for names", &program, |command, port| {
                command.args(["--server", "--host", "127.0.0.1", "--port"]).arg(port.to_string()).args(["--no-warmup", "--backend", "qwen3", "-m"]).arg(&model)
                    .args(["-l", language.id(), "-t", "6"]);
            }, &|| hold(&all).turn != mine);
            let mut state = hold(&all);
            if state.turn != mine { return; }
            state.loading = false;
            match engine { Ok(engine) => state.engine = Some(engine), Err(why) => super::ear::trouble("names", &why) }
        });
    }

    pub fn rest(&self) {
        let mut state = hold(&self.state);
        state.turn += 1;
        state.loading = false;
        let old = state.engine.take();
        drop(state);
        drop(old);
    }

    /// The way in, once it is loaded; it is waited for only until `end`.
    fn door(&self, end: Instant) -> Option<Door> {
        loop {
            {
                let state = hold(&self.state);
                if let Some(engine) = &state.engine { return Some(engine.door()); }
                if !state.loading { return None; }
            }
            if Instant::now() >= end { return None; }
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    fn ask(&self, door: Door, wav: &[u8], names: &[&str], end: Instant) -> Option<Vec<String>> {
        const EDGE: &str = "aster-5d20be";
        let field = |name: &str, value: &str| format!("--{EDGE}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n");
        let head = [field("language", self.language.id()), field("response_format", "json"), field("context", &names.join(", "))].concat()
            + &format!("--{EDGE}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.wav\"\r\nContent-Type: audio/wav\r\n\r\n");
        let body = [head.as_bytes(), wav, format!("\r\n--{EDGE}--\r\n").as_bytes()].concat();
        let left = end.saturating_duration_since(Instant::now());
        if left < Duration::from_millis(80) { return None; }
        let answer = match door.send("POST /inference", &format!("multipart/form-data; boundary={EDGE}"), &body, left) {
            Ok(answer) => answer,
            // Slower than the person would wait, or gone: this time the first ear is enough.
            Err(why) => { super::ear::trouble("names", &why); return None; }
        };
        let text = serde_json::from_slice::<serde_json::Value>(&answer).ok()?["text"].as_str()?.to_owned();
        let words: Vec<String> = text.split_whitespace().filter(|word| word.chars().any(char::is_alphanumeric)).map(str::to_owned).collect();
        (!words.is_empty()).then_some(words)
    }

    /// The sentence heard again, and whether one of the names it was given is in it. `first`: what the first ear wrote;
    /// `own`: the names of this PC; `world`: musicians too.
    pub fn words(&self, samples: &[f32], first: &[String], own: &[&[Name]], world: bool) -> Option<(Vec<String>, bool)> {
        if first.is_empty() { return None; }
        let end = Instant::now() + LONGEST;
        let door = self.door(end)?;
        let suggested = |words: &[String]| {
            let mut names = likely(words, own.iter().copied().flatten(), OWN, self.language);
            if world { names.extend(likely(words, musicians(self.language).iter(), OTHERS, self.language)); }
            names
        };
        let mut quiet = vec![0.0; 4800];
        quiet.extend_from_slice(samples);
        quiet.resize(quiet.len() + 4800, 0.0);
        let wav = to_wav(&quiet, super::engines::RATE);
        let names = suggested(first);
        let words = self.ask(door, &wav, &names, end)?;
        // Written better, it may sound like other names than before: then it hears it once more with those.
        let more: Vec<&str> = suggested(&words).into_iter().filter(|name| !names.contains(name)).collect();
        let better = if more.len() > 2 { self.ask(door, &wav, &more.iter().chain(&names).copied().take(OWN + OTHERS).collect::<Vec<_>>(), end) } else { None };
        [better, Some(words)].into_iter().flatten().find(|words| same(first, words, self.language))
            .map(|words| { let named = names.iter().chain(&more).any(|name| has(&words, name, self.language)); (words, named) })
    }
}

/// A whole name is in the sentence, written as it is. A short word alone says nothing: «AK» is in too many mistakes.
fn has(words: &[String], name: &str, language: Language) -> bool {
    let bare = |text: &str| format!(" {} ", plain(text, language).join(" "));
    let wanted = bare(name);
    (wanted.trim().contains(' ') || wanted.trim().chars().count() >= 6) && bare(&words.join(" ")).contains(&wanted)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(text: &str) -> Vec<String> { text.split(' ').map(str::to_owned).collect() }

    #[test]
    fn a_name_written_badly_is_suggested() {
        for (said, name) in [("Riproduci i Depash Mod da Spotify", "Depeche Mode"), ("Metti due ore o indraghi s", "The War on Drugs")] {
            assert!(likely(&words(said), musicians(Language::Italian).iter(), 14, Language::Italian).contains(&name), "{said}");
        }
    }

    #[test]
    fn a_given_name_counts_only_whole() {
        assert!(has(&words("Chi sono i Depeche Mode?"), "Depeche Mode", Language::Italian));
        assert!(!has(&words("Chi è Oliviero Tuscani?"), "Sarah Toscano", Language::Italian));
        assert!(!has(&words("Chi è Roberto Musella?"), "Muse", Language::Italian));
        assert!(!has(&words("Khea Margerita Ak"), "AK", Language::Italian));
    }

    #[test]
    fn a_sentence_of_suggested_names_is_not_what_was_said() {
        assert!(same(&words("Riproduci i Depash Mod"), &words("Riproduci i Depeche Mode."), Language::Italian));
        assert!(!same(&words("Alza il volume"), &words("Depeche Mode, Radiohead, Muse"), Language::Italian));
    }
}
