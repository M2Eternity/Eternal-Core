// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! Numbers in words for French, German, Spanish and Portuguese, as the voice must read them.
use super::sound::Language;

/// A whole number, the way it is said when counting.
pub fn cardinal(n: u64, language: Language) -> String {
    if n > 999_999 { return n.to_string(); }
    match language { Language::French => french(n), Language::German => german(n), Language::Spanish => spanish(n), Language::Portuguese => portuguese(n), _ => n.to_string() }
}

fn french(n: u64) -> String {
    const UNITS: [&str; 17] = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize"];
    const TENS: [&str; 7] = ["", "", "vingt", "trente", "quarante", "cinquante", "soixante"];
    match n {
        0..=16 => UNITS[n as usize].into(),
        17..=19 => format!("dix-{}", UNITS[n as usize - 10]),
        20..=79 => {
            let ten = (n / 10).min(6);
            match n - ten * 10 { 0 => TENS[ten as usize].into(), rest @ (1 | 11) => format!("{} et {}", TENS[ten as usize], french(rest)), rest => format!("{}-{}", TENS[ten as usize], french(rest)) }
        }
        80 => "quatre-vingts".into(),
        81..=99 => format!("quatre-vingt-{}", french(n - 80)),
        100..=999 => {
            let head = if n < 200 { "cent".into() } else { format!("{} cent", french(n / 100)) };
            match n % 100 { 0 if n >= 200 => format!("{head}s"), 0 => head, rest => format!("{head} {}", french(rest)) }
        }
        _ => {
            // «quatre-vingt mille», «deux cent mille»: the plural goes before «mille».
            let many = french(n / 1000);
            let head = if n < 2000 { "mille".into() } else { format!("{} mille", if n / 1000 % 100 == 80 || (n / 1000).is_multiple_of(100) { many.trim_end_matches('s') } else { &many }) };
            if n.is_multiple_of(1000) { head } else { format!("{head} {}", french(n % 1000)) }
        }
    }
}

fn german(n: u64) -> String {
    const UNITS: [&str; 20] = ["null", "eins", "zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht", "neun", "zehn", "elf", "zwölf", "dreizehn", "vierzehn", "fünfzehn", "sechzehn", "siebzehn", "achtzehn", "neunzehn"];
    const TENS: [&str; 10] = ["", "", "zwanzig", "dreißig", "vierzig", "fünfzig", "sechzig", "siebzig", "achtzig", "neunzig"];
    let rest = |n: u64| if n == 0 { String::new() } else { german(n) };
    // «einundzwanzig», «einhundert»: before another piece the s goes.
    let before = |n: u64| if n == 1 { "ein".to_owned() } else { german(n) };
    match n {
        0..=19 => UNITS[n as usize].into(),
        20..=99 => if n.is_multiple_of(10) { TENS[(n / 10) as usize].into() } else { format!("{}und{}", before(n % 10), TENS[(n / 10) as usize]) },
        100..=999 => format!("{}hundert{}", before(n / 100), rest(n % 100)),
        _ => { let many = before(n / 1000); format!("{}tausend{}", if n / 1000 > 100 { many.strip_suffix("eins").map_or(many.clone(), |head| format!("{head}ein")) } else { many }, rest(n % 1000)) }
    }
}

fn spanish(n: u64) -> String {
    const UNITS: [&str; 30] = ["cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve",
        "veinte", "veintiuno", "veintidós", "veintitrés", "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve"];
    const TENS: [&str; 10] = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
    const HUNDREDS: [&str; 10] = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos", "ochocientos", "novecientos"];
    let join = |head: &str, sign: &str, rest: u64| if rest == 0 { head.to_owned() } else { format!("{head}{sign}{}", spanish(rest)) };
    match n {
        0..=29 => UNITS[n as usize].into(),
        30..=99 => join(TENS[(n / 10) as usize], " y ", n % 10),
        100 => "cien".into(),
        101..=999 => join(HUNDREDS[(n / 100) as usize], " ", n % 100),
        _ => join(&if n < 2000 { "mil".into() } else { format!("{} mil", short(&spanish(n / 1000))) }, " ", n % 1000),
    }
}

