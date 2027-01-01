// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! From what the recognisers write to what goes on screen: words that settle while the person speaks, names put right.
use super::sound::{alike, from_start, sounds, title, Language, Name};
use super::understand::plain;

/// The words this language is made of here: the commands, the questions, the names.
pub type Words = std::collections::HashSet<String>;

fn mark(word: &str) -> String { word.chars().rev().take_while(|c| !c.is_alphanumeric()).collect() }

/// How the ears write the shortest words: «chiao», «tchau» for «ciao», «c», «se», «see» for a «sì» said alone, «a nulla»
/// for «annulla», and «Matthew», «Matty» for the «metti» an order begins with.
pub fn mend(words: Vec<String>, language: Language, dictation: bool) -> Vec<String> {
    if language != Language::Italian { return words; }
    let alone = words.len() == 1 && !dictation;
    let whole = plain(&words.concat(), language).concat();
    if !dictation && words.len() > 1 && matches!(whole.as_str(), "anulla" | "annulla") { return vec!["Annulla".into()]; }
    let order = words.len() > 1 && !dictation;
    words.into_iter().enumerate().map(|(at, word)| {
        let right = match plain(&word, language).concat().as_str() {
            "matty" | "matti" | "matthew" | "mathew" | "matthe" | "matte" | "mattie" | "metty" | "meti" | "mehti" | "metthi" | "metie" | "mettie" | "mety" | "meta" | "mette" | "betty" if order && at == 0 => "Metti",

            "chiao" | "tchau" | "ciau" => "Ciao",
            "c" | "se" | "see" | "si" if alone => "Sì",
            _ => return word,
        };
        format!("{right}{}", mark(&word))
    }).collect()
}

/// What follows the name in «Ehi Aster, che ore sono?», whichever way the recogniser wrote it: «E yaster», «Hey, Astor».
/// None when no name is found at the start.
pub fn after_name(words: Vec<String>, language: Language, most: f32) -> Option<Vec<String>> {
    let mut best = (most, 0);
    for count in 1..=words.len().min(4) {
        let said: Vec<char> = words[..count].iter().flat_map(|word| plain(&latin(word), language)).collect::<String>().chars().collect();
        for name in ["ehiaster", "heyaster", "eiaster"] {
            let name: Vec<char> = name.chars().collect();
            let mut row: Vec<usize> = (0..=name.len()).collect();
            for (i, a) in said.iter().enumerate() {
                let mut corner = std::mem::replace(&mut row[0], i + 1);
                for (j, b) in name.iter().enumerate() {
                    let up = row[j + 1];
                    row[j + 1] = (up + 1).min(row[j] + 1).min(corner + usize::from(a != b));
                    corner = up;
                }
            }
            let off = row[name.len()] as f32 / said.len().max(name.len()) as f32;
            if off < best.0 { best = (off, count); }
        }
    }
    if best.1 == 0 { return None; }
    let mut rest = words[best.1..].to_vec();
    if let Some(first) = rest.first_mut() {
        let mut letters = first.chars();
        if let Some(head) = letters.next() { *first = head.to_uppercase().chain(letters).collect(); }
    }
    Some(rest)
}

/// «Эй, Астер»: the recogniser sometimes writes the call with another alphabet.
fn latin(word: &str) -> String {
    const FROM: &str = "абвгдеёэжзийклмнопрстуфхцчшщыюя";
    const TO: &str = "abvgdeeegziiklmnoprstufhzcssiua";
    word.to_lowercase().chars().map(|c| FROM.chars().position(|from| from == c).and_then(|at| TO.chars().nth(at)).unwrap_or(c)).collect()
}

/// Whether the name is anywhere in what was heard.
pub fn calls(words: &[String], language: Language, most: f32) -> bool { (0..words.len()).any(|from| after_name(words[from..].to_vec(), language, most).is_some()) }

/// What stops Aster while it speaks or thinks, in each language, the way `plain` writes it.
fn stops(language: Language) -> &'static [&'static str] {
    match language {
        Language::Italian => &["stop", "basta", "annulla", "a nulla", "zitto", "silenzio", "smettila", "fermati", "chiudi", "chiuditi", "lascia stare", "lascia perdere", "fa niente", "non importa"],
        Language::English => &["stop", "cancel", "quiet", "shut up", "never mind", "nevermind", "close", "enough", "forget it"],
        Language::French => &["stop", "annule", "arrete", "arrete toi", "tais toi", "laisse tomber", "ca suffit", "ferme", "silence"],
        Language::German => &["stopp", "stop", "abbrechen", "hor auf", "hoer auf", "schon gut", "sei still", "vergiss es", "ruhe", "schliessen"],
        Language::Spanish => &["stop", "para ya", "basta", "cancela", "callate", "silencio", "dejalo", "cierra", "detente"],
        Language::Portuguese => &["stop", "para ja", "basta", "chega", "cancela", "cala te", "cala a boca", "silencio", "deixa estar", "deixa pra la", "fecha"],
    }
}

