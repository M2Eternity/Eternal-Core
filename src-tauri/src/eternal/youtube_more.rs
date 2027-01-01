//! Core 4.1.0 (drawing 107 M41Tube, review item 19): the other rows of Core's YouTube page, a channel as a page of Core's
//! own, and a playlist.
//!
//! They come from the same hidden window as the first three lists (youtube_lists.rs: signed in exactly as Core is, muted and
//! paused, closed after each read), from YouTube's own pages and from nowhere else:
//! - For you: YouTube's front page. Your playlists: YouTube's playlists page.
//! - Live now: the subscriptions page's videos that are on air. The channels you watch most: counted from the history page,
//!   here on this PC.
//! - More like what you just watched: what YouTube lists beside the last video in his history. Core asks for that list alone
//!   (the page's own request, without opening the video), so it never counts as watching it again.
//! - A channel: its Videos page, and its "Popular" list when the page offers one.
//! A row YouTube doesn't hand over is left out. In memory for this run only; the log gets counts, never a title or an id.

use super::youtube_lists::{channel_id_in, channel_ok, clip, close, find, read_page, read_when, text, trimmed, videos, window, Commands, Video, LOCK};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, WebviewWindow};

const HOME: &str = "https://www.youtube.com/";
const PLAYLISTS: &str = "https://www.youtube.com/feed/playlists";
const KEEP: Duration = Duration::from_secs(1800);

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Channel { pub id: String, pub name: String, pub thumb: Option<String>, pub live: bool }

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Playlist { pub id: String, pub title: String, pub count: String, pub thumb: Option<String> }

// ---- Pure ----

/// The sharpest picture from one of YouTube's own picture servers (a channel's face sits on another than a video's).
fn picture(list: Option<&Value>, hosts: &[&str]) -> Option<String> {
    list?.as_array()?.iter().filter_map(|item| {
        let url = item["url"].as_str()?;
        let url = if url.starts_with("//") { format!("https:{url}") } else { url.to_owned() };
        let ok = reqwest::Url::parse(&url).ok().is_some_and(|parsed| parsed.scheme() == "https"
            && parsed.host_str().is_some_and(|host| hosts.iter().any(|end| host == *end || host.ends_with(&format!(".{end}")))));
        ok.then(|| (item["width"].as_u64().unwrap_or(0), url))
    }).max_by_key(|(width, _)| *width).map(|(_, url)| clip(url, 600))
}
const FACES: &[&str] = &["ggpht.com", "googleusercontent.com"];
const THUMBS: &[&str] = &["ytimg.com"];

/// The channels' faces a page's data shows, by channel id.
pub fn faces(data: &Value) -> HashMap<String, String> {
    fn walk(value: &Value, out: &mut HashMap<String, String>) {
        match value {
            Value::Object(map) => {
                if let Some(face) = map.get("channelThumbnailWithLinkRenderer") {
                    if let (Some(id), Some(url)) = (channel_id_in(face), picture(face["thumbnail"].get("thumbnails"), FACES)) { out.entry(id).or_insert(url); }
                }
                if let Some(face) = map.get("decoratedAvatarViewModel") {
                    if let (Some(id), Some(url)) = (channel_id_in(face), find(face, "avatarViewModel").and_then(|avatar| picture(avatar["image"].get("sources"), FACES))) {
                        out.entry(id).or_insert(url);
                    }
                }
                map.values().for_each(|item| walk(item, out));
            }
            Value::Array(list) => list.iter().for_each(|item| walk(item, out)),
            _ => {}
        }
    }
    let mut out = HashMap::new();
    walk(data, &mut out);
    out
}