/// «veintiuno» before a masculine word: «veintiún».
fn short(words: &str) -> String {
    if let Some(head) = words.strip_suffix("veintiuno") { return format!("{head}veintiún"); }
    words.strip_suffix("uno").map_or_else(|| words.to_owned(), |head| format!("{head}un"))
}

fn portuguese(n: u64) -> String {
    const UNITS: [&str; 20] = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
    const TENS: [&str; 10] = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
    const HUNDREDS: [&str; 10] = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];
    let join = |head: &str, sign: &str, rest: u64| if rest == 0 { head.to_owned() } else { format!("{head}{sign}{}", portuguese(rest)) };
    match n {
        0..=19 => UNITS[n as usize].into(),
        20..=99 => join(TENS[(n / 10) as usize], " e ", n % 10),
        100 => "cem".into(),
        101..=999 => join(HUNDREDS[(n / 100) as usize], " e ", n % 100),
        _ => {
            let rest = n % 1000;
            join(&if n < 2000 { "mil".into() } else { format!("{} mil", portuguese(n / 1000)) }, if rest < 100 || rest.is_multiple_of(100) { " e " } else { " " }, rest)
        }
    }
}

const MONTHS: [&str; 12] = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

/// The words that change the number before them, where the language has two genders.
fn gendered(words: String, n: u64, next: &str, language: Language) -> String {
    let feminine = match language {
        Language::French => ["heure", "minute", "seconde", "fois", "personne", "chanson", "partie", "semaine", "année", "lune", "île", "touche"].iter().any(|word| next.starts_with(word)),
        Language::Spanish => ["hora", "vez", "veces", "canci", "partida", "persona", "semana", "luna", "isla", "tecla", "palabra", "noche"].iter().any(|word| next.starts_with(word)),
        Language::Portuguese => ["hora", "vez", "músic", "partida", "pessoa", "semana", "lua", "ilha", "tecla", "palavra", "noite", "cançõ"].iter().any(|word| next.starts_with(word)),
        _ => false,
    };
    match language {
        Language::French if feminine && n % 10 == 1 && !matches!(n % 100, 11 | 71 | 91) => format!("{words}e"),
        Language::German if n == 1 => match next { "Minute" | "Stunde" | "Sekunde" => "eine".into(), "" => words, _ if next.chars().next().is_some_and(char::is_uppercase) => "ein".into(), _ => words },
        Language::Spanish if n % 10 == 1 && n % 100 != 11 => {
            if feminine { return words.strip_suffix('o').map_or(words.clone(), |head| format!("{head}a")); }
            let linked = ["", "y", "de", "del", "por", "más", "menos", "entre", "a", "al", "o", "en", "con", "es", "como", "para", "si"].contains(&next);
            if linked { words } else { short(&words) }
        }
        Language::Portuguese if feminine && n % 100 != 11 && n % 100 != 12 => {
            if let Some(head) = words.strip_suffix("dois") { format!("{head}duas") } else if n % 10 == 1 { format!("{words}a") } else { words }
        }
        _ => words,
    }
}

