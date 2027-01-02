//! Core 4.1.0: a small stand-in for Nuvio's server, built from its public page, for the tests only (the real account is his).
//! It keeps a library and places with event numbers, hands out tokens that are used once, and answers 404 to any function
//! that isn't on Core's list, so a call Core must never make fails its test.

use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};

#[derive(Default)]
pub struct State {
    pub library: BTreeMap<String, Value>,
    pub places: BTreeMap<String, Value>,
    pub watched: Vec<Value>,
    pub library_events: Vec<Value>,
    pub place_events: Vec<Value>,
    pub event: u64,
    pub tokens: u64,
    pub calls: Vec<String>,
    pub down: bool,
    pub expire: bool,
}
impl State {
    pub fn add_item(&mut self, item: Value) {
        self.event += 1;
        let mut event = item.clone();
        event["event_id"] = json!(self.event); event["operation"] = json!("upsert");
        self.library.insert(item["content_id"].as_str().unwrap().into(), item);
        self.library_events.push(event);
    }
    pub fn add_place(&mut self, place: Value) {
        self.event += 1;
        let key = match (place["season"].as_u64(), place["episode"].as_u64()) {
            (Some(s), Some(e)) => format!("{}_s{s}e{e}", place["content_id"].as_str().unwrap()), _ => place["content_id"].as_str().unwrap().into() };
        let mut event = place.clone();
        event["event_id"] = json!(self.event); event["operation"] = json!("upsert"); event["progress_key"] = json!(key);
        self.places.insert(key, place);
        self.place_events.push(event);
    }
    pub fn drop_item(&mut self, id: &str) {
        self.event += 1;
        if let Some(item) = self.library.remove(id) {
            self.library_events.push(json!({ "event_id": self.event, "operation": "delete", "content_id": id, "content_type": item["content_type"] }));
        }
    }
}

pub struct Fake { pub base: String, pub state: Arc<Mutex<State>> }

pub fn start() -> Fake {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
    let state = Arc::new(Mutex::new(State::default()));
    let shared = state.clone();
    std::thread::spawn(move || for stream in listener.incoming() {
        let Ok(mut stream) = stream else { continue };
        let mut reader = BufReader::new(stream.try_clone().unwrap());
        let mut first = String::new();
        if reader.read_line(&mut first).unwrap_or(0) == 0 { continue; }
        let (mut length, mut bearer, mut key) = (0usize, String::new(), false);
        loop {
            let mut line = String::new();
            if reader.read_line(&mut line).unwrap_or(0) == 0 || line.trim().is_empty() { break; }
            let (name, value) = line.split_once(':').unwrap_or((&line, ""));
            match name.to_ascii_lowercase().as_str() {
                "content-length" => length = value.trim().parse().unwrap_or(0),
                "authorization" => bearer = value.trim().trim_start_matches("Bearer ").into(),
                "apikey" => key = !value.trim().is_empty(),
                _ => {}
            }
        }
        let mut body = vec![0; length];
        let _ = reader.read_exact(&mut body);
        let body: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
        let path = first.split_whitespace().nth(1).unwrap_or("").to_string();
        let (status, answer) = answer(&mut shared.lock().unwrap(), &path, &body, &bearer, key);
        let text = if answer.is_null() { String::new() } else { answer.to_string() };
        let _ = write!(stream, "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{text}", text.len());
    });
    Fake { base, state }
}

