// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! Words compared by how they sound, not by how they are written: «sàiberpanc», «Iberpunk» and «Cyberpunk» meet.

/// The language the assistant speaks and listens to.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Language { Italian, English, French, German, Spanish, Portuguese }

impl Language {
    pub fn of(id: &str) -> Option<Self> {
        Some(match id { "it" => Self::Italian, "en" => Self::English, "fr" => Self::French, "de" => Self::German, "es" => Self::Spanish, "pt" => Self::Portuguese, _ => return None })
    }
    pub fn id(self) -> &'static str {
        match self { Self::Italian => "it", Self::English => "en", Self::French => "fr", Self::German => "de", Self::Spanish => "es", Self::Portuguese => "pt" }
    }
}

/// A name of the library with every way it may sound.
pub struct Name { pub name: String, pub ways: Vec<Vec<char>> }

const UNITS: [&str; 20] = ["zero", "uno", "due", "tre", "quattro", "cinque", "sei", "sette", "otto", "nove", "dieci", "undici", "dodici", "tredici", "quattordici", "quindici", "sedici", "diciassette", "diciotto", "diciannove"];
const TENS: [&str; 10] = ["", "", "venti", "trenta", "quaranta", "cinquanta", "sessanta", "settanta", "ottanta", "novanta"];
const ENGLISH_UNITS: [&str; 20] = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const ENGLISH_TENS: [&str; 10] = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

fn number(word: &str, language: Language) -> Option<String> {
    let n: usize = word.parse().ok()?;
    if language == Language::English {
        return Some(match n {
            0..=19 => ENGLISH_UNITS[n].into(),
            20..=99 => format!("{}{}", ENGLISH_TENS[n / 10], if n % 10 == 0 { "" } else { ENGLISH_UNITS[n % 10] }),
            100 => "hundred".into(),
            _ => return None,
        });
    }
    Some(match n {
        0..=19 => UNITS[n].into(),
        20..=99 => { let (ten, unit) = (TENS[n / 10], n % 10); if unit == 0 { ten.into() } else { format!("{}{}", if unit == 1 || unit == 8 { &ten[..ten.len() - 1] } else { ten }, UNITS[unit]) } }
        100 => "cento".into(),
        _ => return None,
    })
}

/// «pc», «hdr»: with no vowel to say, the letters are named one by one.
fn letters(word: &str, language: Language) -> Option<String> {
    if !(2..=4).contains(&word.len()) || word.chars().any(|c| "aeiouy".contains(c) || !c.is_ascii_alphabetic()) { return None; }
    if language == Language::English {
        return Some(word.chars().map(|c| match c { 'b' => "bi", 'c' => "si", 'd' => "di", 'f' => "ef", 'g' => "gi", 'h' => "eic", 'j' => "gei", 'k' => "kei", 'l' => "el", 'm' => "em", 'n' => "en", 'p' => "pi", 'q' => "kiu", 'r' => "ar", 's' => "es", 't' => "ti", 'v' => "vi", 'w' => "dabliu", 'x' => "eks", _ => "zi" }).collect());
    }
    Some(word.chars().map(|c| match c { 'b' => "bi", 'c' => "ci", 'd' => "di", 'f' => "effe", 'g' => "gi", 'h' => "acca", 'j' => "iei", 'k' => "kappa", 'l' => "elle", 'm' => "emme", 'n' => "enne", 'p' => "pi", 'q' => "qu", 'r' => "erre", 's' => "esse", 't' => "ti", 'v' => "vi", 'w' => "vu", 'x' => "ics", _ => "zeta" }).collect())
}

/// The sounds of plain words read in that language, one character each, with no spaces and no doubles.
pub fn sounds(words: &[String], language: Language) -> Vec<char> {
    let tongue = super::tongue::of(language);
    let text: String = words.iter().map(|w| {
        if let Some(tongue) = tongue { return tongue.heard(w, language); }
        if let Some(named) = letters(w, language) { return named; }
        let said = number(w, language).unwrap_or_else(|| w.clone());
        if language == Language::English { heard_english(&said) } else { said }
    }).collect::<Vec<_>>().join(" ");
    let c: Vec<char> = text.chars().collect();
    let at = |i: usize| c.get(i).copied().unwrap_or(' ');
    let soft = |x: char| x == 'i' || x == 'e';
    let (mut out, mut i): (Vec<char>, usize) = (vec![], 0);
    while i < c.len() {
        let (mut step, mut fade) = (1, false);
        let sound = match c[i] {
            ' ' | 'h' => { i += 1; continue; }
            's' if at(i + 1) == 'c' && soft(at(i + 2)) => { step = 2; fade = true; 'S' }
            'c' if at(i + 1) == 'c' && soft(at(i + 2)) => { step = 2; fade = true; 'C' }
            'c' if soft(at(i + 1)) => { fade = true; 'C' }
            'g' if at(i + 1) == 'g' && soft(at(i + 2)) => { step = 2; fade = true; 'G' }
            'g' if soft(at(i + 1)) => { fade = true; 'G' }
            'g' if at(i + 1) == 'n' => { step = 2; 'n' }
            'g' if at(i + 1) == 'l' && at(i + 2) == 'i' => { step = 2; 'l' }
            'c' | 'q' => 'k', 'y' | 'j' => 'i', 'w' => 'u', 'z' => 's',
            'x' => { if out.last() != Some(&'k') { out.push('k'); } 's' }
            other => other,
        };
        i += step;
        // «cia», «gio»: the i is only written.
        if fade && at(i) == 'i' && "aou".contains(at(i + 1)) { i += 1; }
        if out.last() != Some(&sound) { out.push(sound); }
    }
    out
}

