#![cfg_attr(not(windows), allow(dead_code))]
//! Core 1.4.0: a game's DLC in its options, and Steam's queue from Core (board T13Dlc, signed off 20 Dec).
//!
//! Every DLC Steam's store lists for the game comes from the store's public data (appdetails for the list,
//! IStoreBrowseService/GetItems for names and prices, no key). Which ones the player owns, and whether each is
//! on, comes from Steam itself, through the same UI connection Aster uses for updates (steam_update_client.rs,
//! with "Let Core run Steam updates" on): Steam's own app details (`vecDLC`) and its own switch
//! (`SetDLCEnabled`, the switch in Steam's Properties › DLC). If Steam has no such switch or doesn't take it,
//! only Steam's small Properties dialog opens, at DLC, and Core keeps the screen.
//!
//! Also here: removing a download from Steam's queue (Cancel on a downloading game), and Steam's controller
//! layout for a game (Game settings › Controller layout).

use serde::Serialize;
use serde_json::{json, Value};
use std::time::Duration;

const PAGE_GUARD: &str = "(location.origin + location.pathname) === 'https://steamloopback.host/index.html' && document.title === 'SharedJSContext'";
const ITEMS: &str = "https://api.steampowered.com/IStoreBrowseService/GetItems/v1";

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Dlc {
    pub appid: u32,
    pub name: String,
    /// Steam's price for it, formatted for the store's country ("$14.99"), when it's for sale.
    pub price: Option<String>,
    pub art: String,
    /// Owned on this account (only known through Steam's connection).
    pub owned: bool,
    /// On in Steam (installed with the game), for owned DLC.
    pub enabled: bool,
    /// Core 2.2.0: comes with the edition the player owns (Steam lists it as theirs but the store doesn't sell it on its
    /// own, or it is the store's pass that edition carries). No Buy.
    pub included: bool,
    /// Core 2.2.0: Steam counts it as owned: its switch works.
    pub switchable: bool,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DlcList {
    /// ok: ownership from Steam; off: "Let Core run Steam updates" is off; unreachable: Steam didn't answer.
    pub steam: &'static str,
    /// Steam can switch DLC from Core (its SetDLCEnabled exists).
    pub can_switch: bool,
    pub dlc: Vec<Dlc>,
}

fn art(appid: u32) -> String { format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{appid}/capsule_184x69.jpg") }

/// The DLC ids Steam's store lists for a game.
async fn store_dlc_ids(appid: u32) -> Result<Vec<u32>, String> {
    let answer = crate::art::get_json(crate::art::client().get("https://store.steampowered.com/api/appdetails")
        .query(&[("appids", appid.to_string()), ("filters", "basic".into())])).await.ok_or("Steam's store couldn't be reached")?;
    Ok(answer.pointer(&format!("/{appid}/data/dlc")).and_then(Value::as_array).into_iter().flatten()
        .filter_map(Value::as_u64).filter_map(|id| u32::try_from(id).ok()).take(300).collect())
}

/// Names and prices for these apps, in the store's own country (US when unsure).
async fn store_items(ids: &[u32], country: &str) -> Vec<(u32, String, Option<String>)> {
    let mut out = Vec::new();
    for batch in ids.chunks(100) {
        let query = json!({
            "ids": batch.iter().map(|appid| json!({ "appid": appid })).collect::<Vec<_>>(),
            "context": { "language": "english", "country_code": country },
            "data_request": { "include_basic_info": true },
        });
        let Some(answer) = crate::art::get_json(crate::art::client().get(ITEMS).query(&[("input_json", query.to_string())])).await else { continue };
        for item in answer.pointer("/response/store_items").and_then(Value::as_array).into_iter().flatten() {
            let Some(id) = item.get("appid").and_then(Value::as_u64).and_then(|id| u32::try_from(id).ok()) else { continue };
            let name = item.get("name").and_then(Value::as_str).unwrap_or_default().trim().to_owned();
            if name.is_empty() { continue; }
            let free = item.get("is_free").and_then(Value::as_bool) == Some(true);
            let price = if free { Some("Free".to_owned()) } else {
                item.pointer("/best_purchase_option/formatted_final_price").and_then(Value::as_str).map(str::to_owned)
            };
            out.push((id, name, price));
        }
    }
    out
}

/// Core 2.2.0 (2.1.0 tour: "I own the ultimate edition of marvel tokon, it says I own no dlc"): Steam's app details
/// arrive in several answers, the first often before its DLC list is filled. Core waits for the full answer: the list
/// non-empty and unchanged for 800 ms, or Steam's answers settled for 2.5 s, within 8 s. It also reports what Steam
/// answered (how many answers, the fields of each DLC entry, Steam's DLC-related calls) for the log; no secrets.
fn details_expression(appid: u32) -> String {
    format!("{PAGE_GUARD} && (async () => {{
        const apps = globalThis.SteamClient?.Apps;
        if (typeof apps?.RegisterForAppDetails !== 'function') return {{ state: 'unsupported' }};
        let details, answers = 0, changed = 0, last = '';
        const handle = apps.RegisterForAppDetails({appid}, (value) => {{
            details = value; answers += 1;
            const now = JSON.stringify((Array.isArray(value?.vecDLC) ? value.vecDLC : []).map((entry) => [entry?.appid, entry?.bEnabled]));
            if (now !== last) {{ last = now; changed = Date.now(); }}
        }});
        try {{
            const start = Date.now();
            while (Date.now() - start < 8000) {{
                const list = Array.isArray(details?.vecDLC) ? details.vecDLC : [];
                if (details && list.length > 0 && Date.now() - changed >= 800) break;
                if (details && Date.now() - changed >= 2500) break;
                await new Promise((done) => setTimeout(done, 100));
            }}
            if (!details) return {{ state: 'unreachable' }};
            const list = Array.isArray(details.vecDLC) ? details.vecDLC : [];
            const owns = (entry) => !(entry?.bOwned === false || entry?.bIsOwned === false);
            return {{ state: 'ok', canSwitch: typeof apps.SetDLCEnabled === 'function', answers,
                fields: Object.keys(list[0] ?? {{}}).slice(0, 24),
                calls: Object.keys(apps).filter((name) => /dlc|own|licen/i.test(name)).slice(0, 24),
                dlc: list.filter(owns).map((entry) => ({{ appid: Number(entry?.appid) || 0, name: String(entry?.strName || ''), enabled: entry?.bEnabled === true }})) }};
        }} finally {{
            try {{ handle?.unregister?.(); }} catch {{}}
        }}
    }})()")
}

