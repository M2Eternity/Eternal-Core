// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! The Xbox friends of the signed-in account, for the Friends widget: who is there and what they play.
//!
//! Read with the sign-in the Xbox library already uses. Neither the page nor the log ever gets an account number: each
//! friend has a key that means nothing outside this account.

use std::{collections::HashMap, sync::{LazyLock, Mutex}, time::{Duration, Instant}};
use reqwest::StatusCode;
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::AppHandle;

use super::{client, xbox_auth, xbox_session_renewed, XboxSession, XBOX_RECONNECT};

const FRIENDS: &str = "https://peoplehub.xboxlive.com/users/me/people/friends/decoration/detail,presenceDetail,titlePresence";
const NOT_READ: &str = "Xbox Live could not load your friends.";
/// Xbox Live keeps a friends list under a thousand people.
const MOST: usize = 1000;

#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct XboxFriend {
    key: String,
    name: String,
    avatar: Option<String>,
    status: &'static str,
    /// The name of the game being played.
    game: Option<String>,
}

fn friend_key(account: &str, id: &str) -> String {
    let digest = Sha256::digest(format!("aster-xbox-friend:{account}:{id}"));
    "x".chars().chain(digest[..9].iter().flat_map(|byte| format!("{byte:02x}").chars().collect::<Vec<_>>())).collect()
}

/// Xbox Live writes the same field with a capital letter in one answer and without in another.
fn field<'a>(value: &'a Value, name: &str) -> Option<&'a Value> {
    value.as_object()?.iter().find(|(key, _)| key.eq_ignore_ascii_case(name)).map(|(_, value)| value).filter(|value| !value.is_null())
}
fn text<'a>(value: &'a Value, name: &str) -> &'a str { field(value, name).and_then(Value::as_str).unwrap_or_default().trim() }
fn yes(value: &Value, name: &str) -> bool {
    field(value, name).is_some_and(|value| value.as_bool().unwrap_or_else(|| value.as_str().is_some_and(|text| text.eq_ignore_ascii_case("true"))))
}
/// A title number, which is a word in one answer and a number in another.
fn title(value: &Value) -> String {
    field(value, "TitleId").map(|id| id.as_str().map(str::to_owned).unwrap_or_else(|| id.to_string())).unwrap_or_default()
}
fn short(value: &str) -> Option<String> {
    let clean: String = value.chars().filter(|c| !c.is_control()).take(80).collect();
    Some(clean.trim().to_owned()).filter(|clean| !clean.is_empty())
}

/// The game being played: never an app, the console's home, or what was open the last time.
fn playing(person: &Value) -> Option<String> {
    let details = field(person, "presenceDetails")?.as_array()?;
    let now = |detail: &&Value| yes(detail, "IsGame") && !text(detail, "State").eq_ignore_ascii_case("LastSeen");
    let detail = details.iter().filter(now).max_by_key(|detail| yes(detail, "IsPrimary"))?;
    let named = field(person, "titlePresence").filter(|entry| title(entry) == title(detail)).map(|entry| text(entry, "TitleName")).unwrap_or_default();
    if !named.is_empty() { return short(named); }
    // «Game - what they are doing in it»: only the game.
    let (all, doing) = (text(detail, "PresenceText"), text(detail, "RichPresenceText"));
    let game = if doing.is_empty() { all } else { all.strip_suffix(doing).map(|rest| rest.trim_end_matches([' ', '-', '–', '—', ':'])).unwrap_or(all) };
    short(game)
}

/// The address of a friend's picture. Andrea, 30 Dec: some are «profili vecchi di Xbox che hanno mantenuto l'immagine di
/// 360»; theirs are on hosts that answer over https only under another name.
fn picture(url: &str) -> Option<String> {
    let rest = url.strip_prefix("http://").or_else(|| url.strip_prefix("https://"))?;
    let (host, path) = rest.split_once('/')?;
    let host = match host.to_ascii_lowercase().as_str() {
        "image.xboxlive.com" => "image-ssl.xboxlive.com".to_owned(),
        "images-eds.xboxlive.com" => "images-eds-ssl.xboxlive.com".to_owned(),
        other => other.to_owned(),
    };
    Some(format!("https://{host}/{path}"))
}

