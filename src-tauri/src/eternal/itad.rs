//! IsThereAnyDeal prices for Steam store games: the best current deal across shops and the lowest
//! price on record. Uses the free API key Vonn enters in Settings (kept in Windows' Credential
//! Manager, src/eternal/vault.rs); with no key nothing is asked. Answers are kept 6 hours per game.

use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

const API: &str = "https://api.isthereanydeal.com";
const KEEP: Duration = Duration::from_secs(6 * 3600);

#[derive(Clone, Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Deal {
    pub shop: String,
    pub price: String,
    pub regular: Option<String>,
    pub cut: u32,
    /// Core 1.3.0: the amount, to compare shops, and IsThereAnyDeal's link to the shop's page (never sent to the
    /// frontend: Buy asks Rust to open it, src-tauri/src/eternal/buy.rs).
    pub amount: f64,
    #[serde(skip)]
    pub url: Option<String>,
}

#[derive(Clone, Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Prices {
    /// The cheapest current deal, any shop.
    pub best: Option<Deal>,
    /// Steam's own current price, when IsThereAnyDeal lists it.
    pub steam: Option<Deal>,
    /// The lowest price on record, any shop.
    pub lowest: Option<String>,
    /// The cheapest current deal at an official shop that sells Steam keys (Buy's "Cheapest • <shop>"; since
    /// Core 1.4.0 never GOG or Epic, which don't sell Steam keys: keyshops.rs).
    pub store: Option<Deal>,
    /// Core 1.4.0: every Steam-key shop's current deal, cheapest first, under Core's name for the shop.
    pub stores: Vec<Deal>,
}

static CACHE: LazyLock<Mutex<HashMap<(u32, String), (Instant, Option<Prices>)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| reqwest::Client::builder()
    .timeout(Duration::from_secs(12)).user_agent("Core (Eternal)").build().unwrap_or_default());

fn money(value: &Value) -> Option<String> {
    let amount = value.get("amount")?.as_f64()?;
    let currency = value.get("currency").and_then(Value::as_str).unwrap_or("USD");
    let symbol = match currency { "USD" | "CAD" | "AUD" => "$", "EUR" => "€", "GBP" => "£", "JPY" => "¥", _ => "" };
    Some(if symbol.is_empty() { format!("{amount:.2} {currency}") } else { format!("{symbol}{amount:.2}") })
}

fn deal(value: &Value) -> Option<(f64, Deal)> {
    let amount = value.pointer("/price/amount")?.as_f64()?;
    Some((amount, Deal {
        shop: value.pointer("/shop/name")?.as_str()?.to_string(),
        price: money(value.get("price")?)?,
        regular: value.get("regular").and_then(money),
        cut: value.get("cut").and_then(Value::as_u64).unwrap_or(0) as u32,
        amount,
        url: value.get("url").and_then(Value::as_str).filter(|url| url.starts_with("https://")).map(str::to_string),
    }))
}

/// Reads one game's entry of /games/prices/v3.
fn prices_of(entry: &Value) -> Prices {
    let deals: Vec<(f64, Deal)> = entry.get("deals").and_then(Value::as_array).into_iter().flatten().filter_map(deal).collect();
    let best = deals.iter().min_by(|a, b| a.0.total_cmp(&b.0)).map(|(_, deal)| deal.clone());
    let steam = deals.iter().find(|(_, deal)| deal.shop == "Steam").map(|(_, deal)| deal.clone());
    let lowest = entry.pointer("/historyLow/all").and_then(money);
    let mut stores: Vec<Deal> = deals.iter().filter_map(|(_, deal)| super::keyshops::steam_key_store(&deal.shop)
        .map(|shown| Deal { shop: shown.to_string(), ..deal.clone() })).collect();
    stores.sort_by(|a, b| a.amount.total_cmp(&b.amount));
    // One row per shop (IsThereAnyDeal lists GamesPlanet once per region).
    let mut seen = std::collections::HashSet::new();
    stores.retain(|deal| seen.insert(deal.shop.clone()));
    let store = stores.first().cloned();
    Prices { best, steam, lowest, store, stores }
}

