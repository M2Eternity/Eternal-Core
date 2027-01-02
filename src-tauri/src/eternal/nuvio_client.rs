//! Core 4.1.0 (M41Nuvio, drawing 112): the calls Core makes to Nuvio's server, and no others. Everything here is on Nuvio's
//! own public page, https://nuvio.tv/docs/server-api (version 1.3, read 1 Jan 2027); what isn't there is Nuvio's own business.
//!
//! Only reading, adding and changing named rows, and taking out rows named one by one: the calls that replace a whole list,
//! or that wipe a profile, are never made (src/eternal/nuvio/nuvio.test.mjs fails if one of their names turns up in Core's
//! code). The page's only way to write add-ons replaces the whole list, so Core only reads those.
//!
//! No token, address, email or password is ever in an error or a log line: errors are the words below.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::Duration;

/// Nuvio's server, the one place it is written (a server at home later).
pub const BASE: &str = "https://api.nuvio.tv";
/// The public client key Nuvio prints on that page for every app ("publishable"); it opens nothing without his sign-in.
const CLIENT_KEY: &str = "sb_publishable_1Clq8rlTVACkdcZuqr6_AD__xUUC_EN";
const MOST: usize = 8 * 1024 * 1024;
pub const PAGE: usize = 500;

/// Text that is wiped when it's dropped: his password and the tokens.
pub struct Secret(String);
impl Secret {
    pub fn new(text: String) -> Self { Secret(text) }
    pub fn show(&self) -> &str { &self.0 }
}
impl Drop for Secret {
    fn drop(&mut self) {
        // Zero bytes are valid UTF-8; volatile, so the write isn't optimised away.
        unsafe { for byte in self.0.as_bytes_mut() { std::ptr::write_volatile(byte, 0); } }
    }
}
impl std::fmt::Debug for Secret { fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result { f.write_str("(kept secret)") } }

#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Wrong {
    /// No answer, or one that isn't Nuvio's: the copy on the PC plays on.
    Away,
    /// Too many requests; try later.
    Busy,
    /// The sign-in isn't good any more (or the password was wrong).
    SignIn,
    /// It answered, and said no.
    Refused,
}

/// `who` is the account's own number there, so another account gets its own copy.
pub struct Session { pub access: Secret, pub refresh: Secret, pub seconds: u64, pub who: String }

pub struct Nuvio { base: String, http: reqwest::Client }

