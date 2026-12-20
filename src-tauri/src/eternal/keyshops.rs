//! Who Buy sends Vonn to (Core 1.4.0, signed off 20 Dec).
//!
//! - "Cheapest • <shop>" only lists official shops that sell Steam keys (Humble, Green Man Gaming, Fanatical,
//!   GamesPlanet, WinGameStore, IndieGala). GOG and Epic sell their own copies, not Steam keys, so they're out.
//! - "Key Site • <site>" adds each key site's usual fees from Core's own table, labelled as estimates: the site
//!   shows the final total before anyone pays.
//!
//! Also the price reader shared by the gg.deals page reader (ggdeals_page.rs).

/// The official Steam-key shops, by a lower-case, letters-and-digits form of the names IsThereAnyDeal and gg.deals
/// use ("GreenManGaming", "Green Man Gaming", "GamesPlanet US", "Humble Store", "IndieGala Store"…), and the name
/// Core shows.
const STEAM_KEY_STORES: &[(&str, &str)] = &[
    ("humble", "Humble"),
    ("greenmangaming", "Green Man Gaming"),
    ("fanatical", "Fanatical"),
    ("gamesplanet", "GamesPlanet"),
    ("wingamestore", "WinGameStore"),
    ("indiegala", "IndieGala"),
];

fn plain(name: &str) -> String {
    name.chars().filter(char::is_ascii_alphanumeric).collect::<String>().to_ascii_lowercase()
}

/// Core's name for an official shop that sells Steam keys; None for any other shop (Steam, GOG, Epic…).
/// "Humble Bundle" and "Humble Store" both count; "Humble Choice" (a subscription) doesn't.
pub fn steam_key_store(name: &str) -> Option<&'static str> {
    let name = plain(name);
    if name.contains("choice") { return None; }
    STEAM_KEY_STORES.iter().find(|(key, _)| name.starts_with(key)).map(|(_, shown)| *shown)
}

/// A key site's usual fees, as a share of the price plus a fixed part, in the price's currency. Estimates kept by
/// Core: payment and service fees at checkout, for a card payment, as the sites listed them in December 2026.
/// Sites not listed here count as no fee (the total says "fees not known").
const KEY_SITE_FEES: &[(&str, &str, f64, f64)] = &[
    // (plain name, shown name, percent, fixed)
    ("eneba", "Eneba", 5.0, 0.99),
    ("instantgaming", "Instant Gaming", 0.0, 0.0),
    ("yuplay", "Yuplay", 0.0, 0.0),
    ("g2a", "G2A", 6.5, 0.99),
    ("kinguin", "Kinguin", 6.0, 0.99),
    ("gamivo", "Gamivo", 4.5, 0.49),
    ("k4g", "K4G", 3.0, 0.49),
    ("cdkeys", "CDKeys", 0.0, 0.0),
    ("hrkgame", "HRK Game", 3.0, 0.0),
    ("driffle", "Driffle", 5.0, 0.49),
    ("gameseal", "GameSeal", 4.0, 0.49),
    ("mmoga", "MMOGA", 0.0, 0.0),
    ("gamesdeal", "GamesDeal", 3.0, 0.0),
    ("difmark", "Difmark", 4.0, 0.0),
    ("allyouplay", "AllYouPlay", 0.0, 0.0),
    ("2game", "2Game", 0.0, 0.0),
];

/// A key site's shown name and its fees on a price, rounded to cents: (total, fees, known).
pub fn with_fees(site: &str, amount: f64) -> (f64, f64, bool) {
    let name = plain(site);
    match KEY_SITE_FEES.iter().find(|(key, ..)| name.starts_with(key)) {
        Some((_, _, percent, fixed)) => {
            let fees = if *percent == 0.0 && *fixed == 0.0 { 0.0 } else { round(amount * percent / 100.0 + fixed) };
            (round(amount + fees), fees, true)
        }
        None => (round(amount), 0.0, false),
    }
}