/// The number that starts here, in words, and how many characters it takes. `before`: what has been read so far.
pub fn read(letters: &[char], before: &str, language: Language) -> (String, usize) {
    let digits = |from: usize| letters.get(from..).unwrap_or_default().iter().take_while(|c| c.is_ascii_digit()).count();
    let value = |from: usize, len: usize| letters[from..from + len].iter().collect::<String>().parse::<u64>().unwrap_or(u64::MAX);
    let word = |from: usize| letters.get(from..).unwrap_or_default().iter().take_while(|c| c.is_alphabetic()).collect::<String>();
    let say = |n: u64| cardinal(n, language);
    let mut whole = digits(0);
    let mut n = value(0, whole);
    if whole > 1 && letters[0] == '0' { return (letters[..whole].iter().map(|c| say(u64::from(*c as u8 - b'0'))).collect::<Vec<_>>().join(" "), whole); }
    // «15:45».
    if letters.get(whole) == Some(&':') && digits(whole + 1) == 2 && n < 25 {
        let (minutes, hour) = (value(whole + 1, 2), gendered(say(n), n, if language == Language::French { "heure" } else { "hora" }, language));
        let mut end = whole + 3;
        let said = match language {
            Language::French => format!("{hour} heure{}{}", if n < 2 { "" } else { "s" }, if minutes == 0 { String::new() } else { format!(" {}", say(minutes)) }),
            Language::German => {
                if letters.get(end) == Some(&' ') && word(end + 1) == "Uhr" { end += 4; }
                format!("{} Uhr{}", if n == 1 { "ein".into() } else { say(n) }, if minutes == 0 { String::new() } else { format!(" {}", say(minutes)) })
            }
            Language::Spanish => match minutes { 0 => format!("{hour} en punto"), 1..=9 => format!("{hour} y {}", say(minutes)), _ => format!("{hour} {}", say(minutes)) },
            _ => match minutes { 0 => format!("{hour} hora{}", if n < 2 { "" } else { "s" }), _ => format!("{hour} e {}", say(minutes)) },
        };
        return (said, end);
    }
    // «1.250», in French «1 250».
    let split = |c: char| if language == Language::French { matches!(c, ' ' | '\u{a0}' | '\u{202f}') } else { c == '.' };
    if whole <= 3 { while letters.get(whole).is_some_and(|c| split(*c)) && digits(whole + 1) == 3 { n = n.saturating_mul(1000).saturating_add(value(whole + 1, 3)); whole += 4; } }
    let part = if letters.get(whole) == Some(&',') { digits(whole + 1) } else { 0 };
    if part > 0 {
        let sign = match language { Language::French => "virgule", Language::German => "Komma", Language::Spanish => "coma", _ => "vírgula" };
        let one_by_one = language == Language::German || letters[whole + 1] == '0' || part > 2;
        let rest = if one_by_one { letters[whole + 1..whole + 1 + part].iter().map(|c| say(u64::from(*c as u8 - b'0'))).collect::<Vec<_>>().join(" ") } else { say(value(whole + 1, part)) };
        return (format!("{} {sign} {rest}", say(n)), whole + 1 + part);
    }
    let after = word(whole);
    match language {
        Language::French if n == 1 && after == "er" => return ("premier".into(), whole + 2),
        Language::French if n == 1 && (after == "re" || after == "ère") => return ("première".into(), whole + after.chars().count()),
        Language::French if (after == "e" || after == "ème") && n > 1 => {
            let words = say(n);
            let root = match words.strip_suffix("cinq") { Some(head) => format!("{head}cinqu"), None => match words.strip_suffix("neuf") { Some(head) => format!("{head}neuv"), None => words.trim_end_matches(['e', 's']).to_owned() } };
            // «trois» and «six» keep their s and x.
            return (format!("{}ième", if words.ends_with("trois") { words } else { root }), whole + after.chars().count());
        }
        Language::German if letters.get(whole) == Some(&'.') && letters.get(whole + 1) == Some(&' ') && (1..32).contains(&n) && MONTHS.contains(&word(whole + 2).as_str()) => {
            let root = match n { 1 => "ers".into(), 3 => "drit".into(), 7 => "sieb".into(), 8 => "ach".to_owned(), 20.. => format!("{}s", say(n)), _ => say(n) };
            let last = before.trim_end().rsplit(' ').next().unwrap_or_default().to_lowercase();
            return (format!("{root}te{}", if ["am", "vom", "zum", "den", "dem", "bis", "seit"].contains(&last.as_str()) { "n" } else { "" }), whole + 1);
        }
        Language::German if whole == 4 && (1100..2000).contains(&n) => return (format!("{}hundert{}", say(n / 100), if n.is_multiple_of(100) { String::new() } else { say(n % 100) }), whole),
        Language::Spanish | Language::Portuguese if n == 1 && matches!(letters.get(whole), Some('º' | 'ª')) =>
            return (match (language, letters[whole]) { (Language::Spanish, 'º') => "primero", (Language::Spanish, _) => "primera", (_, 'º') => "primeiro", _ => "primeira" }.into(), whole + 1),
        _ => {}
    }
    let next = if letters.get(whole).is_some_and(|c| c.is_whitespace()) { word(whole + 1) } else { String::new() };
    (gendered(say(n), n, &next, language), whole)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_are_said_as_each_language_says_them() {
        let all = |language, want: &[(u64, &str)]| for (n, words) in want { assert_eq!(cardinal(*n, language), *words); };
        all(Language::French, &[(0, "zéro"), (21, "vingt et un"), (71, "soixante et onze"), (77, "soixante-dix-sept"), (80, "quatre-vingts"), (81, "quatre-vingt-un"), (95, "quatre-vingt-quinze"), (200, "deux cents"), (1998, "mille neuf cent quatre-vingt-dix-huit"), (2026, "deux mille vingt-six"), (300_000, "trois cent mille"), (80_000, "quatre-vingt mille"), (3000, "trois mille")]);
        all(Language::German, &[(1, "eins"), (21, "einundzwanzig"), (30, "dreißig"), (101, "einhunderteins"), (2026, "zweitausendsechsundzwanzig"), (300_000, "dreihunderttausend")]);
        all(Language::Spanish, &[(22, "veintidós"), (31, "treinta y uno"), (100, "cien"), (1998, "mil novecientos noventa y ocho"), (2026, "dos mil veintiséis"), (21_000, "veintiún mil")]);
        all(Language::Portuguese, &[(22, "vinte e dois"), (100, "cem"), (1998, "mil novecentos e noventa e oito"), (2026, "dois mil e vinte e seis"), (1200, "mil e duzentos")]);
    }

    #[test]
    fn times_dates_and_decimals_are_read_whole() {
        let one = |text: &str, before: &str, language| { let letters: Vec<char> = text.chars().collect(); let (said, len) = read(&letters, before, language); said + &letters[len..].iter().collect::<String>() };
        for (language, before, text, want) in [
            (Language::French, "", "15:45", "quinze heures quarante-cinq"), (Language::French, "", "1:00", "une heure"), (Language::French, "", "21 minutes", "vingt et une minutes"), (Language::French, "", "1er janvier", "premier janvier"),
            (Language::French, "", "384 400 km", "trois cent quatre-vingt-quatre mille quatre cents km"), (Language::French, "", "3,14", "trois virgule quatorze"), (Language::French, "", "9e", "neuvième"),
            (Language::German, "", "15:45 Uhr", "fünfzehn Uhr fünfundvierzig"), (Language::German, "der ", "29. Dezember", "neunundzwanzigste Dezember"), (Language::German, "am ", "3. März", "dritten März"), (Language::German, "", "1981", "neunzehnhunderteinundachtzig"), (Language::German, "", "3,14", "drei Komma eins vier"), (Language::German, "", "1 Grad", "ein Grad"),
            (Language::Spanish, "", "1:05", "una y cinco"), (Language::Spanish, "", "21 grados", "veintiún grados"), (Language::Spanish, "", "21 por ciento", "veintiuno por ciento"), (Language::Spanish, "", "1.250", "mil doscientos cincuenta"),
            (Language::Portuguese, "", "2:30", "duas e trinta"), (Language::Portuguese, "", "22 horas", "vinte e duas horas"), (Language::Portuguese, "", "1º de maio", "primeiro de maio"),
        ] { assert_eq!(one(text, before, language), want); }
    }
}
