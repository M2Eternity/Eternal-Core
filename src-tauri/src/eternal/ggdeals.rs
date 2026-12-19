//! gg.deals prices for Steam games (Core 1.3.0): the cheapest official store and the cheapest key shop right
//! now, and the lowest of each on record, from gg.deals' public prices API by Steam app id. Uses the free key
//! Vonn types in Settings › Accounts (kept in Windows' Credential Manager, vault.rs); with no key gg.deals is
//! skipped. Answers are kept 6 hours per game and region. The key never reaches the log.
//!
//! API: GET https://api.gg.deals/v1/prices/by-steam-app-id/?ids=<up to 100>&key=<key>&region=<region>
//! answering `{ "success": true, "data": { "<appid>": { "title", "url", "prices": { "currentRetail",
//! "currentKeyshops", "historicalRetail", "historicalKeyshops", "currency" } } | null } }`.

use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

const API: &str = "https://api.gg.deals/v1/prices/by-steam-app-id/";
const KEEP: Duration = Duration::from_secs(6 * 3600);

#[derive(Clone, Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Prices {
    /// The cheapest official store right now (Steam included), as text in the region's currency.
    pub retail: Option<String>,
    pub retail_amount: Option<f64>,
    /// The cheapest key shop right now.
    pub keys: Option<String>,
    pub keys_amount: Option<f64>,
    pub lowest_retail: Option<String>,
    pub lowest_keys: Option<String>,
    /// gg.deals' page for the game (its shop list), opened by Buy; never sent to the frontend.
    #[serde(skip)]
    pub url: Option<String>,
}

static CACHE: LazyLock<Mutex<HashMap<(u32, String), (Instant, Option<Prices>)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| reqwest::Client::builder()
    .timeout(Duration::from_secs(12)).user_agent("Core (Eternal)").build().unwrap_or_default());

/// A price field, as text or a number.
fn amount(value: Option<&Value>) -> Option<f64> {
    let value = value?;
    value.as_f64().or_else(|| value.as_str().and_then(|text| text.trim().parse::<f64>().ok())).filter(|amount| amount.is_finite() && *amount >= 0.0)
}

fn money(amount: f64, currency: &str) -> String {
    let symbol = match currency { "USD" | "CAD" | "AUD" => "$", "EUR" => "€", "GBP" => "£", "JPY" => "¥", _ => "" };
    if symbol.is_empty() { format!("{amount:.2} {currency}") } else { format!("{symbol}{amount:.2}") }
}

/// One game's entry in `data`.
fn prices_of(entry: &Value) -> Option<Prices> {
    let prices = entry.get("prices")?;
    let currency = prices.get("currency").and_then(Value::as_str).unwrap_or("USD");
    let currency: String = currency.chars().filter(char::is_ascii_alphabetic).take(3).collect();
    let text = |key: &str| amount(prices.get(key)).map(|value| money(value, &currency));
    let url = entry.get("url").and_then(Value::as_str)
        .filter(|url| url.starts_with("https://gg.deals/") && !url.contains(char::is_whitespace)).map(str::to_string);
    let found = Prices {
        retail: text("currentRetail"),
        retail_amount: amount(prices.get("currentRetail")),
        keys: text("currentKeyshops"),
        keys_amount: amount(prices.get("currentKeyshops")),
        lowest_retail: text("historicalRetail"),
        lowest_keys: text("historicalKeyshops"),
        url,
    };
    (found.retail.is_some() || found.keys.is_some()).then_some(found)
}

/// gg.deals' regions are country codes in lower case; the euro countries share "eu".
fn region_of(country: &str) -> String {
    const EURO: &[&str] = &["at", "be", "cy", "de", "ee", "es", "fi", "fr", "gr", "hr", "ie", "it", "lt", "lu", "lv", "mt", "nl", "pt", "si", "sk"];
    let country = country.to_ascii_lowercase();
    if EURO.contains(&country.as_str()) { "eu".into() } else if country.len() == 2 { country } else { "us".into() }
}

async fn ask(appid: u32, region: &str, key: &str) -> Result<Option<Prices>, String> {
    const UNREACHABLE: &str = "Couldn't reach gg.deals";
    let answer: Value = CLIENT.get(API).query(&[("ids", appid.to_string().as_str()), ("key", key), ("region", region)])
        .send().await.map_err(|_| UNREACHABLE)?
        .error_for_status().map_err(|error| if error.status().is_some_and(|s| s.as_u16() == 401 || s.as_u16() == 403) { "gg.deals didn't accept the key" } else { UNREACHABLE })?
        .json().await.map_err(|_| UNREACHABLE)?;
    if answer.get("success").and_then(Value::as_bool) == Some(false) { return Err(UNREACHABLE.into()); }
    Ok(answer.pointer(&format!("/data/{appid}")).filter(|entry| !entry.is_null()).and_then(prices_of))
}

/// Prices for a Steam app. Ok(None) without a key, or when gg.deals doesn't know the game.
pub async fn prices(appid: u32, country: &str) -> Result<Option<Prices>, String> {
    let region = region_of(country);
    if let Some((at, kept)) = CACHE.lock().ok().and_then(|cache| cache.get(&(appid, region.clone())).cloned()) {
        if at.elapsed() < KEEP { return Ok(kept); }
    }
    let Some(key) = super::vault::get("ggdeals-key") else { return Ok(None) };
    let found = ask(appid, &region, &key).await?;
    if let Ok(mut cache) = CACHE.lock() { cache.insert((appid, region), (Instant::now(), found.clone())); }
    Ok(found)
}

/// What was last read for a game, any region (Buy opens its page).
pub fn kept(appid: u32) -> Option<Prices> {
    CACHE.lock().ok()?.iter().filter(|((id, _), _)| *id == appid).max_by_key(|(_, (at, _))| *at).and_then(|(_, (_, found))| found.clone())
}

#[cfg(test)]
mod tests {
    #[test]
    fn reads_retail_and_key_prices() {
        let entry = serde_json::json!({"title": "Portal 2", "url": "https://gg.deals/game/portal-2/",
            "prices": {"currentRetail": "9.99", "currentKeyshops": "1.50", "historicalRetail": "0.99", "historicalKeyshops": 0.5, "currency": "USD"}});
        let prices = super::prices_of(&entry).unwrap();
        assert_eq!(prices.retail.as_deref(), Some("$9.99"));
        assert_eq!(prices.keys_amount, Some(1.5));
        assert_eq!(prices.lowest_keys.as_deref(), Some("$0.50"));
        assert_eq!(prices.url.as_deref(), Some("https://gg.deals/game/portal-2/"));
        assert!(super::prices_of(&serde_json::json!({"prices": {"currency": "USD"}})).is_none());
        assert_eq!(super::region_of("DE"), "eu");
        assert_eq!(super::region_of("GB"), "gb");
    }
}