/// The channels he watches most: two videos at least in the history page, most first, then the most recent.
pub fn most_watched(history: &[Video], faces: &HashMap<String, String>, live: &[Video]) -> Vec<Channel> {
    let mut seen: Vec<(usize, usize, Channel)> = Vec::new();
    for (at, video) in history.iter().enumerate() {
        if video.channel_id.is_empty() || video.channel.is_empty() { continue; }
        match seen.iter_mut().find(|(_, _, channel)| channel.id == video.channel_id) {
            Some((count, _, _)) => *count += 1,
            None => seen.push((1, at, Channel { id: video.channel_id.clone(), name: video.channel.clone(), thumb: faces.get(&video.channel_id).cloned(),
                live: live.iter().any(|on| on.channel_id == video.channel_id) })),
        }
    }
    seen.retain(|(count, _, _)| *count >= 2);
    seen.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    seen.into_iter().take(12).map(|(_, _, channel)| channel).collect()
}

/// His playlists, as YouTube's page lists them. Watch later has its own row; the ones YouTube makes up (mixes) stay out.
pub fn playlists(data: &Value) -> Vec<Playlist> {
    fn walk(value: &Value, out: &mut Vec<Playlist>) {
        match value {
            Value::Object(map) => for (key, item) in map {
                match key.as_str() {
                    "lockupViewModel" if item["contentType"].as_str() == Some("LOCKUP_CONTENT_TYPE_PLAYLIST") => {
                        let meta = &item["metadata"]["lockupMetadataViewModel"];
                        out.push(Playlist { id: item["contentId"].as_str().unwrap_or_default().to_owned(), title: clip(text(&meta["title"]), 200),
                            count: find(&item["contentImage"], "thumbnailBadgeViewModel").map(|badge| clip(text(&badge["text"]), 40)).unwrap_or_default(),
                            thumb: find(&item["contentImage"], "thumbnailViewModel").and_then(|view| picture(view["image"].get("sources"), THUMBS)) });
                    }
                    "gridPlaylistRenderer" | "playlistRenderer" => out.push(Playlist { id: item["playlistId"].as_str().unwrap_or_default().to_owned(),
                        title: clip(text(&item["title"]), 200), count: clip(text(&item["videoCountText"]), 40),
                        thumb: picture(find(item, "thumbnails").map(|list| if list[0]["thumbnails"].is_array() { &list[0]["thumbnails"] } else { list }), THUMBS) }),
                    _ => walk(item, out),
                }
            },
            Value::Array(list) => list.iter().for_each(|item| walk(item, out)),
            _ => {}
        }
    }
    let mut out = Vec::new();
    walk(data, &mut out);
    let mut seen = std::collections::HashSet::new();
    out.retain(|list| playlist_ok(&list.id) && list.id != "WL" && !list.id.starts_with("RD") && !list.title.is_empty() && seen.insert(list.id.clone()));
    out.truncate(24);
    out
}

