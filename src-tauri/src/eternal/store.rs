//! Steam store additions: release dates for the store's tiles (the Coming soon shelf shows when).

use serde_json::Value;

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
}