/// Asks Steam's own switch, then reads back whether it took. `dialog`: Steam's Properties dialog at DLC instead.
fn switch_expression(appid: u32, dlc: u32, enabled: bool) -> String {
    format!("{PAGE_GUARD} && (async () => {{
        const apps = globalThis.SteamClient?.Apps;
        if (typeof apps?.SetDLCEnabled !== 'function' || typeof apps?.RegisterForAppDetails !== 'function') return {{ state: 'unsupported' }};
        let details;
        const handle = apps.RegisterForAppDetails({appid}, (value) => {{ details = value; }});
        const now = () => (Array.isArray(details?.vecDLC) ? details.vecDLC : []).find((entry) => Number(entry?.appid) === {dlc});
        try {{
            await apps.SetDLCEnabled({appid}, {dlc}, {enabled});
            const end = Date.now() + 6000;
            while (Date.now() < end) {{
                if (now() && now().bEnabled === {enabled}) return {{ state: 'ok' }};
                await new Promise((done) => setTimeout(done, 150));
            }}
            return {{ state: 'refused' }};
        }} finally {{
            try {{ handle?.unregister?.(); }} catch {{}}
        }}
    }})()")
}

fn dialog_expression(appid: u32) -> String {
    format!("{PAGE_GUARD} && (async () => {{
        const apps = globalThis.SteamClient?.Apps;
        if (typeof apps?.OpenAppSettingsDialog !== 'function') return {{ state: 'unsupported' }};
        await apps.OpenAppSettingsDialog({appid}, 'dlc');
        return {{ state: 'ok' }};
    }})()")
}