/// The same words said the English way: titles are English in every language, their numbers are not.
pub fn as_english(words: &[String], language: Language) -> Vec<char> {
    let tongue = super::tongue::of(language);
    let said: Vec<String> = words.iter().map(|w| match tongue { _ if w.parse::<u32>().is_err() => heard_english(w), Some(tongue) => tongue.heard(w, language), None => w.clone() }).collect();
    sounds(&said, Language::Italian)
}

/// An English word written the way an Italian would hear it.
fn heard_english(word: &str) -> String {
    match word { "the" => return "de".into(), "of" => return "ov".into(), "one" => return "uan".into(), "two" | "to" => return "tu".into(), "war" => return "uor".into(), "world" => return "uorld".into(), "you" => return "iu".into(), "blood" => return "blad".into(), "god" => return "god".into(), _ => {} }
    let mut w = word.to_owned();
    for (a, b) in [("tion", "scion"), ("ight", "ait"), ("igh", "ai"), ("borne", "born"), ("ough", "o"), ("oul", "ol"), ("kn", "n"), ("wr", "r"), ("wh", "u"), ("ph", "f"), ("ck", "k"), ("sh", "sci"), ("ch", "ci"), ("th", "d"), ("cy", "sai"), ("sky", "skai"), ("ce", "se"), ("ci", "si"),
        ("oo", "u"), ("ee", "i"), ("ea", "i"), ("ay", "ei"), ("ai", "ei"), ("ow", "ou"), ("ew", "iu"), ("ge", "gie"), ("j", "gi"), ("w", "u")] { w = w.replace(a, b); }
    let mut c: Vec<char> = w.chars().collect();
    let vowel = |x: char| "aeiouy".contains(x);
    let n = c.len();
    // «fate», «time»: the last e is silent and opens the vowel before it.
    if n > 3 && c[n - 1] == 'e' && !vowel(c[n - 2]) && vowel(c[n - 3]) {
        let open = match c[n - 3] { 'a' => "ei", 'i' | 'y' => "ai", 'u' => "iu", 'o' => "ou", _ => "i" };
        let tail = c[n - 2]; c.truncate(n - 3); c.extend(open.chars()); c.push(tail);
    }
    for i in 1..c.len() { if c[i] == 'u' && !vowel(c[i - 1]) && c.get(i + 1).is_some_and(|x| !vowel(*x)) { c[i] = 'a'; } }
    c.into_iter().collect()
}

impl Name {
    pub fn new(name: &str, language: Language, plain: impl Fn(&str) -> Vec<String>) -> Self {
        let mut said = vec![plain(name)];
        // «The Witcher 3: Wild Hunt» is asked for as «The Witcher 3», or without the article.
        if let Some(cut) = name.find([':', '–', '(']).or_else(|| name.find(" - ")) { let short = plain(&name[..cut]); if short.concat().len() > 3 { said.push(short); } }
        for i in 0..said.len() { if said[i].len() > 1 && said[i][0] == "the" { let rest = said[i][1..].to_vec(); said.push(rest); } }
        let mut ways: Vec<Vec<char>> = vec![];
        for words in said {
            let arabic: Vec<String> = words.iter().map(|w| match w.as_str() { "ii" => "2", "iii" => "3", "iv" => "4", "vi" => "6", "vii" => "7", "viii" => "8", "ix" => "9", other => other }.to_owned()).collect();
            for way in [sounds(&arabic, language), as_english(&arabic, language)] { if !way.is_empty() && !ways.contains(&way) { ways.push(way); } }
        }
        Self { name: name.to_owned(), ways }
    }
}

fn vowel(c: char) -> bool { "aeiou".contains(c) }