async fn ask(appid: u32, country: &str, key: &str) -> Result<Option<Prices>, String> {
    const UNREACHABLE: &str = "Couldn't reach IsThereAnyDeal";
    let lookup: Value = CLIENT.get(format!("{API}/games/lookup/v1")).query(&[("key", key), ("appid", &appid.to_string())])
        .send().await.map_err(|_| UNREACHABLE)?
        .error_for_status().map_err(|error| if error.status().is_some_and(|s| s.as_u16() == 401 || s.as_u16() == 403) { "IsThereAnyDeal didn't accept the key" } else { UNREACHABLE })?
        .json().await.map_err(|_| UNREACHABLE)?;
    let Some(id) = lookup.pointer("/game/id").and_then(Value::as_str).filter(|_| lookup.get("found").and_then(Value::as_bool) != Some(false)) else { return Ok(None) };
    let answer: Value = CLIENT.post(format!("{API}/games/prices/v3")).query(&[("key", key), ("country", country)])
        .json(&[id]).send().await.map_err(|_| UNREACHABLE)?
        .error_for_status().map_err(|_| UNREACHABLE)?
        .json().await.map_err(|_| UNREACHABLE)?;
    Ok(answer.as_array().and_then(|list| list.iter().find(|entry| entry.get("id").and_then(Value::as_str) == Some(id))).map(prices_of))
}

/// Prices for a Steam app. Ok(None) without a key, or when IsThereAnyDeal doesn't know the game.
pub async fn prices(appid: u32, country: &str) -> Result<Option<Prices>, String> {
    let country: String = country.chars().filter(char::is_ascii_alphabetic).take(2).collect::<String>().to_uppercase();
    let country = if country.len() == 2 { country } else { "US".into() };
    if let Some((at, kept)) = CACHE.lock().ok().and_then(|cache| cache.get(&(appid, country.clone())).cloned()) {
        if at.elapsed() < KEEP { return Ok(kept); }
    }
    let Some(key) = super::vault::get("itad-key") else { return Ok(None) };
    let found = ask(appid, &country, &key).await?;
    if let Ok(mut cache) = CACHE.lock() { cache.insert((appid, country), (Instant::now(), found.clone())); }
    Ok(found)
}

/// What was last read for a game, any country (Buy opens the chosen store's page from it).
pub fn kept(appid: u32) -> Option<Prices> {
    CACHE.lock().ok()?.iter().filter(|((id, _), _)| *id == appid).max_by_key(|(_, (at, _))| *at).and_then(|(_, (_, found))| found.clone())
}

#[cfg(test)]
mod tests {
    #[test]
    fn best_steam_and_lowest() {
        let entry = serde_json::json!({"id": "x", "historyLow": {"all": {"amount": 4.99, "currency": "USD"}},
            "deals": [
                {"shop": {"id": 61, "name": "Steam"}, "price": {"amount": 19.99, "currency": "USD"}, "regular": {"amount": 39.99, "currency": "USD"}, "cut": 50},
                {"shop": {"id": 35, "name": "GOG"}, "price": {"amount": 14.99, "currency": "USD"}, "regular": {"amount": 39.99, "currency": "USD"}, "cut": 63}]});
        let prices = super::prices_of(&entry);
        assert_eq!(prices.best.as_ref().map(|d| d.shop.as_str()), Some("GOG"));
        assert_eq!(prices.steam.as_ref().map(|d| d.price.as_str()), Some("$19.99"));
        assert_eq!(prices.lowest.as_deref(), Some("$4.99"));
        // GOG sells no Steam keys: it never becomes Buy's cheapest store.
        assert_eq!(prices.store, None);
        let entry = serde_json::json!({"id": "x", "deals": [
            {"shop": {"id": 36, "name": "GreenManGaming"}, "price": {"amount": 23.99, "currency": "USD"}, "cut": 40},
            {"shop": {"id": 37, "name": "Humble Store"}, "price": {"amount": 24.49, "currency": "USD"}, "cut": 39},
            {"shop": {"id": 35, "name": "GOG"}, "price": {"amount": 14.99, "currency": "USD"}, "cut": 63}]});
        let prices = super::prices_of(&entry);
        assert_eq!(prices.store.as_ref().map(|d| d.shop.as_str()), Some("Green Man Gaming"));
        assert_eq!(prices.stores.iter().map(|d| d.shop.as_str()).collect::<Vec<_>>(), ["Green Man Gaming", "Humble"]);
    }
}