/// Whether somebody said one of those words, and not Aster itself: its own voice comes back from the speakers.
pub fn halted(heard: &[String], saying: &str, language: Language) -> bool {
    let line = |words: Vec<String>| format!(" {} ", words.join(" "));
    let (heard, own) = (line(heard.iter().flat_map(|word| plain(word, language)).collect()), line(plain(saying, language)));
    let said = |word: &str| !own.contains(&format!(" {word} "));
    // «Stop» alone is the hardest word to write down: these are what the ears make of it, when nothing else was said.
    let nearly = ["stop", "stopp", "stap", "stab", "stub", "stob", "stub", "top", "sop", "stof", "stoff", "stock", "stok", "stable", "stabb", "sb", "stopf", "tstop"];
    let all: Vec<&str> = heard.split_whitespace().collect();
    if !all.is_empty() && all.len() < 5 && said("stop") && all.iter().all(|word| nearly.contains(word)) { return true; }
    stops(language).iter().any(|word| heard.contains(&format!(" {word} ")) && said(word))
}

/// What is on screen while the person speaks: a new word waits while it is the last one, a word already shown changes
/// only when two readings agree.
pub fn settle(screen: &[String], now: &[String], before: &[String], language: Language) -> Vec<String> {
    let same = |a: &str, b: &str| plain(a, language) == plain(b, language);
    let mut next: Vec<String> = vec![];
    for k in 0..screen.len().max(now.len()) {
        let agreed = now.get(k).is_some_and(|word| before.get(k).is_some_and(|b| same(word, b)));
        if agreed { next.push(now[k].clone()); }
        else if let Some(shown) = screen.get(k).filter(|_| k <= now.len()) { next.push(shown.clone()); }
        else if k + 1 < now.len() { next.push(now[k].clone()); }
        else { break; }
    }
    // «Metti.» becomes «Metti» as soon as something follows it.
    let last = next.len().saturating_sub(1);
    next.iter().enumerate().map(|(k, word)| if k < last { word.trim_end_matches(['.', '!', '?', ',']) } else { word.trim_end_matches(['.', '!', ',']) }.to_owned()).collect()
}

/// «Metti su due ore o indraghi s» goes on screen as «Metti su The War on Drugs»: the words that sounded like the name
/// become the name.
pub fn corrected(said: &[String], names: &[&str], language: Language) -> Vec<String> {
    let mut out = said.to_vec();
    for name in names {
        let ways = Name::new(name, language, |text| plain(text, language)).ways;
        let mut best = (0.5f32, 0, 0);
        for from in 0..out.len() {
            for to in from + 1..=out.len().min(from + 9) {
                let heard = sounds(&out[from..to].iter().flat_map(|word| plain(word, language)).collect::<Vec<_>>(), language);
                if heard.is_empty() { continue; }
                for way in &ways {
                    let off = from_start(way, &heard)[heard.len()] / way.len().max(heard.len()) as f32;
                    if off < best.0 { best = (off, from, to); }
                }
            }
        }
        if best.2 > 0 {
            let end: String = out[best.2 - 1].chars().rev().take_while(|c| ",?".contains(*c)).collect();
            out.splice(best.1..best.2, [format!("{name}{end}")]);
        }
    }
    out
}

/// How far two sounds are, from 0.
fn off(way: &[char], heard: &[char]) -> f32 { from_start(way, heard)[heard.len()] / way.len().max(heard.len()).max(1) as f32 }

/// The part of a title that was really said: «Call of Duty», not the whole «Call of Duty: Warzone».
fn part_said(name: &str, heard: &[char], language: Language) -> String {
    let words: Vec<&str> = name.split(' ').collect();
    let mut best = (f32::MAX, String::new());
    for to in (1..=words.len()).rev() {
        let part = words[..to].join(" ").trim_end_matches([':', '-', '–', ' ', ',']).to_owned();
        let far = Name::new(&part.replace([':', '(', '–'], " ").replace(" - ", " "), language, |text| plain(text, language)).ways.iter().map(|way| off(way, heard)).fold(f32::MAX, f32::min);
        if far < best.0 - 0.001 { best = (far, part); }
    }
    best.1
}