impl Nuvio {
    /// https only; a plain address is taken only for this PC itself (the tests' small server).
    pub fn new(base: &str) -> Self {
        let here = base.starts_with("http://127.0.0.1:");
        let http = reqwest::Client::builder().https_only(!here).redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(12)).connect_timeout(Duration::from_secs(5))
            .user_agent(concat!("Core/", env!("CARGO_PKG_VERSION"))).build().unwrap_or_default();
        Nuvio { base: base.trim_end_matches('/').to_string(), http }
    }

    async fn answer(&self, request: reqwest::RequestBuilder) -> Result<Value, Wrong> {
        let mut response = request.header("apikey", CLIENT_KEY).send().await.map_err(|_| Wrong::Away)?;
        let status = response.status().as_u16();
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| Wrong::Away)? {
            if body.len() + chunk.len() > MOST { return Err(Wrong::Away); }
            body.extend_from_slice(&chunk);
        }
        match status {
            200..=299 if body.is_empty() => Ok(Value::Null),
            200..=299 => serde_json::from_slice(&body).map_err(|_| Wrong::Away),
            401 => Err(Wrong::SignIn),
            429 => Err(Wrong::Busy),
            // Not about the change itself (a call that moved, a firewall's page): what waits is kept.
            403..=405 | 408 | 410 => Err(Wrong::Away),
            400..=499 => Err(Wrong::Refused),
            _ => Err(Wrong::Away),
        }
    }

    async fn token(&self, grant: &str, body: Value) -> Result<Session, Wrong> {
        let answer = self.answer(self.http.post(format!("{}/auth/v1/token?grant_type={grant}", self.base)).json(&body)).await
            // A wrong password or a used-up refresh token answers 400.
            .map_err(|wrong| if wrong == Wrong::Refused { Wrong::SignIn } else { wrong })?;
        #[derive(Deserialize)]
        struct Given { access_token: String, refresh_token: String, #[serde(default)] expires_in: u64, #[serde(default)] user: Value }
        let given: Given = serde_json::from_value(answer).map_err(|_| Wrong::Away)?;
        if given.access_token.is_empty() || given.refresh_token.is_empty() { return Err(Wrong::SignIn); }
        let who = given.user["id"].as_str().unwrap_or("").to_string();
        Ok(Session { who, access: Secret::new(given.access_token), refresh: Secret::new(given.refresh_token), seconds: given.expires_in.clamp(60, 86_400) })
    }
    /// His email and password, sent once.
    pub async fn sign_in(&self, email: &str, password: &Secret) -> Result<Session, Wrong> {
        self.token("password", json!({ "email": email, "password": password.show() })).await
    }
    /// A new pair for the kept one; the old one is used up, so the new one is kept at once.
    pub async fn renew(&self, refresh: &Secret) -> Result<Session, Wrong> {
        self.token("refresh_token", json!({ "refresh_token": refresh.show() })).await
    }
    pub async fn sign_out(&self, access: &Secret) -> Result<(), Wrong> {
        self.answer(self.http.post(format!("{}/auth/v1/logout", self.base)).bearer_auth(access.show())).await.map(|_| ())
    }

    async fn call(&self, access: &Secret, function: &str, body: Value) -> Result<Value, Wrong> {
        self.answer(self.http.post(format!("{}/rest/v1/rpc/{function}", self.base)).bearer_auth(access.show()).json(&body)).await
    }
    async fn rows<T: serde::de::DeserializeOwned>(&self, access: &Secret, function: &str, body: Value) -> Result<Vec<T>, Wrong> {
        self.counted(access, function, body).await.map(|(rows, _)| rows)
    }
    /// A row Core can't read is left out; how many Nuvio gave says where the next page starts.
    async fn counted<T: serde::de::DeserializeOwned>(&self, access: &Secret, function: &str, body: Value) -> Result<(Vec<T>, usize), Wrong> {
        let answer = self.call(access, function, body).await?;
        let list = answer.as_array().ok_or(Wrong::Away)?;
        Ok((list.iter().filter_map(|row| serde_json::from_value(row.clone()).ok()).collect(), list.len()))
    }
    async fn cursor(&self, access: &Secret, function: &str, profile: u8) -> Result<u64, Wrong> {
        self.call(access, function, json!({ "p_profile_id": profile })).await?.as_u64().ok_or(Wrong::Away)
    }

    pub async fn profiles(&self, access: &Secret) -> Result<Vec<Profile>, Wrong> {
        let mut list: Vec<Profile> = self.rows(access, "sync_pull_profiles", json!({})).await?;
        list.retain(|profile| (1..=6).contains(&profile.profile_index));
        list.sort_by_key(|profile| profile.profile_index);
        Ok(list)
    }
    pub async fn addons(&self, access: &Secret, profile: u8) -> Result<Vec<Addon>, Wrong> {
        let answer = self.answer(self.http.get(format!("{}/rest/v1/addons?select=*&profile_id=eq.{profile}&order=sort_order", self.base))
            .bearer_auth(access.show())).await?;
        Ok(answer.as_array().ok_or(Wrong::Away)?.iter().filter_map(|row| serde_json::from_value(row.clone()).ok()).collect())
    }

    pub async fn library_cursor(&self, access: &Secret, profile: u8) -> Result<u64, Wrong> { self.cursor(access, "sync_get_library_delta_cursor", profile).await }
    pub async fn library_page(&self, access: &Secret, profile: u8, offset: usize) -> Result<(Vec<Item>, usize), Wrong> {
        self.counted(access, "sync_pull_library", json!({ "p_profile_id": profile, "p_limit": PAGE, "p_offset": offset })).await
    }
    pub async fn library_since(&self, access: &Secret, profile: u8, since: u64) -> Result<Vec<Event<ItemRow>>, Wrong> {
        self.rows(access, "sync_pull_library_delta", json!({ "p_profile_id": profile, "p_since_event_id": since, "p_limit": PAGE })).await
    }
    /// Adds or changes these, and only these (500 at most).
    pub async fn library_add(&self, access: &Secret, profile: u8, origin: &str, items: &[Item]) -> Result<(), Wrong> {
        for part in items.chunks(PAGE) {
            self.call(access, "sync_push_library_items", json!({ "p_profile_id": profile, "p_origin_client_id": origin, "p_items": part })).await?;
        }
        Ok(())
    }
    /// Takes these named ones out, on his press.
    pub async fn library_drop(&self, access: &Secret, profile: u8, origin: &str, id: &str, kind: &str) -> Result<(), Wrong> {
        self.call(access, "sync_delete_library_items", json!({ "p_profile_id": profile, "p_origin_client_id": origin,
            "p_keys": [{ "content_id": id, "content_type": kind }] })).await.map(|_| ())
    }

    pub async fn places_cursor(&self, access: &Secret, profile: u8) -> Result<u64, Wrong> { self.cursor(access, "sync_get_watch_progress_delta_cursor", profile).await }
    /// Every place there. Without a "since" Nuvio gives the newest 200 and no more, and an older one would read as not there.
    pub async fn places_page(&self, access: &Secret, profile: u8) -> Result<Vec<Place>, Wrong> {
        self.rows(access, "sync_pull_watch_progress", json!({ "p_profile_id": profile, "p_since_last_watched": 0, "p_limit": 5000 })).await
    }
    pub async fn places_since(&self, access: &Secret, profile: u8, since: u64) -> Result<Vec<Event<PlaceRow>>, Wrong> {
        self.rows(access, "sync_pull_watch_progress_delta", json!({ "p_profile_id": profile, "p_since_event_id": since, "p_limit": PAGE })).await
    }
    pub async fn places_add(&self, access: &Secret, profile: u8, places: &[Place]) -> Result<(), Wrong> {
        for part in places.chunks(PAGE) {
            self.call(access, "sync_push_watch_progress", json!({ "p_profile_id": profile, "p_entries": part })).await?;
        }
        Ok(())
    }
    /// Takes these named places out (Remove from continue watching).
    /// What is marked watched there, by the same key as its place. Nuvio takes no place older than that mark.
    pub async fn watched(&self, access: &Secret, profile: u8) -> Result<std::collections::HashSet<String>, Wrong> {
        let mut keys = std::collections::HashSet::new();
        for page in 1..=40 {
            let (rows, count) = self.counted::<WatchedRow>(access, "sync_pull_watched_items", json!({ "p_profile_id": profile, "p_page": page, "p_page_size": PAGE })).await?;
            keys.extend(rows.into_iter().map(|row| place_key(&row.content_id, row.season, row.episode)));
            if count == 0 { break; }
        }
        Ok(keys)
    }
    pub async fn places_drop(&self, access: &Secret, profile: u8, keys: &[String]) -> Result<(), Wrong> {
        self.call(access, "sync_delete_watch_progress", json!({ "p_profile_id": profile, "p_keys": keys })).await.map(|_| ())
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Profile {
    pub profile_index: u8,
    #[serde(default)] pub name: String,
    #[serde(default)] pub avatar_color_hex: Option<String>,
    #[serde(default)] pub uses_primary_addons: Option<bool>,
    #[serde(default)] pub pin_enabled: Option<bool>,
}
impl Profile {
    /// Whose add-ons it uses: its own, or the first profile's.
    pub fn addons_of(&self) -> u8 { if self.uses_primary_addons == Some(true) { 1 } else { self.profile_index } }
}

#[derive(Deserialize, Clone, Debug)]
pub struct Addon { pub url: String, #[serde(default)] pub name: Option<String>, #[serde(default = "yes")] pub enabled: bool }
fn yes() -> bool { true }

/// A title in the library, as the page lists its fields; what Core has nothing for is left out of what it sends.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Item {
    pub content_id: String,
    pub content_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub poster: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub added_at: Option<i64>,
}
/// Where he stopped: milliseconds, as Nuvio keeps them.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Place {
    pub content_id: String,
    pub content_type: String,
    pub video_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub season: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub episode: Option<u32>,
    pub position: i64,
    pub duration: i64,
    pub last_watched: i64,
}
impl Place {
    /// Nuvio's own key: the title, or the title with its season and episode.
    pub fn key(&self) -> String { place_key(&self.content_id, self.season, self.episode) }
}
fn place_key(id: &str, season: Option<u32>, episode: Option<u32>) -> String {
    match (season, episode) { (Some(s), Some(e)) => format!("{id}_s{s}e{e}"), _ => id.into() }
}
#[derive(Deserialize)]
struct WatchedRow { content_id: String, #[serde(default)] season: Option<u32>, #[serde(default)] episode: Option<u32> }

/// One change since last time; a "delete" may carry only its key.
#[derive(Deserialize, Clone, Debug)]
pub struct Event<T> { pub event_id: u64, pub operation: String, #[serde(flatten)] pub row: T }
#[derive(Deserialize, Clone, Debug)]
pub struct ItemRow { pub content_id: String, pub content_type: String, #[serde(default)] pub name: Option<String>, #[serde(default)] pub poster: Option<String>,
    #[serde(default)] pub added_at: Option<i64> }
#[derive(Deserialize, Clone, Debug)]
pub struct PlaceRow { #[serde(default)] pub progress_key: Option<String>, #[serde(default)] pub content_id: Option<String>, #[serde(default)] pub content_type: Option<String>,
    #[serde(default)] pub video_id: Option<String>, #[serde(default)] pub season: Option<u32>, #[serde(default)] pub episode: Option<u32>,
    #[serde(default)] pub position: Option<i64>, #[serde(default)] pub duration: Option<i64>, #[serde(default)] pub last_watched: Option<i64> }

#[cfg(test)]
#[path = "nuvio_fake.rs"]
pub mod fake;