/// How different two sounds are: 0 the same, 1 nothing in common.
fn apart(a: char, b: char) -> f32 {
    if a == b { return 0.0; }
    let pair = |x: char, y: char| (a == x && b == y) || (a == y && b == x);
    if pair('i', 'e') || pair('o', 'u') { return 0.3; }
    if vowel(a) && vowel(b) { return 0.5; }
    if [('b', 'p'), ('d', 't'), ('k', 'g'), ('C', 'G'), ('S', 'C'), ('S', 's'), ('S', 'G'), ('v', 'f'), ('v', 'b'), ('u', 'v'), ('m', 'n'), ('l', 'r'), ('k', 'C'), ('s', 'C')].iter().any(|(x, y)| pair(*x, *y)) { return 0.5; }
    1.0
}
/// Whether one could be heard for the other.
pub fn alike(a: char, b: char) -> bool { apart(a, b) <= 0.5 }
fn alone(c: char) -> f32 { if vowel(c) { 0.6 } else { 0.9 } }

/// How far `wanted` is from every beginning of `heard`: the n-th value is for its first n sounds.
pub fn from_start(wanted: &[char], heard: &[char]) -> Vec<f32> {
    let mut row: Vec<f32> = std::iter::once(0.0).chain(heard.iter().scan(0.0, |sum, c| { *sum += alone(*c); Some(*sum) })).collect();
    for w in wanted {
        let mut corner = row[0]; row[0] += alone(*w);
        for (j, h) in heard.iter().enumerate() {
            let best = (corner + apart(*w, *h)).min(row[j + 1] + alone(*w)).min(row[j] + alone(*h));
            corner = row[j + 1]; row[j + 1] = best;
        }
    }
    row
}

/// How far `wanted` is from the part of `heard` most like it, for each of its sounds: 0 the same.
pub fn inside(wanted: &[char], heard: &[char]) -> f32 {
    let mut row = vec![0.0f32; heard.len() + 1];
    for w in wanted {
        let mut corner = row[0]; row[0] += alone(*w);
        for (j, h) in heard.iter().enumerate() {
            let best = (corner + apart(*w, *h)).min(row[j + 1] + alone(*w)).min(row[j] + alone(*h));
            corner = row[j + 1]; row[j + 1] = best;
        }
    }
    row.into_iter().fold(f32::MAX, f32::min) / wanted.len().max(1) as f32
}

/// The title a search was for, and the sounds it was found by. What was heard is read as both languages would:
/// «Aleonite» is «Hollow Knight» only when the end of it is said the English way.
pub fn title(heard: &[String], names: &[Name], language: Language) -> Option<(String, Vec<char>)> {
    let near = |sound: Vec<char>| -> Option<(f32, &str, Vec<char>)> {
        if sound.len() < 3 { return None; }
        names.iter().flat_map(|name| name.ways.iter().map(move |way| (name, way)))
            .map(|(name, way)| (1.0 - from_start(way, &sound)[sound.len()] / way.len().max(sound.len()) as f32, name.name.as_str()))
            .max_by(|a, b| a.0.total_cmp(&b.0).then(b.1.len().cmp(&a.1.len()))).map(|(near, name)| (near, name, sound))
    };
    let (one, two) = (near(sounds(heard, language)), near(as_english(heard, language)));
    let best = match (one, two) { (Some(one), Some(two)) => if two.0 > one.0 + 0.02 { two } else { one }, (one, two) => one.or(two)? };
    (best.0 >= 0.62).then(|| (best.1.to_owned(), best.2))
}

/// The name that sounds most like what was heard, how much (1 the same), and the second one when it is almost as near.
pub fn nearest<'a>(heard: &[String], names: &'a [Name], language: Language) -> Option<(&'a str, f32, Option<&'a str>)> {
    let sound = sounds(heard, language);
    if sound.len() < 2 { return None; }
    let mut near: Vec<(&str, f32)> = names.iter().map(|n| (n.name.as_str(), n.ways.iter().map(|w| 1.0 - from_start(w, &sound)[sound.len()] / w.len().max(sound.len()) as f32).fold(0.0, f32::max))).collect();
    // «Júlia» and «Giulia» sound the same: the one written as it was heard comes first, and when neither is the player is asked.
    let written = |name: &str| super::understand::plain(name, language) == heard;
    near.sort_by(|a, b| b.1.total_cmp(&a.1).then_with(|| written(b.0).cmp(&written(a.0))).then(a.0.len().cmp(&b.0.len())));
    let first = *near.first()?;
    Some((first.0, first.1, near.get(1).filter(|two| if first.1 < 0.97 { first.1 - two.1 < 0.06 } else { first.1 <= two.1 && first.0 != two.0 && !written(first.0) }).map(|two| two.0)))
}