/// Titles said while dictating, written as they are in the library: «Aleonite» is «Hollow Knight». In a search what was
/// said is nearly always the title itself; in the middle of a sentence only a title that sounds just like it counts, and
/// one made of everyday words has to be nearly perfect.
pub fn titled(words: Vec<String>, games: &[Name], search: bool, everyday: &Words, language: Language) -> Vec<String> {
    if search {
        let whole: Vec<String> = words.iter().flat_map(|word| plain(word, language)).collect();
        let Some((name, heard)) = title(&whole, games, language) else { return words };
        return vec![part_said(&name, &heard, language)];
    }
    let mut found: Vec<(f32, usize, usize, usize, &str)> = vec![];
    for from in 0..words.len() {
        let said: Vec<Vec<String>> = words[from..words.len().min(from + 10)].iter().map(|word| plain(word, language)).collect();
        if said[0].is_empty() { continue; }
        let heard = sounds(&said.concat(), language);
        let ends: Vec<usize> = (1..=said.len()).map(|n| sounds(&said[..n].concat(), language).len().min(heard.len())).collect();
        let usual: Vec<bool> = said.iter().map(|word| word.iter().all(|word| everyday.contains(word) || word.parse::<u32>().is_ok())).collect();
        let Some(first) = heard.first() else { continue };
        // A title of one word is too easily a word of the sentence.
        for game in games.iter().filter(|game| game.name.split([':', '–', '(']).next().is_some_and(|short| short.trim().contains(' '))) {
            for way in game.ways.iter().filter(|way| way.len() >= 6 && alike(way[0], *first)) {
                let row = from_start(way, &heard[..heard.len().min(way.len() * 5 / 4 + 1)]);
                for (n, end) in ends.iter().enumerate().filter(|(_, end)| **end < row.len()) {
                    let far = row[*end] / way.len().max(*end) as f32;
                    if far <= if usual[..=n].iter().all(|usual| *usual) { 0.06 } else { 0.2 } { found.push((far, from, from + n + 1, way.len(), &game.name)); }
                }
            }
        }
    }
    found.sort_by(|a, b| a.0.total_cmp(&b.0).then(b.3.cmp(&a.3)));
    let mut kept: Vec<(usize, usize, String)> = vec![];
    for (_, from, to, _, name) in found {
        if kept.iter().any(|(a, b, _)| from < *b && *a < to) { continue; }
        let heard = sounds(&words[from..to].iter().flat_map(|word| plain(word, language)).collect::<Vec<_>>(), language);
        let end = mark(&words[to - 1]).chars().rev().collect::<String>();
        kept.push((from, to, format!("{}{end}", part_said(name, &heard, language))));
    }
    kept.sort_by_key(|(from, ..)| std::cmp::Reverse(*from));
    let mut out = words;
    for (from, to, name) in kept { out.splice(from..to, [name]); }
    out
}

/// Letters Italian does not have: the recogniser took one language for another.
pub fn foreign(words: &[String], language: Language) -> bool {
    language == Language::Italian && words.iter().any(|word| word.chars().any(|c| c.is_alphabetic() && !c.is_ascii() && !"àèéìòùÀÈÉÌÒÙ".contains(c)))
}

/// In the first half second the recogniser may take one language for another: those words never reach the screen.
pub fn ours(words: &[String], known: &Words, language: Language) -> bool {
    let all: Vec<String> = words.iter().flat_map(|word| plain(word, language)).collect();
    !words.iter().any(|word| word.chars().any(|c| c.is_alphabetic() && c as u32 > 0x24F))
        && all.first().is_some_and(|word| known.contains(word))
        && all.iter().filter(|word| known.contains(*word)).count() * 2 >= all.len()
}

/// Of the readings of one sentence, the one the others are nearest to; the first of the equal ones. When some are made of
/// words known here, only those can win: the others took one language for another.
pub fn agreed(readings: Vec<Vec<String>>, known: &Words, language: Language) -> Vec<String> {
    let letters: Vec<Vec<char>> = readings.iter().map(|words| words.iter().flat_map(|word| plain(word, language)).collect::<Vec<_>>().join(" ").chars().collect()).collect();
    let some = readings.iter().any(|words| ours(words, known, language));
    let far = |k: usize| letters.iter().filter(|other| !other.is_empty()).map(|other| off(&letters[k], other)).sum::<f32>();
    let best = (0..readings.len()).filter(|k| !letters[*k].is_empty() && (!some || ours(&readings[*k], known, language)))
        .min_by(|a, b| far(*a).total_cmp(&far(*b)));
    best.and_then(|k| readings.into_iter().nth(k)).unwrap_or_default()
}

