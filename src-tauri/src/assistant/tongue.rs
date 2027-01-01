// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! What a language has of its own, read from its words.txt: the words that say little, the endings, the sounds.
//! Italian and English were written first and keep theirs in the code that uses them.
use super::{numbers::cardinal, sound::Language, understand::plain};
use std::collections::HashMap;
use std::sync::OnceLock;

#[derive(Default)]
pub struct Tongue {
    /// Words that only fill a command, and those that do not change a question.
    pub fill: Vec<&'static str>, pub soft: Vec<&'static str>,
    pub polite: Vec<Vec<&'static str>>,
    /// How the words that mean to listen begin.
    pub listen: Vec<&'static str>,
    /// How «+», «×», «÷», «%» and «: » are said.
    pub signs: Vec<&'static str>,
    /// Endings taken off to find a root, the longest first.
    pub ends: Vec<&'static str>,
    letters: HashMap<char, &'static str>,
    /// From the spelling of this language to the one an Italian would use for the same sound. `^` and `$`: the edges of the word.
    heard: Vec<(&'static str, String)>,
    /// What the voice reads in place of what is written.
    pub say: Vec<(&'static str, &'static str)>,
    /// Words that say nothing to a search.
    pub skip: Vec<&'static str>,
    pub unknown: Vec<&'static str>,
}

/// None for Italian and English.
pub fn of(language: Language) -> Option<&'static Tongue> {
    static ALL: [OnceLock<Tongue>; 4] = [const { OnceLock::new() }; 4];
    let (at, text) = match language {
        Language::Italian | Language::English => return None,
        Language::French => (0, include_str!("fr/words.txt")),
        Language::German => (1, include_str!("de/words.txt")),
        Language::Spanish => (2, include_str!("es/words.txt")),
        Language::Portuguese => (3, include_str!("pt/words.txt")),
    };
    Some(ALL[at].get_or_init(|| read(text)))
}

fn read(text: &'static str) -> Tongue {
    let mut it = Tongue::default();
    for line in text.lines().map(str::trim).filter(|line| !line.is_empty() && !line.starts_with('#')) {
        let Some((key, value)) = line.split_once('=') else { continue };
        let words = || value.split_whitespace();
        let pieces = || value.split('|').map(str::trim).filter(|piece| !piece.is_empty());
        match key.trim() {
            "fill" => it.fill = words().collect(),
            "soft" => it.soft = words().collect(),
            "polite" => it.polite = pieces().map(|piece| piece.split(' ').collect()).collect(),
            "listen" => it.listen = words().collect(),
            "signs" => it.signs = pieces().collect(),
            "ends" => it.ends = words().collect(),
            "letters" => it.letters = words().filter_map(|pair| { let (letter, name) = pair.split_once(':')?; Some((letter.chars().next()?, name)) }).collect(),
            "heard" => it.heard = words().filter_map(|pair| {
                let (from, to) = pair.split_once(':')?;
                Some((from, format!("{}{to}{}", if from.starts_with('^') { "^" } else { "" }, if from.ends_with('$') { "$" } else { "" })))
            }).collect(),
            "say" => it.say = pieces().filter_map(|piece| piece.split_once(':')).map(|(from, to)| (from.trim(), to.trim())).collect(),
            "skip" => it.skip = words().collect(),
            "unknown" => it.unknown = pieces().collect(),
            _ => {}
        }
    }
    it
}

impl Tongue {
    pub fn sign(&self, at: usize) -> String { format!(" {} ", self.signs.get(at).copied().unwrap_or_default()) }

    /// A plain word as an Italian would write what is heard.
    pub fn heard(&self, word: &str, language: Language) -> String {
        if let Ok(n) = word.parse::<u64>() { return if n <= 100 { number(self, n, language) } else { word.to_owned() }; }
        // «pc», «hdr»: with no vowel to say, the letters are named one by one.
        if (2..=4).contains(&word.len()) && word.chars().all(|c| c.is_ascii_alphabetic() && !"aeiouy".contains(c)) {
            return word.chars().filter_map(|c| self.letters.get(&c).copied()).collect();
        }
        let mut word = format!("^{word}$");
        for (from, to) in &self.heard { if word.contains(from) { word = word.replace(from, to); } }
        word.trim_matches(['^', '$']).to_owned()
    }
}

fn number(tongue: &Tongue, n: u64, language: Language) -> String { plain(&cardinal(n, language), language).iter().map(|word| tongue.heard(word, language)).collect() }
