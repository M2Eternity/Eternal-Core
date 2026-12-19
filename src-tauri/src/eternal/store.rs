//! Steam store additions: release dates for the store's tiles (the Coming soon shelf shows when), and since
//! Core 1.3.0 the facts the storefront sorts and filters by, as tags on each store game (no change to
//! Aster's Game): `review:<score>:<percent>:<label>`, `deck:<category>` and `was:<price before the discount>`.

use serde_json::Value;
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

/// Steam's price before the discount, per app, from the same answer as the price itself (the player's store).
static WAS: LazyLock<Mutex<HashMap<u32, String>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// Keeps `initial_formatted` of a `price_overview` that has a discount.
pub(crate) fn remember_was(appid: u32, price: &Value) {
    let discounted = price.get("discount_percent").and_then(Value::as_u64).unwrap_or(0) > 0;
    let Some(initial) = price.get("initial_formatted").and_then(Value::as_str).filter(|text| discounted && !text.is_empty()) else { return };
    if let Ok(mut was) = WAS.lock() {
        if was.len() > 20_000 { was.clear(); }
        was.insert(appid, initial.to_string());
    }
}

/// Plain text for a tag: no separators or control characters.
fn tag_text(text: &str) -> String {
    text.chars().filter(|ch| !ch.is_control()).map(|ch| if ch == ':' { ' ' } else { ch }).take(60).collect::<String>().trim().to_string()
}

/// Steam Deck: 1 unsupported, 2 playable, 3 verified (a number, or the enum's name in some answers).
fn deck_category(value: &Value) -> Option<u64> {
    value.as_u64().or_else(|| value.as_str().and_then(|name| {
        let name = name.to_ascii_lowercase();
        if name.ends_with("verified") { Some(3) } else if name.ends_with("playable") { Some(2) } else if name.ends_with("unsupported") { Some(1) } else { None }
    }))
}

/// The tags above for one GetItems store item (asked with include_reviews and include_platforms).
pub(crate) fn tag_extras(item: &Value, appid: u32, tags: &mut Vec<String>) {
    if let Some(summary) = item.pointer("/reviews/summary_filtered").or_else(|| item.pointer("/reviews/summary_unfiltered")) {
        let score = summary.get("review_score").and_then(Value::as_u64).unwrap_or(0);
        let percent = summary.get("percent_positive").and_then(Value::as_u64).unwrap_or(0);
        let count = summary.get("review_count").and_then(Value::as_u64).unwrap_or(0);
        let label = summary.get("review_score_label").and_then(Value::as_str).map(tag_text).unwrap_or_default();
        if score > 0 && count > 0 { tags.push(format!("review:{score}:{percent}:{label}")); }
    }
    if let Some(deck) = item.pointer("/platforms/steam_deck_compat_category").and_then(deck_category).filter(|deck| *deck > 0) {
        tags.push(format!("deck:{deck}"));
    }
    if let Some(was) = WAS.lock().ok().and_then(|was| was.get(&appid).cloned()) {
        tags.push(format!("was:{}", tag_text(&was)));
    }
}

/// From a GetItems store item (asked with include_release): the release date as "YYYY-MM-DD",
/// "YYYY-MM" or "YYYY", and for a game not out yet a label for its tag `coming:<label>`, written
/// as precisely as Steam allows ("2026-07-15", "2026-07", "Q3 2026", "2026"; none for "TBA").
pub(crate) fn release_of(item: &Value) -> (Option<String>, Option<String>) {
    let Some(release) = item.get("release") else { return (None, None) };
    let coming = release.get("is_coming_soon").and_then(Value::as_bool).unwrap_or(false);
    let display = release.get("coming_soon_display").and_then(Value::as_str).unwrap_or("date_full");
    let stamp = release.get("steam_release_date").or_else(|| release.get("original_release_date"))
        .and_then(|value| value.as_i64().or_else(|| value.as_str().and_then(|s| s.parse().ok())))
        .filter(|stamp| *stamp > 0);
    let Some(date) = stamp.and_then(|stamp| time::OffsetDateTime::from_unix_timestamp(stamp).ok()) else { return (None, None) };
    let (year, month, day) = (date.year(), u8::from(date.month()), date.day());
    let (release_date, label) = match display {
        "date_year" => (format!("{year}"), Some(format!("{year}"))),
        "date_quarter" => (format!("{year}-{month:02}"), Some(format!("Q{} {year}", (month - 1) / 3 + 1))),
        "date_month" => (format!("{year}-{month:02}"), Some(format!("{year}-{month:02}"))),
        "text_comingsoon" | "text_tba" => (format!("{year}-{month:02}-{day:02}"), None),
        _ => (format!("{year}-{month:02}-{day:02}"), Some(format!("{year}-{month:02}-{day:02}"))),
    };
    (Some(release_date), if coming { label } else { None })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn coming_soon_dates_follow_steams_precision() {
        let item = json!({"release": {"is_coming_soon": true, "steam_release_date": 1_784_073_600, "coming_soon_display": "date_quarter"}});
        assert_eq!(release_of(&item).1.as_deref(), Some("Q3 2026"));
        let out = json!({"release": {"steam_release_date": 1_700_000_000}});
        assert_eq!(release_of(&out), (Some("2023-11-14".into()), None));
    }

    #[test]
    fn reviews_deck_and_the_price_before_the_discount_become_tags() {
        remember_was(9_999_001, &json!({"discount_percent": 75, "initial_formatted": "$29.99", "final_formatted": "$7.49"}));
        remember_was(9_999_002, &json!({"discount_percent": 0, "initial_formatted": "$9.99"}));
        let item = json!({"reviews": {"summary_filtered": {"review_count": 900, "percent_positive": 97, "review_score": 9, "review_score_label": "Overwhelmingly Positive"}},
            "platforms": {"steam_deck_compat_category": 3}});
        let mut tags = Vec::new();
        tag_extras(&item, 9_999_001, &mut tags);
        assert_eq!(tags, ["review:9:97:Overwhelmingly Positive", "deck:3", "was:$29.99"]);
        let mut none = Vec::new();
        tag_extras(&json!({}), 9_999_002, &mut none);
        assert!(none.is_empty());
    }
}