/// Removes a download from Steam's queue, the way Steam's own Downloads page does.
fn dequeue_expression(appid: u32) -> String {
    format!("{PAGE_GUARD} && (async () => {{
        const downloads = globalThis.SteamClient?.Downloads;
        if (typeof downloads?.RemoveFromDownloadList !== 'function' || typeof downloads?.RegisterForDownloadItems !== 'function') return {{ state: 'unsupported' }};
        let listed = null;
        const handle = downloads.RegisterForDownloadItems((_, lists) => {{
            const device = (Array.isArray(lists) ? lists : []).find((list) => String(list?.remote_client_id) === '0');
            listed = (Array.isArray(device?.item_data) ? device.item_data : []).some((entry) => entry?.appid === {appid});
        }});
        const until = async (test, ms) => {{
            const end = Date.now() + ms;
            while (Date.now() < end) {{ if (test()) return true; await new Promise((done) => setTimeout(done, 150)); }}
            return test();
        }};
        try {{
            await until(() => listed !== null, 3000);
            if (listed === false) return {{ state: 'ok' }};
            await downloads.RemoveFromDownloadList({appid});
            return {{ state: (await until(() => listed === false, 6000)) ? 'ok' : 'refused' }};
        }} finally {{
            try {{ handle?.unregister?.(); }} catch {{}}
        }}
    }})()")
}

/// One question to Steam over its UI connection, when "Let Core run Steam updates" is on. None: Steam didn't answer.
#[cfg(windows)]
async fn ask_steam(expression: &str, limit: Duration) -> Result<Option<Value>, &'static str> {
    if !super::steam_tools::state().remote_control { return Err("off"); }
    let owner = crate::steam_update_client::owner_or_start().await.map_err(|_| "unreachable")?;
    let ask = async {
        let socket = crate::steam_update_client::connect(owner).await?;
        crate::steam_update_client::evaluate_value(socket, expression).await
    };
    Ok(tokio::time::timeout(limit, ask).await.ok().flatten())
}

#[cfg(not(windows))]
async fn ask_steam(_expression: &str, _limit: Duration) -> Result<Option<Value>, &'static str> { Err("unreachable") }

/// Core 2.2.0: a store row that upgrades the game to another edition ("Standard – Ultimate Edition Upgrade").
fn is_upgrade(name: &str) -> bool {
    let name = name.to_lowercase();
    name.contains("upgrade") && (name.contains("edition") || name.contains("ultimate") || name.contains("deluxe") || name.contains("gold"))
}

/// Core 2.2.0: a store row that is a season, year or character pass (what an edition usually carries).
fn is_pass(name: &str) -> bool {
    let name = name.to_lowercase();
    name.split(|c: char| !c.is_alphanumeric()).any(|word| word == "pass")
}

/// Core 2.2.0: the rows as the page shows them. Owned DLC is kept even when the store has no name for it; content
/// Steam lists as owned that the store doesn't sell (an edition's own ids) marks the edition: then the store's pass
/// reads "Included with your edition" and upgrade rows go. An upgrade the player owns goes too.
fn rows(store_ids: &[u32], owned: &[(u32, String, bool)], items: &[(u32, String, Option<String>)]) -> Vec<Dlc> {
    let mut ids: Vec<u32> = owned.iter().map(|(id, ..)| *id).collect();
    for id in store_ids { if !ids.contains(id) { ids.push(*id); } }
    let edition = owned.iter().any(|(id, ..)| !store_ids.contains(id));
    let owns_upgrade = owned.iter().any(|(id, name, _)| {
        is_upgrade(name) || items.iter().any(|(item, item_name, _)| item == id && is_upgrade(item_name))
    });
    let mut dlc: Vec<Dlc> = ids.iter().filter_map(|id| {
        let from_store = items.iter().find(|(item, ..)| item == id);
        let mine = owned.iter().find(|(item, ..)| item == id);
        let name = from_store.map(|(_, name, _)| name.clone()).filter(|name| !name.is_empty())
            .or_else(|| mine.map(|(_, name, _)| name.trim().to_owned()).filter(|name| !name.is_empty())).unwrap_or_default();
        // A row with no name is kept only when it's the player's own (the page names it "Included content").
        if name.is_empty() && mine.is_none() { return None; }
        if is_upgrade(&name) && (mine.is_some() || edition || owns_upgrade) { return None; }
        let included = (mine.is_some() && !store_ids.contains(id)) || (mine.is_none() && edition && is_pass(&name));
        Some(Dlc { appid: *id, name, price: from_store.and_then(|(_, _, price)| price.clone()), art: art(*id),
            owned: mine.is_some() || included, enabled: mine.is_some_and(|(_, _, on)| *on), included, switchable: mine.is_some() })
    }).collect();
    // Owned first, then the store's order (cheapest first is the Buy sheet's job).
    dlc.sort_by_key(|dlc| !dlc.owned);
    dlc
}