fn friends(body: &Value, account: &str) -> Result<Vec<XboxFriend>, String> {
    let people = field(body, "people").and_then(Value::as_array).ok_or(NOT_READ)?;
    let mut list: Vec<XboxFriend> = people.iter().take(MOST).filter_map(|person| {
        let id = text(person, "xuid");
        if id.is_empty() { return None; }
        let name = ["displayName", "modernGamertag", "gamertag"].iter().find_map(|name| short(text(person, name)))?;
        let status = match text(person, "presenceState").to_ascii_lowercase().as_str() {
            "" | "offline" | "unknown" => "offline",
            "away" => "idle",
            _ => "online",
        };
        let avatar = picture(text(person, "displayPicRaw"));
        Some(XboxFriend { key: friend_key(account, id), name, avatar, status, game: if status == "offline" { None } else { playing(person) } })
    }).collect();
    let rank = |friend: &XboxFriend| match (friend.status, &friend.game) { ("offline", _) => 3, (_, Some(_)) => 0, ("online", _) => 1, _ => 2 };
    list.sort_by(|a, b| rank(a).cmp(&rank(b)).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(list)
}

/// Whose key is whose, from the last list read: the page only ever has the key.
static KNOWN: LazyLock<Mutex<HashMap<String, String>>> = LazyLock::new(Default::default);

fn keys(body: &Value, account: &str) -> HashMap<String, String> {
    field(body, "people").and_then(Value::as_array).into_iter().flatten().take(MOST).map(|person| text(person, "xuid"))
        .filter(|id| !id.is_empty() && id.len() <= 20 && id.bytes().all(|digit| digit.is_ascii_digit()))
        .map(|id| (friend_key(account, id), id.to_owned())).collect()
}

/// The friend's page in the Xbox app, where the player writes to them, invites them or joins them. The address is the
/// one the app gives itself. None: the friend is not in the list any more.
pub async fn xbox_friend_page(app: &AppHandle, key: &str) -> Result<Option<String>, String> {
    let known = || KNOWN.lock().unwrap_or_else(|e| e.into_inner()).get(key).cloned();
    // The list on screen can be the saved one, before the first reading.
    let id = match known() { Some(id) => Some(id), None => { xbox_friends(app).await?; known() } };
    Ok(id.map(|id| format!("msxbox://profile?xuid={id}")))
}

/// Xbox Live asked to wait: nothing is asked before then.
static WAIT: Mutex<Option<Instant>> = Mutex::new(None);

/// How long to wait after «too many requests», with what Xbox Live says and within reason.
fn pause(retry_after: Option<&str>) -> Duration {
    Duration::from_secs(retry_after.and_then(|seconds| seconds.trim().parse::<u64>().ok()).unwrap_or(300).clamp(60, 900))
}

async fn read(session: &XboxSession) -> Result<Value, Option<StatusCode>> {
    let answer = client().get(FRIENDS).timeout(Duration::from_secs(12))
        .header("Authorization", xbox_auth(session))
        .header("x-xbl-contract-version", "7")
        .header("Accept", "application/json")
        .header("Accept-Language", "en-US")
        .send().await.map_err(|_| None::<StatusCode>)?;
    if answer.status() == StatusCode::TOO_MANY_REQUESTS {
        let wait = pause(answer.headers().get("Retry-After").and_then(|value| value.to_str().ok()));
        *WAIT.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now() + wait);
    }
    if !answer.status().is_success() { return Err(Some(answer.status())); }
    answer.json().await.map_err(|_| None)
}

pub async fn xbox_friends(app: &AppHandle) -> Result<Vec<XboxFriend>, String> {
    list(app).await.inspect_err(|error| note(format!("Xbox friends list: not read: {error}")))
}

async fn list(app: &AppHandle) -> Result<Vec<XboxFriend>, String> {
    if WAIT.lock().unwrap_or_else(|e| e.into_inner()).is_some_and(|until| Instant::now() < until) { return Err(NOT_READ.into()); }
    let mut session = xbox_session_renewed(app, false).await?;
    let mut answer = read(&session).await;
    // A session can be refused before its time: renewed once, as everywhere else.
    if answer == Err(Some(StatusCode::UNAUTHORIZED)) {
        session = xbox_session_renewed(app, true).await?;
        answer = read(&session).await;
    }
    let body = match answer {
        Ok(body) => body,
        Err(Some(StatusCode::UNAUTHORIZED)) => return Err(XBOX_RECONNECT.into()),
        Err(status) => return Err(format!("{NOT_READ}{}", status.map(|status| format!(" (HTTP {})", status.as_u16())).unwrap_or_default())),
    };
    let list = friends(&body, &session.xuid)?;
    *KNOWN.lock().unwrap_or_else(|e| e.into_inner()) = keys(&body, &session.xuid);
    note(format!("Xbox friends list: {} friends, {} online, {} in a game", list.len(),
        list.iter().filter(|friend| friend.status != "offline").count(), list.iter().filter(|friend| friend.game.is_some()).count()));
    Ok(list)
}