pub fn playlist_ok(id: &str) -> bool {
    (2..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// The request behind a channel page's "Popular" chip, when the page has one.
pub fn popular_token(data: &Value) -> Option<String> {
    fn token(value: &Value) -> Option<String> {
        find(value, "continuationCommand").and_then(|command| command["token"].as_str()).filter(|token| token.len() < 4000).map(str::to_owned)
    }
    match value_is_popular(data) { Some(chip) => token(chip), None => match data {
        Value::Object(map) => map.values().find_map(popular_token),
        Value::Array(list) => list.iter().find_map(popular_token),
        _ => None,
    } }
}
fn value_is_popular(value: &Value) -> Option<&Value> {
    ["chipCloudChipRenderer", "chipViewModel"].iter().find_map(|key| value.get(*key)).filter(|chip| text(&chip["text"]).eq_ignore_ascii_case("popular"))
}

/// A channel page's name and face.
pub fn channel_head(data: &Value, id: &str) -> Channel {
    let meta = &data["metadata"]["channelMetadataRenderer"];
    Channel { id: id.to_owned(), name: clip(text(&meta["title"]), 120), thumb: picture(meta["avatar"].get("thumbnails"), FACES), live: false }
}

/// What the first three pages also say: gathered while they are read, so nothing is opened twice.
#[derive(Default)]
pub struct Gathered { history: Vec<Video>, faces: HashMap<String, String>, live: Vec<Video> }
impl Gathered {
    pub fn page(&mut self, history: bool, subscriptions: bool, data: &Value, found: &[(Video, Commands)]) {
        for (id, url) in faces(data) { self.faces.entry(id).or_insert(url); }
        if history { self.history = found.iter().map(|(video, _)| video.clone()).collect(); }
        if subscriptions { self.live = found.iter().map(|(video, _)| video).filter(|video| video.live).cloned().collect(); }
    }
    pub fn channels(&self) -> Vec<Channel> { most_watched(&self.history, &self.faces, &self.live) }
    pub fn live(&self) -> &[Video] { &self.live }
    /// The last video he watched (for "More like what you just watched").
    pub fn last(&self) -> Option<Value> { self.history.iter().find(|video| !video.live).map(|video| json!({ "id": video.id, "title": video.title })) }
}

// ---- The hidden window ----

static READ: LazyLock<Mutex<HashMap<String, (Instant, Value)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
fn kept(key: &str) -> Option<Value> {
    READ.lock().ok().and_then(|read| read.get(key).filter(|(at, _)| at.elapsed() < KEEP).map(|(_, value)| value.clone()))
}
fn keep(key: &str, value: &Value) {
    if let Ok(mut read) = READ.lock() { if read.len() > 60 { read.clear(); } read.insert(key.to_owned(), (Instant::now(), value.clone())); }
}

/// One of YouTube's own requests, made by the page that is open (no video opens, nothing is added to his history). Blocking.
fn ask(window: &WebviewWindow, path: &str, body: Value) -> Result<Value, String> {
    let key = serde_json::to_string(&format!("{path}{body}")).map_err(|_| "ask")?;
    let probe = format!("(()=>{{const k={key};if(window.__coreAsk?.k!==k){{const a=window.__coreAsk={{k,d:null}};const c=window.ytcfg?.get?.('INNERTUBE_CONTEXT');\
if(!c)return {{bad:true}};fetch('/youtubei/v1/{path}?prettyPrint=false',{{method:'POST',headers:{{'content-type':'application/json'}},body:JSON.stringify({{context:c,...({body})}})}})\
.then((r)=>r.ok?r.json():null).then((d)=>{{a.d=d||{{bad:true}};}}).catch(()=>{{a.d={{bad:true}};}});}}return window.__coreAsk.d;}})()");
    let until = Instant::now() + Duration::from_secs(10);
    while Instant::now() < until {
        if let Some(answer) = crate::eternal::ytm_page::evaluate(window, &probe).filter(|value| !value.is_null()) {
            return if answer.get("bad").is_some() { Err("YouTube didn't answer".into()) } else { Ok(answer) };
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    Err("no answer".into())
}

/// For you, your playlists and More like what you just watched (`last`: the video's id, from the first read).
#[tauri::command]
pub async fn youtube_more(app: AppHandle, last: Option<String>, fresh: Option<bool>) -> Value {
    let last = last.filter(|id| crate::eternal::sponsorblock::video_id(id));
    tauri::async_runtime::spawn_blocking(move || {
        let Ok(_one) = LOCK.lock() else { return json!({ "error": "busy" }); };
        let key = format!("more:{}", last.as_deref().unwrap_or(""));
        if fresh != Some(true) { if let Some(value) = kept(&key) { return value; } }
        let began = Instant::now();
        let Some(window) = window(&app, HOME) else { return json!({ "error": "window" }); };
        let mut out = serde_json::Map::new();
        let mut missing = Vec::new();
        match read_page(&window, HOME) {
            Ok((_, data)) => { out.insert("forYou".into(), json!(trimmed(videos(&data)))); }
            Err(_) => missing.push("for you"),
        }
        if let Some(id) = &last {
            match ask(&window, "next", json!({ "videoId": id })) {
                Ok(data) => { out.insert("like".into(), json!(trimmed(find(&data, "secondaryResults").map(videos).unwrap_or_default()))); }
                Err(_) => missing.push("more like"),
            }
        }
        match read_page(&window, PLAYLISTS) {
            Ok((_, data)) => { out.insert("playlists".into(), json!(playlists(&data))); }
            Err(_) => missing.push("playlists"),
        }
        close(&app);
        let count = |name: &str| out.get(name).and_then(Value::as_array).map_or(0, Vec::len);
        crate::log::info(&format!("[core:youtube] more rows in {} ms: for you {}, more like {}, playlists {}{}", began.elapsed().as_millis(), count("forYou"), count("like"),
            count("playlists"), if missing.is_empty() { String::new() } else { format!(" (not handed over: {})", missing.join(", ")) }));
        let value = Value::Object(out);
        if missing.len() < 3 { keep(&key, &value); }
        value
    }).await.unwrap_or_else(|_| json!({ "error": "stopped" }))
}

/// A channel's page: its name and face, its newest videos, and its most watched when YouTube's page offers that list.
#[tauri::command]
pub async fn youtube_channel(app: AppHandle, id: String) -> Result<Value, String> {
    if !channel_ok(&id) { return Err("not a channel".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let _one = LOCK.lock().map_err(|_| "busy")?;
        let key = format!("channel:{id}");
        if let Some(value) = kept(&key) { return Ok(value); }
        let url = format!("https://www.youtube.com/channel/{id}/videos");
        let window = window(&app, &url).ok_or("window")?;
        let result = (|| {
            let (_, data) = read_when(&window, &url, "location.pathname.endsWith('/videos')")?;
            let popular = popular_token(&data).and_then(|token| ask(&window, "browse", json!({ "continuation": token })).ok()).map(|data| videos(&data)).unwrap_or_default();
            Ok::<_, String>((channel_head(&data, &id), videos(&data), popular))
        })();
        close(&app);
        let (head, newest, popular) = result?;
        let named = |list: Vec<(Video, Commands)>| trimmed(list.into_iter().map(|(mut video, commands)| {
            video.channel = head.name.clone();
            video.channel_id = head.id.clone();
            (video, commands)
        }).collect());
        let (newest, popular) = (named(newest), named(popular));
        crate::log::info(&format!("[core:youtube] a channel's page: {} new, {} most watched", newest.len(), popular.len()));
        let value = json!({ "channel": head, "newest": newest, "popular": popular });
        keep(&key, &value);
        Ok(value)
    }).await.map_err(|_| "stopped".to_string())?
}

/// A playlist's videos.
#[tauri::command]
pub async fn youtube_playlist(app: AppHandle, id: String) -> Result<Vec<Video>, String> {
    if !playlist_ok(&id) { return Err("not a playlist".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let _one = LOCK.lock().map_err(|_| "busy")?;
        let url = format!("https://www.youtube.com/playlist?list={id}");
        let window = window(&app, &url).ok_or("window")?;
        let result = read_page(&window, &url);
        close(&app);
        let found = trimmed(videos(&result?.1));
        crate::log::info(&format!("[core:youtube] a playlist: {} video(s)", found.len()));
        Ok(found)
    }).await.map_err(|_| "stopped".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn video(id: &str, channel: &str, channel_id: &str) -> Video {
        Video { id: id.into(), title: id.into(), channel: channel.into(), channel_id: channel_id.into(), ..Video::default() }
    }
    const A: &str = "UCaaaaaaaaaaaaaaaaaaaaaa";
    const B: &str = "UCbbbbbbbbbbbbbbbbbbbbbb";

    #[test]
    fn the_channels_he_watches_most_are_counted_here() {
        let history = [video("1", "Once", "UCcccccccccccccccccccccc"), video("2", "Slow Miles", A), video("3", "Desk Hours", B), video("4", "Desk Hours", B), video("5", "Slow Miles", A),
            video("6", "Desk Hours", B), video("7", "No id", "")];
        let live = [video("9", "Slow Miles", A)];
        let faces = HashMap::from([(B.to_string(), "https://yt3.ggpht.com/b".to_string())]);
        let found = most_watched(&history, &faces, &live);
        assert_eq!(found.iter().map(|channel| channel.name.as_str()).collect::<Vec<_>>(), ["Desk Hours", "Slow Miles"]);
        assert_eq!(found[0].thumb.as_deref(), Some("https://yt3.ggpht.com/b"));
        assert!(found[1].live && !found[0].live);
    }

    #[test]
    fn faces_come_only_from_youtubes_picture_servers() {
        let data: Value = serde_json::from_str(&format!(r#"{{ "a": {{ "channelThumbnailWithLinkRenderer": {{ "navigationEndpoint": {{ "browseEndpoint": {{ "browseId": "{A}" }} }},
            "thumbnail": {{ "thumbnails": [{{ "url": "https://yt3.ggpht.com/a", "width": 68 }}] }} }} }},
            "b": {{ "decoratedAvatarViewModel": {{ "avatar": {{ "avatarViewModel": {{ "image": {{ "sources": [{{ "url": "https://ggpht.com.evil.example/b", "width": 68 }}] }} }} }},
            "rendererContext": {{ "browseEndpoint": {{ "browseId": "{B}" }} }} }} }} }}"#)).unwrap();
        let found = faces(&data);
        assert_eq!(found.get(A).map(String::as_str), Some("https://yt3.ggpht.com/a"));
        assert!(!found.contains_key(B));
    }

    #[test]
    fn his_playlists_without_watch_later_or_mixes() {
        let data: Value = serde_json::from_str(r#"{ "items": [
            { "lockupViewModel": { "contentId": "PLone", "contentType": "LOCKUP_CONTENT_TYPE_PLAYLIST", "metadata": { "lockupMetadataViewModel": { "title": { "content": "Trains" } } },
              "contentImage": { "collectionThumbnailViewModel": { "primaryThumbnail": { "thumbnailViewModel": { "image": { "sources": [{ "url": "https://i.ytimg.com/vi/x/hq.jpg", "width": 480 }] },
                "overlays": [{ "thumbnailBadgeViewModel": { "text": "14 videos" } }] } } } } } },
            { "lockupViewModel": { "contentId": "RDmix", "contentType": "LOCKUP_CONTENT_TYPE_PLAYLIST", "metadata": { "lockupMetadataViewModel": { "title": { "content": "A mix" } } } } },
            { "gridPlaylistRenderer": { "playlistId": "WL", "title": { "simpleText": "Watch later" } } },
            { "gridPlaylistRenderer": { "playlistId": "PLtwo", "title": { "simpleText": "Recipes" }, "videoCountText": { "runs": [{ "text": "3" }, { "text": " videos" }] },
              "thumbnail": { "thumbnails": [{ "url": "https://i.ytimg.com/vi/y/hq.jpg", "width": 480 }] } } } ] }"#).unwrap();
        let found = playlists(&data);
        assert_eq!(found.iter().map(|list| (list.id.as_str(), list.title.as_str(), list.count.as_str())).collect::<Vec<_>>(), [("PLone", "Trains", "14 videos"), ("PLtwo", "Recipes", "3 videos")]);
        assert!(found.iter().all(|list| list.thumb.is_some()));
    }

    #[test]
    fn popular_only_when_the_page_offers_it() {
        let data = json!({ "chips": [{ "chipCloudChipRenderer": { "text": { "simpleText": "Latest" }, "navigationEndpoint": { "continuationCommand": { "token": "no" } } } },
            { "chipCloudChipRenderer": { "text": { "simpleText": "Popular" }, "navigationEndpoint": { "continuationCommand": { "token": "yes" } } } }] });
        assert_eq!(popular_token(&data).as_deref(), Some("yes"));
        assert_eq!(popular_token(&json!({ "chips": [] })), None);
    }

    #[test]
    fn a_log_line_holds_counts_only() {
        let code = include_str!("youtube_more.rs").split("#[cfg(test)]").next().unwrap();
        for line in code.lines().filter(|line| line.contains("log::")) { assert!(!line.contains("title") && !line.contains("name"), "{line}"); }
    }
}