/// Every DLC of the game: owned ones first (with Steam's switch), then the rest with their price.
pub async fn list(appid: u32, country: &str) -> Result<DlcList, String> {
    let country: String = country.chars().filter(char::is_ascii_alphabetic).take(2).collect::<String>().to_uppercase();
    let country = if country.len() == 2 { country } else { "US".into() };
    let store_ids = store_dlc_ids(appid).await.unwrap_or_default();
    let (steam, can_switch, owned): (&'static str, bool, Vec<(u32, String, bool)>) = match ask_steam(&details_expression(appid), Duration::from_secs(14)).await {
        Err(state) => (state, false, Vec::new()),
        Ok(Some(answer)) if answer["state"] == "ok" => {
            let owned: Vec<(u32, String, bool)> = answer["dlc"].as_array().into_iter().flatten().filter_map(|entry| {
                let id = entry["appid"].as_u64().and_then(|id| u32::try_from(id).ok()).filter(|id| *id > 0)?;
                Some((id, entry["name"].as_str().unwrap_or_default().to_owned(), entry["enabled"].as_bool() == Some(true)))
            }).collect();
            let words = |key: &str| answer[key].as_array().into_iter().flatten().filter_map(Value::as_str).collect::<Vec<_>>().join(",");
            // What Steam answered, so the DLC page can be checked against a real copy (ids and field names only).
            crate::log::info(&format!("[core] dlc list {appid}: steam ok after {} answer(s); {} owned [{}], store lists {} [{}]; fields [{}]; calls [{}]",
                answer["answers"].as_u64().unwrap_or(0), owned.len(),
                owned.iter().map(|(id, _, on)| format!("{id}{}", if *on { "" } else { " off" })).collect::<Vec<_>>().join(", "),
                store_ids.len(), store_ids.iter().map(u32::to_string).collect::<Vec<_>>().join(", "), words("fields"), words("calls")));
            ("ok", answer["canSwitch"].as_bool() == Some(true), owned)
        }
        Ok(other) => {
            crate::log::info(&format!("[core] dlc list {appid}: steam answered {}", other.as_ref().and_then(|value| value["state"].as_str()).unwrap_or("nothing")));
            ("unreachable", false, Vec::new())
        }
    };
    if steam != "ok" { crate::log::info(&format!("[core] dlc list {appid}: steam {steam}; store lists {}", store_ids.len())); }
    let mut ids: Vec<u32> = owned.iter().map(|(id, ..)| *id).collect();
    for id in &store_ids { if !ids.contains(id) { ids.push(*id); } }
    if ids.is_empty() {
        return Ok(DlcList { steam, can_switch, dlc: Vec::new() });
    }
    let items = store_items(&ids, &country).await;
    Ok(DlcList { steam, can_switch, dlc: rows(&store_ids, &owned, &items) })
}

/// Turns an owned DLC on or off in Steam. "ok", "dialog" (Steam's small Properties dialog opened at DLC
/// instead), "off" or "unreachable".
pub async fn switch(appid: u32, dlc: u32, enabled: bool) -> &'static str {
    let answer = match ask_steam(&switch_expression(appid, dlc, enabled), Duration::from_secs(12)).await {
        Err(state) => return state,
        Ok(answer) => answer,
    };
    let state = answer.as_ref().and_then(|value| value["state"].as_str()).unwrap_or("unreachable");
    crate::log::info(&format!("[core] dlc {dlc} of {appid} {}: {state}", if enabled { "on" } else { "off" }));
    if state == "ok" { return "ok"; }
    // Steam has no switch for Core or didn't take it: only its small dialog, at DLC.
    match ask_steam(&dialog_expression(appid), Duration::from_secs(8)).await {
        Ok(Some(value)) if value["state"] == "ok" => "dialog",
        _ => "unreachable",
    }
}

