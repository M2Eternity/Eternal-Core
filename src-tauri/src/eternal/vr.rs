//! Core 1.3.0: which Steam games support VR, for the Library's VR tab.
//!
//! Steam's public store item data (IStoreBrowseService/GetItems, no key needed, the same call Aster's
//! steam_store.rs makes for art and genres) says it in `platforms.vr_support` (`vrhmd`, `vrhmd_only` and
//! one flag per headset). The store's "VR" tag and its VR feature categories count too. The frontend keeps the answers for a month
//! (src/eternal/vr.ts), so the store is asked only about games it hasn't seen.
//!
//! 1.4.0 (VR edges): the answer also says which of them need a headset (`vrhmd_only`, or the "VR Only" feature
//! category): those get the purple edge, games where VR is optional keep the white edge with a slow purple flicker.

use serde_json::{json, Value};

const ITEMS: &str = "https://api.steampowered.com/IStoreBrowseService/GetItems/v1";
const BATCH: usize = 100;
/// Steam's store tag "VR".
const VR_TAGS: [u64; 1] = [21978];
/// Steam's feature categories "VR Support" (old), "VR Supported" and "VR Only".
const VR_CATEGORIES: [u64; 3] = [31, 53, 54];
/// Steam's feature category "VR Only".
const VR_ONLY_CATEGORY: u64 = 54;

fn supports_vr(item: &Value) -> bool {
    let headset = item.pointer("/platforms/vr_support").and_then(Value::as_object)
        .is_some_and(|flags| flags.values().any(|flag| flag.as_bool() == Some(true)));
    let tagged = item.get("tagids").and_then(Value::as_array)
        .is_some_and(|tags| tags.iter().filter_map(Value::as_u64).any(|tag| VR_TAGS.contains(&tag)));
    let category = item.pointer("/categories/feature_categoryids").and_then(Value::as_array)
        .is_some_and(|ids| ids.iter().filter_map(Value::as_u64).any(|id| VR_CATEGORIES.contains(&id)));
    headset || tagged || category
}

/// A game that can't be played without a headset.
fn needs_headset(item: &Value) -> bool {
    let only_flag = item.pointer("/platforms/vr_support/vrhmd_only").and_then(Value::as_bool) == Some(true);
    let only_category = item.pointer("/categories/feature_categoryids").and_then(Value::as_array)
        .is_some_and(|ids| ids.iter().filter_map(Value::as_u64).any(|id| id == VR_ONLY_CATEGORY));
    only_flag || only_category
}

/// Core 4.1.0 (Sort and filter's "Plays with a controller"): Steam's controller categories "Full controller support" (28)
/// and "Partial Controller Support" (18).
const PAD_CATEGORIES: [u64; 2] = [28, 18];
fn takes_pad(item: &Value) -> bool {
    item.pointer("/categories/controller_categoryids").and_then(Value::as_array)
        .is_some_and(|ids| ids.iter().filter_map(Value::as_u64).any(|id| PAD_CATEGORIES.contains(&id)))
}

/// What Steam's store says about a batch: the ids that support VR, and of those the ones that need a headset.
#[derive(serde::Serialize, Default)]
pub struct Support {
    pub vr: Vec<u32>,
    pub only: Vec<u32>,
    /// The ids that take a controller (4.1.0), VR or not.
    pub pad: Vec<u32>,
}

/// The ids among `ids` that support VR, and which of them are VR only. Err when Steam couldn't be reached, so
/// nothing is cached then.
pub async fn supported(ids: &[u32]) -> Result<Support, String> {
    let mut found = Support::default();
    let ids: Vec<u32> = ids.iter().copied().filter(|id| *id > 0).take(5000).collect();
    for batch in ids.chunks(BATCH) {
        let query = json!({
            "ids": batch.iter().map(|appid| json!({ "appid": appid })).collect::<Vec<_>>(),
            "context": { "language": "english", "country_code": "US" },
            "data_request": { "include_basic_info": true, "include_platforms": true, "include_tag_count": 20 },
        });
        let answer = crate::art::get_json(crate::art::client().get(ITEMS).query(&[("input_json", query.to_string())])).await
            .ok_or("Steam's store couldn't be reached")?;
        let items = answer.pointer("/response/store_items").and_then(Value::as_array).ok_or("Steam's store answered oddly")?;
        for item in items {
            let Some(id) = item.get("appid").and_then(Value::as_u64).and_then(|id| u32::try_from(id).ok()) else { continue };
            if takes_pad(item) { found.pad.push(id); }
            if !supports_vr(item) { continue; }
            found.vr.push(id);
            if needs_headset(item) { found.only.push(id); }
        }
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_vr_from_the_headset_flags_or_the_tags() {
        assert!(supports_vr(&json!({ "platforms": { "windows": true, "vr_support": { "vrhmd": true, "valve_index": true } } })));
        assert!(supports_vr(&json!({ "platforms": { "windows": true }, "tagids": [19, 21978] })));
        assert!(!supports_vr(&json!({ "platforms": { "windows": true, "vr_support": {} }, "tagids": [19] })));
        assert!(!supports_vr(&json!({ "platforms": { "vr_support": { "vrhmd": false } } })));
        assert!(supports_vr(&json!({ "categories": { "feature_categoryids": [2, 54] } })));
    }

    #[test]
    fn reads_controllers_from_steams_own_categories() {
        assert!(takes_pad(&json!({ "categories": { "feature_categoryids": [2], "controller_categoryids": [55, 28] } })));
        assert!(takes_pad(&json!({ "categories": { "controller_categoryids": [18] } })));
        assert!(!takes_pad(&json!({ "categories": { "feature_categoryids": [28] } })));
        assert!(!takes_pad(&json!({})));
    }

    #[test]
    fn tells_vr_only_from_vr_optional() {
        assert!(needs_headset(&json!({ "platforms": { "vr_support": { "vrhmd": true, "vrhmd_only": true } } })));
        assert!(needs_headset(&json!({ "categories": { "feature_categoryids": [54] } })));
        assert!(!needs_headset(&json!({ "platforms": { "vr_support": { "vrhmd": true } }, "categories": { "feature_categoryids": [53] } })));
    }
}