/// The name Core shows for a key site (the table's spelling when it knows the site).
pub fn key_site_name(site: &str) -> String {
    let name = plain(site);
    KEY_SITE_FEES.iter().find(|(key, ..)| name.starts_with(key)).map(|(_, shown, ..)| (*shown).to_string())
        .unwrap_or_else(|| site.trim().chars().take(40).collect())
}

fn round(value: f64) -> f64 { (value * 100.0).round() / 100.0 }

/// A price as a number, from a shop's text ("$7.49", "7,49€", "1.299,00 ₽", "¥ 1,980", "~$19.86").
pub fn amount_of(text: &str) -> Option<f64> {
    let digits: String = text.chars().filter(|c| c.is_ascii_digit() || *c == '.' || *c == ',').collect();
    let digits = digits.trim_matches(|c| c == '.' || c == ',');
    if !digits.chars().any(|c| c.is_ascii_digit()) { return None; }
    let at = digits.rfind(['.', ',']);
    // A separator followed by exactly two digits is the decimal point; otherwise it groups thousands.
    let decimals = at.filter(|at| digits.len() - at - 1 == 2);
    let (whole, cents) = match decimals { Some(at) => (&digits[..at], &digits[at + 1..]), None => (digits, "0") };
    let whole: String = whole.chars().filter(char::is_ascii_digit).collect();
    format!("{}.{cents}", if whole.is_empty() { "0" } else { whole.as_str() }).parse::<f64>().ok().filter(|value| value.is_finite())
}

/// An amount written like a sample price from the same page ("$19.86" → "$21.73"; "19,86 €" → "21,73 €").
pub fn like(sample: &str, amount: f64) -> String {
    let sample = sample.trim();
    let comma = sample.rfind(',').is_some_and(|at| sample.len() - at - 1 == 2 || sample[at + 1..].chars().take_while(char::is_ascii_digit).count() == 2);
    let number = format!("{amount:.2}");
    let number = if comma { number.replace('.', ",") } else { number };
    let first = sample.find(|c: char| c.is_ascii_digit()).unwrap_or(0);
    let last = sample.rfind(|c: char| c.is_ascii_digit()).map(|at| at + 1).unwrap_or(sample.len());
    format!("{}{number}{}", &sample[..first], &sample[last..]).trim().replace('~', "")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_steam_key_shops_count_as_official() {
        assert_eq!(steam_key_store("GreenManGaming"), Some("Green Man Gaming"));
        assert_eq!(steam_key_store("Green Man Gaming"), Some("Green Man Gaming"));
        assert_eq!(steam_key_store("Humble Store"), Some("Humble"));
        assert_eq!(steam_key_store("GamesPlanet UK"), Some("GamesPlanet"));
        assert_eq!(steam_key_store("IndieGala Store"), Some("IndieGala"));
        assert_eq!(steam_key_store("Humble Choice"), None);
        assert_eq!(steam_key_store("GOG"), None);
        assert_eq!(steam_key_store("Epic Game Store"), None);
        assert_eq!(steam_key_store("Steam"), None);
    }

    #[test]
    fn key_site_fees_are_added() {
        let (total, fees, known) = with_fees("Eneba", 17.99);
        assert!(known);
        assert_eq!(fees, 1.89);
        assert_eq!(total, 19.88);
        assert_eq!(with_fees("Instant Gaming", 20.45), (20.45, 0.0, true));
        assert_eq!(with_fees("Some New Site", 9.5), (9.5, 0.0, false));
        assert_eq!(key_site_name("instant-gaming.com"), "Instant Gaming");
    }

    #[test]
    fn prices_read_and_write_in_the_page_currency() {
        assert_eq!(amount_of("$7.49"), Some(7.49));
        assert_eq!(amount_of("7,49€"), Some(7.49));
        assert_eq!(amount_of("1.299,00 ₽"), Some(1299.0));
        assert_eq!(amount_of("¥ 1,980"), Some(1980.0));
        assert_eq!(amount_of("Free"), None);
        assert_eq!(like("$19.86", 21.7), "$21.70");
        assert_eq!(like("19,86 €", 21.7), "21,70 €");
        assert_eq!(like("~$1.00", 2.5), "$2.50");
    }
}