/// Takes a game out of Steam's download queue. "ok", "off", "unsupported", "refused" or "unreachable".
pub async fn dequeue(appid: u32) -> &'static str {
    match ask_steam(&dequeue_expression(appid), Duration::from_secs(12)).await {
        Err(state) => state,
        Ok(Some(value)) => match value["state"].as_str() { Some("ok") => "ok", Some("unsupported") => "unsupported", Some("refused") => "refused", _ => "unreachable" },
        Ok(None) => "unreachable",
    }
}

/// Steam's controller layout screen for one game (Steam Input), brought in front by Steam.
pub fn controller_layout(appid: u32) -> Result<(), String> {
    crate::launcher::open_external(&format!("steam://controllerconfig/{appid}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steam_is_asked_only_on_its_own_page() {
        for text in [details_expression(10), switch_expression(10, 20, true), dialog_expression(10), dequeue_expression(10)] {
            assert!(text.starts_with(PAGE_GUARD));
        }
        assert!(switch_expression(10, 20, false).contains("SetDLCEnabled(10, 20, false)"));
        assert!(dequeue_expression(570).contains("RemoveFromDownloadList(570)"));
        // 2.2.0: Steam's full answer, not its first.
        assert!(details_expression(10).contains("Date.now() - changed >= 800"));
    }

    fn item(id: u32, name: &str, price: Option<&str>) -> (u32, String, Option<String>) { (id, name.to_owned(), price.map(str::to_owned)) }

    #[test]
    fn an_ultimate_edition_reads_as_owned() {
        // Marvel Tōkon's store list (21 Dec), and an Ultimate owner whose edition content comes as ids the store
        // doesn't list, one of them without a name.
        let store = [4848500, 5185300, 5587340, 5030920, 5030930];
        let items = [item(4848500, "Year 1 Characters and Stage Pass", Some("$29.99")), item(5185300, "Phoenix Cyclops", Some("$5.99")),
            item(5587340, "Costume Pack", Some("$4.99")), item(5030920, "Standard – Ultimate Edition Upgrade", Some("$39.99")),
            item(5030930, "Deluxe – Ultimate Edition Upgrade", Some("$19.99"))];
        let owned = [(9000001, String::new(), true), (9000002, "Chromatic Colours".to_owned(), true)];
        let rows = rows(&store, &owned, &items);
        // Owned content stays, even without a name.
        assert!(rows.iter().any(|row| row.appid == 9000001 && row.owned && row.included && row.switchable));
        // The pass comes with the edition: owned, included, no switch.
        let pass = rows.iter().find(|row| row.appid == 4848500).unwrap();
        assert!(pass.owned && pass.included && !pass.switchable);
        // The upgrades go; the rest is still for sale.
        assert!(!rows.iter().any(|row| row.appid == 5030920 || row.appid == 5030930));
        assert!(rows.iter().any(|row| row.appid == 5185300 && !row.owned));
        // Owned rows come first.
        assert!(rows.iter().take_while(|row| row.owned).count() == 3);
    }

    #[test]
    fn a_standard_owner_still_sees_the_upgrade() {
        let store = [4848500, 5030920];
        let items = [item(4848500, "Year 1 Characters and Stage Pass", Some("$29.99")), item(5030920, "Standard – Ultimate Edition Upgrade", Some("$39.99"))];
        let rows = rows(&store, &[], &items);
        assert_eq!(rows.len(), 2);
        assert!(rows.iter().all(|row| !row.owned && !row.included));
        // An owned upgrade goes.
        let rows = super::rows(&store, &[(5030920, "Standard – Ultimate Edition Upgrade".to_owned(), true)], &items);
        assert!(!rows.iter().any(|row| row.appid == 5030920));
    }
}
