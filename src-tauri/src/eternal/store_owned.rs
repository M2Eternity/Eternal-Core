#![cfg_attr(not(windows), allow(dead_code))]
//! Core 2.5.0 (the 2.4.0 tour, "We need to perfect buying games"): what the Steam account owns right now, for Buy's
//! after-buy check. Steam's owned-games list (steam_owns, 1.4.0) never lists DLC and can lag a purchase by minutes;
//! the store's own list (dynamicstore/userdata, which the DLC page already reads through Core's Steam web sign-in,
//! steam_web_read.rs) lists games, DLC and packages within seconds of paying, and the wishlist with them.
//!
//! The frontend asks every 10 s while Core's store window is open and for 10 minutes after it closes
//! (storefront/afterBuy.ts). Each answer is only "which of these ids", never the whole list, and nothing of it is
//! logged but counts and the asked ids.
//!
//! Core 4.1.1 (his 4.1.0 tour: "Path of Exile 2 added to library but could only be found after library refresh"): the library is
//! made from Steam's owned-games list, which still held the old 1710 games 62 seconds after he paid, so the rescan that
//! follows a purchase found nothing. A game this check has just seen as owned now joins that list (`add_bought`, called by the
//! rescan in lib.rs) under the name in Steam's own cache, until Steam's list has it too.

use serde::Serialize;
use serde_json::Value;
use std::sync::Mutex;

/// Games seen as owned by the store this run that Steam's owned-games list didn't have yet: app id and name.
static BOUGHT: Mutex<Vec<(u32, String)>> = Mutex::new(Vec::new());

/// The name of a game in Steam's app info, or None for anything that isn't a game (DLC, a tool, a soundtrack).
fn game_name(entry: &Value) -> Option<String> {
    let text = |key: &str| entry.pointer(&format!("/appinfo/common/{key}")).and_then(Value::as_str).map(str::trim).filter(|text| !text.is_empty());
    if !text("type")?.eq_ignore_ascii_case("game") { return None; }
    text("name").map(str::to_owned)
}

/// The bought games joined to Steam's list. One the list has by now is forgotten.
fn join(list: &mut Vec<crate::accounts::OwnedSteam>, bought: &mut Vec<(u32, String)>) -> usize {
    bought.retain(|(appid, _)| !list.iter().any(|game| game.appid == *appid));
    let fresh: Vec<crate::accounts::OwnedSteam> = bought.iter()
        .filter_map(|(appid, name)| serde_json::from_value(serde_json::json!({ "appid": appid, "name": name, "minutes": 0, "lastPlayed": 0 })).ok()).collect();
    let added = fresh.len();
    list.extend(fresh);
    added
}

/// Called by the library's rescan with the owned list Steam just gave.
pub fn add_bought(list: &mut Vec<crate::accounts::OwnedSteam>) {
    let Ok(mut bought) = BOUGHT.lock() else { return };
    let added = join(list, &mut bought);
    if added > 0 { crate::log::info(&format!("[core] buy: {added} just bought joined the library ahead of Steam's own list")); }
}

/// Keeps what the store says is owned now, for the next rescan.
#[cfg(windows)]
async fn remember(apps: Vec<u32>) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        for appid in apps {
            if BOUGHT.lock().is_ok_and(|bought| bought.iter().any(|(id, _)| *id == appid)) { continue; }
            let Some(name) = super::steam_size::entry(appid).as_ref().and_then(game_name) else { continue };
            if let Ok(mut bought) = BOUGHT.lock() { bought.push((appid, name)); }
        }
    }).await;
}

#[derive(Serialize, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct OwnedNow {
    /// The asked app ids (games and DLC) the account owns.
    pub apps: Vec<u32>,
    /// The asked package ids (bundles) the account owns.
    pub packages: Vec<u32>,
    /// The asked app ids on the wishlist.
    pub wishlist: Vec<u32>,
}

fn ids(value: &Value, key: &str) -> Vec<u32> {
    value[key].as_array().into_iter().flatten().filter_map(Value::as_u64).filter_map(|id| u32::try_from(id).ok()).collect()
}

