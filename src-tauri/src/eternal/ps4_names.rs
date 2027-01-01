//! Core 4.1.0 (tour item 15): what a PS4 file or folder name says. RomM rarely matches PS4 games, so they came over with raw
//! names ("CUSA00207 - BLOODBORNE - A0109-V0100"), and an update stood in the library as a game of its own. Pure.

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Part { Game, /** With its version when the name gives one. */ Update(Option<String>), AddOn }

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Ps4Name { pub title: String, /** "CUSA00207". */ pub id: Option<String>, pub part: Part }

/// "CUSA00207" anywhere in the name (also CUSA-00207), upper case.
fn title_id(name: &str) -> Option<String> {
    let upper = name.to_ascii_uppercase();
    let at = upper.find("CUSA")?;
    let digits: String = upper[at + 4..].chars().skip_while(|ch| matches!(ch, '-' | '_' | ' ')).take_while(char::is_ascii_digit).collect();
    (digits.len() == 5).then(|| format!("CUSA{digits}"))
}

/// "A0109" → "1.09".
fn app_version(word: &str) -> Option<String> {
    let digits = word.strip_prefix(['A', 'a'])?;
    (digits.len() == 4 && digits.bytes().all(|byte| byte.is_ascii_digit())).then(|| format!("{}.{}", digits[..2].trim_start_matches('0').parse::<u32>().unwrap_or(0), &digits[2..]))
}
fn is_master(word: &str) -> bool { word.len() == 5 && word.starts_with(['V', 'v']) && word[1..].bytes().all(|byte| byte.is_ascii_digit()) }

/// "v1.09", "1.09" → "1.09".
fn version(word: &str) -> Option<String> {
    let number = word.trim_start_matches(['v', 'V']);
    let (whole, rest) = number.split_once('.')?;
    (whole.len() <= 2 && !whole.is_empty() && whole.bytes().all(|byte| byte.is_ascii_digit()) && rest.len() == 2 && rest.bytes().all(|byte| byte.is_ascii_digit()))
        .then(|| format!("{}.{rest}", whole.parse::<u32>().unwrap_or(0)))
}

pub(crate) fn read(raw: &str) -> Ps4Name {
    let mut name = raw.trim();
    if let Some((stem, kind)) = name.rsplit_once('.') {
        if matches!(kind.to_ascii_lowercase().as_str(), "pkg" | "zip" | "7z" | "rar" | "bin") && !stem.is_empty() { name = stem; }
    }
    let id = title_id(name);
    // A package's own id (UP9000-CUSA00900_00-BLOODBORNE000000-A0109-V0100): the game's word is its third part.
    let pieces: Vec<&str> = name.split(['-', '_']).collect();
    let package = pieces.len() >= 4 && pieces[0].len() == 6 && pieces[1].to_ascii_uppercase().starts_with("CUSA") && pieces[2].len() == 2;
    let (mut updated, mut said, mut addon) = (false, None, false);
    let mut words: Vec<String> = Vec::new();
    let spaced = name.contains(' ');
    let text: String = name.chars().filter(|ch| !matches!(ch, '™' | '®' | '©')).map(|ch| match ch {
        '(' | ')' | '[' | ']' | '{' | '}' | '_' | '+' => ' ',
        '.' if !spaced && !package => ' ',
        other => other,
    }).collect();
    // "Name.v1.09" without spaces lost its point above: read the version from the name as it was.
    let mut word_list: Vec<&str> = text.split(' ').flat_map(|word| if package || word.to_ascii_uppercase().contains("CUSA") || app_version(word.split('-').next().unwrap_or("")).is_some() { word.split('-').collect::<Vec<_>>() } else { vec![word] }).collect();
    word_list.retain(|word| !word.is_empty());
    let mut skip_number = false;
    for (at, word) in word_list.iter().enumerate() {
        let low = word.to_ascii_lowercase();
        let bare = low.trim_matches(|ch: char| !ch.is_alphanumeric());
        if std::mem::take(&mut skip_number) && word.bytes().all(|byte| byte.is_ascii_digit() || byte == b'.') { continue; } // "FW 9.00"
        if let Some(number) = app_version(word) { if word.ends_with("00") && number == "1.00" { continue; } updated = true; said = Some(number); continue; }
        if is_master(word) { continue; }
        if let Some(number) = version(word) { said = said.or(Some(number)); continue; }
        match bare {
            "update" | "patch" | "upd" => { updated = true; continue; }
            "dlc" | "addon" | "add-on" | "addons" => { addon = true; continue; }
            "fw" | "firmware" => { skip_number = true; continue; }
            "ps4" | "pkg" | "app" | "backport" | "fpkg" | "usa" | "eur" | "jpn" | "repack" => continue,
            _ => {}
        }
        if bare.starts_with("cusa") || (at > 0 && id.as_ref().is_some_and(|id| id.to_ascii_lowercase().ends_with(bare) && bare.len() == 5)) { continue; }
        if package && at == 0 { continue; }
        if package && at == 2 && word.len() == 2 { continue; } // the "_00" after the number
        words.push((*word).to_owned());
    }
    let mut title = words.join(" ");
    if package {
        // BLOODBORNE000000 → Bloodborne
        let label = title.split(' ').next().unwrap_or("").trim_end_matches(|ch: char| ch.is_ascii_digit());
        let label = ["EU", "US", "JP"].iter().find_map(|end| label.strip_suffix(end).filter(|rest| rest.ends_with('0'))).unwrap_or(label).trim_end_matches('0');
        title = label.to_owned();
    }
    let title = title.split_whitespace().collect::<Vec<_>>().join(" ").replace(" - - ", " - ");
    let title = title.trim_matches(|ch: char| matches!(ch, '-' | ' ' | '_' | ',' | ':')).to_owned();
    // Shouted names as people write them.
    let title = if title.len() > 4 && title.chars().any(char::is_alphabetic) && !title.chars().any(char::is_lowercase) { title_case(&title) } else { title };
    let part = if addon { Part::AddOn } else if updated { Part::Update(said) } else { Part::Game };
    Ps4Name { title: if title.is_empty() { id.clone().unwrap_or_else(|| raw.trim().to_owned()) } else { title }, id, part }
}

