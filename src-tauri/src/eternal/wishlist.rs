//! The player's Steam wishlist, as a shelf in the Steam store: Steam's public wishlist API for the
//! account signed in to the Steam client, in the player's own order. A private wishlist reads empty.

use crate::model::Game;
use serde_json::Value;

const WISHLIST: &str = "https://api.steampowered.com/IWishlistService/GetWishlist/v1/";

/// App ids in the wishlist's order (Steam's priority, then date added).
fn ordered_ids(answer: &Value) -> Vec<u32> {
    let mut items: Vec<(u64, u64, u32)> = answer.pointer("/response/items").and_then(Value::as_array).into_iter().flatten()
        .filter_map(|item| Some((
            item.get("priority").and_then(Value::as_u64).unwrap_or(u64::MAX),
            item.get("date_added").and_then(Value::as_u64).unwrap_or(0),
            item.get("appid")?.as_u64()?.try_into().ok()?,
        )))
        .collect();
    items.sort_by_key(|(priority, added, _)| (*priority, std::cmp::Reverse(*added)));
    let mut seen = std::collections::HashSet::new();
    items.into_iter().map(|(_, _, appid)| appid).filter(|appid| seen.insert(*appid)).collect()
}

/// The wishlist's games as store entries. Err only when Steam couldn't be reached or nobody is signed in.
pub async fn games(language: &str) -> Result<Vec<Game>, String> {
    let (steam_id, _) = crate::library::steam_user().ok_or("Sign in to Steam to see your wishlist")?;
    let answer = crate::art::get_json(crate::art::client().get(WISHLIST).query(&[("steamid", steam_id.to_string())]))
        .await.ok_or("Couldn't reach Steam")?;
    let ids: Vec<u32> = ordered_ids(&answer).into_iter().take(300).collect();
    if ids.is_empty() { return Ok(Vec::new()); }
    let names = crate::steam_store::genre_names(language).await.unwrap_or_default();
    let mut games = crate::steam_store::games_of(&ids, language, &names).await.ok_or("Couldn't reach Steam")?;
    games.sort_by_key(|game| ids.iter().position(|id| Some(*id) == game.steam_app_id));
    for game in &mut games { game.tags.push("wishlist".into()); }
    Ok(games)
}

#[cfg(test)]
mod tests {
    #[test]
    fn wishlist_keeps_steams_order() {
        let answer = serde_json::json!({"response": {"items": [
            {"appid": 30, "priority": 2, "date_added": 5}, {"appid": 10, "priority": 0, "date_added": 1},
            {"appid": 20, "priority": 1, "date_added": 9}, {"appid": 40, "date_added": 3}]}});
        assert_eq!(super::ordered_ids(&answer), vec![10, 20, 30, 40]);
    }
}