/// «April Hollow Knight» goes on screen as «Apri Hollow Knight»: a word nobody says here, one letter away from the word
/// of a command.
/// `asked`: no command was understood, it is a question about anything.
pub fn tidy(text: &str, known: &Words, commands: &Words, language: Language, asked: bool) -> String {
    let mut out: Vec<String> = text.split(' ').enumerate().map(|(at, word)| {
        let bare = plain(word, language).concat();
        // The recogniser writes «ki» for a short «chi», and loses the end of «PC» when it closes the sentence.
        let right = match bare.as_str() { "ki" => Some("chi"), "ke" => Some("che"), "p" => Some("PC"), _ => None };
        if let Some(right) = right.filter(|_| language == Language::Italian) { return format!("{right}{}", mark(word)); }
        // Written as a name: «Levi» is not «leva». German writes every noun like that: there it counts only in a question.
        if at > 0 && (asked || language != Language::German) && word.chars().next().is_some_and(char::is_uppercase) { return word.to_owned(); }
        if bare.len() < 4 || known.contains(&bare) { return word.to_owned(); }
        let near = commands.iter().filter(|c| c.len() >= 4 && c.chars().next() == bare.chars().next() && bare.len().abs_diff(c.len()) <= 1).find(|c| {
            let (a, b): (Vec<char>, Vec<char>) = (bare.chars().collect(), c.chars().collect());
            let head = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
            let tail = a.iter().rev().zip(b.iter().rev()).take_while(|(x, y)| x == y).count();
            head >= 3 && head + tail + 1 >= a.len().max(b.len())
        });
        near.map_or_else(|| word.to_owned(), |right| format!("{right}{}", mark(word)))
    }).collect();
    if let Some(first) = out.first_mut() {
        let mut letters = first.chars();
        if let Some(head) = letters.next() { *first = head.to_uppercase().chain(letters).collect(); }
    }
    out.join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_name_leaves_the_sentence_and_nothing_else() {
        let after = |text: &str| after_name(text.split(' ').map(str::to_owned).collect(), Language::Italian, 0.45).map(|words| words.join(" "));
        assert_eq!(after("Ehi Aster, che ore sono?").as_deref(), Some("Che ore sono?"));
        assert_eq!(after("Hey, Astor alza il volume").as_deref(), Some("Alza il volume"));
        assert_eq!(after("E yaster chi è online?").as_deref(), Some("Chi è online?"));
        assert_eq!(after("Ehi Aster").as_deref(), Some(""));
        assert_eq!(after("Alza il volume"), None);
        assert_eq!(after("Эй, Астер, alza il volume").as_deref(), Some("Alza il volume"));
        let words = |text: &str| text.split(' ').map(str::to_owned).collect::<Vec<_>>();
        assert!(calls(&words("Non lo so ehi Aster"), Language::Italian, 0.45));
        assert!(!calls(&words("Metti un po' di musica e abbassa il volume"), Language::Italian, 0.45));
    }

    #[test]
    fn a_name_of_the_world_stays_as_most_readings_wrote_it() {
        let words = |text: &str| text.split(' ').filter(|word| !word.is_empty()).map(str::to_owned).collect::<Vec<_>>();
        let known: Words = ["chi", "è"].iter().flat_map(|word| plain(word, Language::Italian)).collect();
        let kept = |all: [&str; 3]| agreed(all.iter().map(|text| words(text)).collect(), &known, Language::Italian).join(" ");
        assert_eq!(kept(["Chi è Oliviero Toscani?", "Chi è Oliviero Tuscani?", "chi è Oliviero Toscani"]), "Chi è Oliviero Toscani?");
        assert_eq!(kept(["Chi era Enzo Ferrari?", "Chi era Enzo Ferrari?", "Chi era Renzo Ferrari"]), "Chi era Enzo Ferrari?");
        // Another language, twice: the reading made of words known here wins all the same.
        assert_eq!(kept(["Key error to scan it", "Key error to scan it", "Chi è Toscani"]), "Chi è Toscani");
        assert_eq!(kept(["", "Chi è Toscani", ""]), "Chi è Toscani");
    }

    #[test]
    fn a_word_stops_it_only_when_it_is_not_its_own() {
        let words = |text: &str| text.split(' ').map(str::to_owned).collect::<Vec<_>>();
        assert!(halted(&words("Sono le nove. Basta!"), "Sono le 9 e 52.", Language::Italian));
        assert!(halted(&words("A nulla."), "Sono le 9 e 52.", Language::Italian));
        assert!(!halted(&words("Di' basta quando vuoi."), "Di' basta quando vuoi.", Language::Italian));
        assert!(!halted(&words("Che bella giornata"), "", Language::Italian));
    }
}