/// Read every minute while the widget is on screen: written only when it says something new.
fn note(line: String) {
    static LAST: Mutex<String> = Mutex::new(String::new());
    let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
    if *last == line { return; }
    crate::log::info(&line);
    *last = line;
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_key_finds_its_own_friend_and_nothing_that_is_not_a_number() {
        let body = serde_json::json!({ "people": [{ "xuid": "25" }, { "xuid": "1&x=2" }, { "xuid": "" }] });
        let known = keys(&body, "me");
        assert_eq!(known.len(), 1);
        assert_eq!(known.get(&friend_key("me", "25")).map(String::as_str), Some("25"));
        assert!(!known.contains_key(&friend_key("another", "25")));
    }

    #[test]
    fn a_friend_plays_only_the_game_open_now() {
        let body = json!({ "people": [
            { "xuid": "1", "displayName": "Zoe", "presenceState": "Offline", "displayPicRaw": "http://image.xboxlive.com/global/t.fffe07d1/tile/0/20400",
              "presenceDetails": [{ "IsGame": true, "State": "LastSeen", "TitleId": "7", "PresenceText": "Old Game" }] },
            { "xuid": "2", "displayName": "Ugo", "presenceState": "Online", "displayPicRaw": "http://images.example/u.png",
              "titlePresence": { "TitleId": "7", "TitleName": "Forza Horizon 5", "IsCurrentlyPlaying": true },
              "presenceDetails": [{ "IsGame": false, "State": "Active", "TitleId": "1", "PresenceText": "Home" },
                { "IsGame": true, "IsPrimary": true, "State": "Active", "TitleId": 7, "PresenceText": "Forza Horizon 5 - Driving", "RichPresenceText": "Driving" }] },
            { "xuid": "3", "displayName": "Ada", "presenceState": "Away", "displayPicRaw": "https://images-eds.xboxlive.com/image?url=a/b&format=png",
              "presenceDetails": [{ "IsGame": false, "State": "Active", "TitleId": "1", "PresenceText": "Home" }] },
            { "xuid": "4", "displayName": "Bea", "presenceState": "Online", "titlePresence": null,
              "presenceDetails": [{ "IsGame": true, "State": "Active", "TitleId": "9", "PresenceText": "Halo - In the menus", "RichPresenceText": "In the menus" }] },
            { "displayName": "No number" },
        ] });
        let list = friends(&body, "9").unwrap();
        let seen: Vec<_> = list.iter().map(|friend| (friend.name.as_str(), friend.status, friend.game.as_deref())).collect();
        assert_eq!(seen, vec![("Bea", "online", Some("Halo")), ("Ugo", "online", Some("Forza Horizon 5")), ("Ada", "idle", None), ("Zoe", "offline", None)]);
        let faces: Vec<_> = list.iter().map(|friend| friend.avatar.as_deref()).collect();
        assert_eq!(faces, [None, Some("https://images.example/u.png"), Some("https://images-eds-ssl.xboxlive.com/image?url=a/b&format=png"),
            Some("https://image-ssl.xboxlive.com/global/t.fffe07d1/tile/0/20400")]);
        assert_eq!(picture("https://images-eds-ssl.xboxlive.com/image?url=a").as_deref(), Some("https://images-eds-ssl.xboxlive.com/image?url=a"));
        assert_eq!((picture(""), picture("file:///c/a.png")), (None, None));
    }

    #[test]
    fn a_wait_is_what_xbox_live_asks_within_reason() {
        for (said, seconds) in [(Some("120"), 120), (Some("5"), 60), (Some("90000"), 900), (Some("Wed, 01 Jan"), 300), (None, 300)] {
            assert_eq!(pause(said), Duration::from_secs(seconds));
        }
    }

    #[test]
    fn a_key_tells_nothing_and_belongs_to_one_account() {
        assert_eq!(friend_key("9", "2"), friend_key("9", "2"));
        assert_ne!(friend_key("9", "2"), friend_key("8", "2"));
        assert!(friend_key("9", "2").starts_with('x') && friend_key("9", "2").len() == 19);
        assert!(friends(&json!({}), "9").is_err());
        assert_eq!(friends(&json!({ "people": [] }), "9").unwrap().len(), 0);
    }
}