fn answer(state: &mut State, path: &str, body: &Value, bearer: &str, key: bool) -> (u16, Value) {
    if state.down { return (503, json!({})); }
    if !key { return (401, json!({})); }
    let pair = |state: &mut State| { state.tokens += 1; (200, json!({ "access_token": format!("access-{}", state.tokens), "refresh_token": format!("refresh-{}", state.tokens), "token_type": "bearer", "expires_in": 3600, "user": { "id": "someone" } })) };
    match path {
        "/auth/v1/token?grant_type=password" => return if body["email"] == "me@example.com" && body["password"] == "right" { pair(state) } else { (400, json!({ "error": "invalid_grant" })) },
        "/auth/v1/token?grant_type=refresh_token" => return if body["refresh_token"] == format!("refresh-{}", state.tokens) { pair(state) } else { (400, json!({})) },
        _ => {}
    }
    if state.expire { state.expire = false; return (401, json!({})); }
    if bearer != format!("access-{}", state.tokens) { return (401, json!({})); }
    if path.starts_with("/rest/v1/addons?select=*&profile_id=eq.") {
        state.calls.push("addons".into());
        return (200, json!([{ "url": "https://addon.example/manifest.json", "name": "One", "enabled": true, "sort_order": 0 }, { "url": "https://off.example/manifest.json", "name": "Off", "enabled": false, "sort_order": 1 }]));
    }
    if path == "/auth/v1/logout" { return (204, Value::Null); }
    let function = path.strip_prefix("/rest/v1/rpc/").unwrap_or("").to_string();
    state.calls.push(function.clone());
    let since = |events: &Vec<Value>| -> Value {
        let (from, most) = (body["p_since_event_id"].as_u64().unwrap_or(0), body["p_limit"].as_u64().unwrap_or(1000) as usize);
        events.iter().filter(|event| event["event_id"].as_u64().unwrap() > from).take(most).cloned().collect()
    };
    match function.as_str() {
        "sync_pull_profiles" => (200, json!([{ "profile_index": 2, "name": "Living room", "avatar_color_hex": "#1E88E5", "uses_primary_addons": true, "pin_enabled": false },
            { "profile_index": 1, "name": "Me", "avatar_color_hex": "#E0314A", "uses_primary_addons": false, "pin_enabled": false }])),
        "sync_get_library_delta_cursor" | "sync_get_watch_progress_delta_cursor" => (200, json!(state.event)),
        "sync_pull_library" => { let (from, most) = (body["p_offset"].as_u64().unwrap() as usize, body["p_limit"].as_u64().unwrap() as usize);
            (200, state.library.values().skip(from).take(most).cloned().collect()) }
        // As its page says: the newest 200 unless a "since" is given.
        "sync_pull_watch_progress" => { let mut all: Vec<Value> = state.places.values().cloned().collect();
            all.sort_by_key(|place| std::cmp::Reverse(place["last_watched"].as_i64().unwrap_or(0)));
            all.truncate(if body["p_since_last_watched"].is_null() { 200 } else { body["p_limit"].as_u64().unwrap_or(200) as usize });
            (200, Value::Array(all)) }
        "sync_pull_watched_items" => { let (page, size) = (body["p_page"].as_u64().unwrap() as usize, body["p_page_size"].as_u64().unwrap() as usize);
            (200, state.watched.iter().skip((page - 1) * size).take(size).cloned().collect()) }
        "sync_pull_library_delta" => (200, since(&state.library_events)),
        "sync_pull_watch_progress_delta" => (200, since(&state.place_events)),
        "sync_push_library_items" => { let items = body["p_items"].as_array().unwrap().clone();
            if items.len() > 500 { return (400, json!({})); }
            for item in items { state.add_item(item); } (204, Value::Null) }
        "sync_push_watch_progress" => { for place in body["p_entries"].as_array().unwrap().clone() {
            // Its own server's rule (github.com/NuvioMedia/self-host): no place under 90% for what is marked watched since.
            let done = place["position"].as_i64() >= place["duration"].as_i64().map(|all| all * 9 / 10);
            let seen = state.watched.iter().any(|row| ["content_id", "season", "episode"].iter().all(|field| row[*field] == place[*field]) && row["watched_at"].as_i64() >= place["last_watched"].as_i64());
            if done || !seen { state.add_place(place); } } (204, Value::Null) }
        "sync_delete_library_items" => { for key in body["p_keys"].as_array().unwrap() { state.drop_item(key["content_id"].as_str().unwrap()); } (204, Value::Null) }
        "sync_delete_watch_progress" => { for key in body["p_keys"].as_array().unwrap() { state.places.remove(key.as_str().unwrap()); } (204, Value::Null) }
        _ => (404, json!({ "message": "not on Core's list" })),
    }
}