fn title_case(text: &str) -> String {
    text.split(' ').map(|word| {
        // Roman numerals stay as they are ("FINAL FANTASY XV").
        if word.len() > 1 && word.chars().all(|ch| matches!(ch, 'I' | 'V' | 'X')) { return word.to_owned(); }
        let mut letters = word.chars();
        letters.next().map_or_else(String::new, |first| first.to_string() + &letters.as_str().to_lowercase())
    }).collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn part(raw: &str) -> (String, Part) { let read = read(raw); (read.title, read.part) }
    fn update(version: &str) -> Part { Part::Update(Some(version.to_owned())) }

    #[test]
    fn raw_names_read_as_people_say_them() {
        for (raw, title) in [
            ("CUSA00207 - Bloodborne.pkg", "Bloodborne"),
            ("Bloodborne™ [CUSA00900].pkg", "Bloodborne"),
            ("Bloodborne (CUSA03173) (v1.00).zip", "Bloodborne"),
            ("CUSA00207", "CUSA00207"),
            ("UP9000-CUSA00900_00-BLOODBORNE000000-A0100-V0100.pkg", "Bloodborne"),
            ("God.of.War.PS4.CUSA07408.pkg", "God of War"),
            ("FINAL FANTASY XV [CUSA01633].pkg", "Final Fantasy XV"),
            ("Marvel's Spider-Man [CUSA02299] [FW 5.05].pkg", "Marvel's Spider-Man"),
            ("The Last of Us Part II", "The Last of Us Part II"),
            ("Persona 5 [CUSA06638].pkg", "Persona 5"),
            ("NieR_Automata_CUSA04551.pkg", "NieR Automata"),
        ] { assert_eq!(part(raw), (title.to_owned(), Part::Game), "{raw}"); }
    }

    #[test]
    fn an_update_or_an_add_on_is_told_from_its_game() {
        assert_eq!(part("Bloodborne Update v1.09 [CUSA00207].pkg"), ("Bloodborne".into(), update("1.09")));
        assert_eq!(part("UP9000-CUSA00900_00-BLOODBORNE000000-A0109-V0100.pkg"), ("Bloodborne".into(), update("1.09")));
        assert_eq!(part("CUSA00207 - BLOODBORNE - A0109-V0100"), ("Bloodborne".into(), update("1.09")));
        assert_eq!(part("CUSA00207-patch"), ("CUSA00207".into(), Part::Update(None)));
        assert_eq!(part("Bloodborne The Old Hunters DLC [CUSA00207].pkg"), ("Bloodborne The Old Hunters".into(), Part::AddOn));
        assert_eq!(read("Bloodborne Update v1.09 [CUSA00207].pkg").id.as_deref(), Some("CUSA00207"));
    }
}