/// Which of the asked ids the store's list holds. None when the list came back empty (signed out) or unreadable,
/// which the frontend counts as "can't tell yet", never as "not owned".
pub fn pick(body: &str, apps: &[u32], packages: &[u32]) -> Option<OwnedNow> {
    let value: Value = serde_json::from_str(body).ok()?;
    let (owned_apps, owned_packages, wishlist) = (ids(&value, "rgOwnedApps"), ids(&value, "rgOwnedPackages"), ids(&value, "rgWishlist"));
    if owned_apps.is_empty() && owned_packages.is_empty() { return None; }
    Some(OwnedNow {
        apps: apps.iter().copied().filter(|id| owned_apps.contains(id)).collect(),
        packages: packages.iter().copied().filter(|id| owned_packages.contains(id)).collect(),
        wishlist: apps.iter().copied().filter(|id| wishlist.contains(id)).collect(),
    })
}

/// Reads the store's list once with Core's Steam web sign-in.
pub async fn now(app: &tauri::AppHandle, apps: Vec<u32>, packages: Vec<u32>) -> Option<OwnedNow> {
    let apps: Vec<u32> = apps.into_iter().filter(|id| *id > 0).take(200).collect();
    let packages: Vec<u32> = packages.into_iter().filter(|id| *id > 0).take(50).collect();
    #[cfg(windows)]
    {
        let body = match super::steam_web_read::read(app, super::steam_web_read::Page::OwnedIds).await {
            Ok(body) => body,
            Err(why) => { crate::log::info(&format!("[core] buy: owned list unread ({why})")); return None; }
        };
        let found = pick(&body, &apps, &packages);
        match &found {
            Some(found) => crate::log::info(&format!("[core] buy: owned check: {} of {} asked owned{}", found.apps.len() + found.packages.len(),
                apps.len() + packages.len(), if found.apps.is_empty() && found.packages.is_empty() { "" } else { " now" })),
            None => crate::log::info("[core] buy: owned check: the store's list came back empty (signed out?)"),
        }
        if let Some(found) = found.as_ref().filter(|found| !found.apps.is_empty()) { remember(found.apps.clone()).await; }
        found
    }
    #[cfg(not(windows))]
    { let _ = (app, apps, packages); None }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_only_the_asked_ids() {
        let body = r#"{"rgOwnedApps":[10,20,1145360],"rgOwnedPackages":[54029],"rgWishlist":[400,500]}"#;
        assert_eq!(pick(body, &[20, 30, 400], &[54029, 1]), Some(OwnedNow { apps: vec![20], packages: vec![54029], wishlist: vec![400] }));
    }

    #[test]
    fn a_game_just_bought_is_in_the_library_until_steams_list_has_it() {
        let owned = |appid: u32, name: &str| serde_json::from_value::<crate::accounts::OwnedSteam>(
            serde_json::json!({ "appid": appid, "name": name, "minutes": 5, "lastPlayed": 0 })).unwrap();
        let mut bought = vec![(2694490, "Path of Exile 2".to_string())];
        let mut list = vec![owned(10, "Counter-Strike")];
        assert_eq!(join(&mut list, &mut bought), 1);
        assert_eq!((list[1].appid, list[1].name.as_str(), list[1].family_copies), (2694490, "Path of Exile 2", 0));
        let mut later = vec![owned(10, "Counter-Strike"), owned(2694490, "Path of Exile 2")];
        assert_eq!(join(&mut later, &mut bought), 0);
        assert_eq!((later.len(), bought.len()), (2, 0));
    }

    #[test]
    fn only_a_game_joins_not_its_dlc() {
        let entry = |kind: &str| serde_json::json!({ "appinfo": { "common": { "type": kind, "name": "Path of Exile 2" } } });
        assert_eq!(game_name(&entry("Game")).as_deref(), Some("Path of Exile 2"));
        assert_eq!(game_name(&entry("DLC")), None);
        assert_eq!(game_name(&serde_json::json!({})), None);
    }

    #[test]
    fn an_empty_list_is_cant_tell_not_unowned() {
        assert_eq!(pick(r#"{"rgOwnedApps":[],"rgOwnedPackages":[]}"#, &[10], &[]), None);
        assert_eq!(pick("not json", &[10], &[]), None);
    }
}
