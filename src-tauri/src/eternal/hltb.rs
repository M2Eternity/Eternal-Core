//! How long to beat, ported from Core Legacy (Eternal-Core 3.3.12-3.3.15, coreHltb.ts).
//!
//! HowLongToBeat has no public API. Like Core Legacy, Core reads the site's own search: the
//! search path from its Next.js scripts, a short-lived token from `<path>/init`, then a POST search.
//! It is polite and quiet: one request every 1.5 s at most, the token reused for 10 minutes, every
//! lookup paused for 30 minutes after a refusal or an answer that doesn't parse, and `None` on any
//! trouble so the UI hides the times. The frontend caches results per game (src/eternal/hltb.ts).

use serde::Serialize;
use serde_json::{json, Value};
use std::sync::LazyLock;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

const BASE: &str = "https://howlongtobeat.com";
const SEARCH_PATHS: [&str; 2] = ["/api/search", "/api/s"];
const GAP: Duration = Duration::from_millis(1500);
const TOKEN_TTL: Duration = Duration::from_secs(600);
const PAUSE: Duration = Duration::from_secs(1800);
const SEARCH_CALL_SPAN: usize = 600;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HltbTimes {
    /// Hours, one decimal; 0 when HowLongToBeat has none for that style.
    pub main: f64,
    pub extras: f64,
    pub completionist: f64,
    pub game_id: i64,
    pub name: String,
}

#[derive(Clone, Default)]
struct Token {
    token: Option<String>,
    key: Option<String>,
    value: Option<String>,
}

#[derive(Default)]
struct State {
    last_request: Option<Instant>,
    paused_until: Option<Instant>,
    path: Option<String>,
    token: Option<(Token, Instant)>,
}

static STATE: LazyLock<Mutex<State>> = LazyLock::new(|| Mutex::new(State::default()));
static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36")
        .timeout(Duration::from_secs(15))
        .build()
        .unwrap_or_default()
});

/// Names as HowLongToBeat writes them: marks and edition noise dropped, punctuation to spaces, lower case.
pub fn normalize(name: &str) -> String {
    let mut text: String = name.chars().filter(|c| !matches!(c, '™' | '®' | '©')).collect();
    // Region and revision tags from ROM names, and anything in square brackets.
    for (open, close) in [('(', ')'), ('[', ']')] {
        let mut out = String::new();
        let mut rest = text.as_str();
        while let Some(start) = rest.find(open) {
            let Some(len) = rest[start..].find(close) else { break };
            let inner = rest[start + 1..start + len].to_ascii_lowercase();
            let noise = open == '[' || ["usa", "europe", "japan", "world"].contains(&inner.as_str())
                || inner.starts_with("rev ") || inner.starts_with('v') && inner[1..].starts_with(|c: char| c.is_ascii_digit())
                || inner.starts_with("en");
            out.push_str(&rest[..start]);
            if !noise { out.push_str(&rest[start..start + len + 1]); }
            rest = &rest[start + len + 1..];
        }
        out.push_str(rest);
        text = out;
    }
    let spaced: String = text.chars().map(|c| if ":-–—_.,!?'\"".contains(c) { ' ' } else { c }).collect();
    spaced.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase()
}

/// The search call's path in one of the site's scripts: a fetch("/api/…") with POST close after it.
fn search_path_from_script(script: &str) -> Option<String> {
    let mut from = 0;
    while let Some(found) = script[from..].find("fetch(") {
        let at = from + found;
        from = at + 6;
        let rest = script[from..].trim_start();
        let Some(quote) = rest.chars().next().filter(|c| matches!(c, '"' | '\'' | '`')) else { continue };
        let rest = &rest[1..];
        let Some(path) = rest.strip_prefix("/api/") else { continue };
        let end = path.find(quote).unwrap_or(0);
        let path = path[..end].trim_end_matches('/');
        if path.is_empty() || !path.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '/') { continue; }
        if path.split('/').any(|part| ["init", "user", "logout", "error", "game"].contains(&part.to_ascii_lowercase().as_str())) { continue; }
        let window: String = script[at..].chars().take(SEARCH_CALL_SPAN).collect();
        let compact: String = window.chars().filter(|c| !c.is_whitespace()).collect();
        if compact.contains("method:\"POST\"") || compact.contains("method:'POST'") { return Some(format!("/api/{path}")); }
    }
    None
}

fn chunk_scripts(html: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut from = 0;
    while let Some(found) = html[from..].find("/_next/static/chunks/") {
        let at = from + found;
        from = at + 1;
        let start = html[..at].rfind(['"', '\'']).map(|i| i + 1).unwrap_or(at);
        let end = html[at..].find(['"', '\'']).map(|i| at + i).unwrap_or(html.len());
        let src = &html[start..end];
        if !src.ends_with(".js") { continue; }
        let url = if src.starts_with("http") { src.to_string() } else { format!("{BASE}{}{src}", if src.starts_with('/') { "" } else { "/" }) };
        if !out.contains(&url) { out.push(url); }
        if out.len() >= 40 { break; }
    }
    out
}

fn token_from_json(json: &Value) -> Option<Token> {
    let object = json.as_object()?;
    let mut out = Token { token: object.get("token").and_then(Value::as_str).map(str::to_owned), ..Default::default() };
    for (name, value) in object {
        let Some(value) = value.as_str() else { continue };
        if name == "token" { continue; }
        let lower = name.to_ascii_lowercase();
        if lower.contains("key") { out.key = Some(value.to_owned()); } else if lower.contains("val") { out.value = Some(value.to_owned()); }
    }
    (out.token.is_some() || out.key.is_some()).then_some(out)
}

fn edit_distance(a: &str, b: &str) -> usize {
    let s: Vec<char> = a.chars().take(120).collect();
    let t: Vec<char> = b.chars().take(120).collect();
    let mut previous: Vec<usize> = (0..=t.len()).collect();
    for i in 1..=s.len() {
        let mut current = vec![i; t.len() + 1];
        for j in 1..=t.len() {
            current[j] = (previous[j] + 1).min(current[j - 1] + 1).min(previous[j - 1] + usize::from(s[i - 1] != t[j - 1]));
        }
        previous = current;
    }
    previous[t.len()]
}

fn hours(seconds: Option<&Value>) -> f64 {
    let value = seconds.and_then(Value::as_f64).unwrap_or(0.0);
    if value > 0.0 { (value / 360.0).round() / 10.0 } else { 0.0 }
}

/// The row for this game: the Steam app id first, then the exact name or an alias, then the closest name
/// (no further than a third of the name's length).
fn pick_row<'a>(rows: &'a [Value], name: &str, app_id: Option<u32>) -> Option<&'a Value> {
    if let Some(id) = app_id {
        if let Some(row) = rows.iter().find(|row| row.get("profile_steam").and_then(Value::as_u64) == Some(u64::from(id))) { return Some(row); }
    }
    let want = normalize(name);
    if want.is_empty() { return None; }
    let row_name = |row: &Value| normalize(row.get("game_name").and_then(Value::as_str).unwrap_or_default());
    if let Some(row) = rows.iter().find(|row| row_name(row) == want
        || row.get("game_alias").and_then(Value::as_str).unwrap_or_default().split(',').any(|alias| normalize(alias) == want)) {
        return Some(row);
    }
    let best = rows.iter().map(|row| (edit_distance(&want, &row_name(row)), row))
        .min_by(|a, b| a.0.cmp(&b.0).then_with(|| {
            let count = |row: &Value| row.get("comp_all_count").and_then(Value::as_u64).unwrap_or(0);
            count(b.1).cmp(&count(a.1))
        }))?;
    (best.0 <= 2.max(want.chars().count() / 3)).then_some(best.1)
}

fn times_from_row(row: &Value) -> Option<HltbTimes> {
    let times = HltbTimes {
        main: hours(row.get("comp_main")),
        extras: hours(row.get("comp_plus")),
        completionist: hours(row.get("comp_100")),
        game_id: row.get("game_id").and_then(Value::as_i64).unwrap_or(0),
        name: row.get("game_name").and_then(Value::as_str).unwrap_or_default().to_owned(),
    };
    (times.main > 0.0 || times.extras > 0.0 || times.completionist > 0.0).then_some(times)
}

async fn polite(state: &mut State) {
    if let Some(last) = state.last_request {
        let since = last.elapsed();
        if since < GAP { tokio::time::sleep(GAP - since).await; }
    }
    state.last_request = Some(Instant::now());
}

async fn get_text(state: &mut State, url: &str) -> Result<String, ()> {
    polite(state).await;
    let response = CLIENT.get(url).header("Referer", format!("{BASE}/")).send().await.map_err(|_| ())?;
    if !response.status().is_success() { return Err(()); }
    response.text().await.map_err(|_| ())
}

async fn find_path(state: &mut State) -> Vec<String> {
    let mut paths = Vec::new();
    if let Some(path) = state.path.clone() { paths.push(path); }
    if paths.is_empty() {
        if let Ok(html) = get_text(state, BASE).await {
            for script in chunk_scripts(&html) {
                if let Ok(text) = get_text(state, &script).await {
                    if let Some(path) = search_path_from_script(&text) { paths.push(path); break; }
                }
            }
        }
    }
    for path in SEARCH_PATHS { if !paths.iter().any(|p| p == path) { paths.push(path.to_owned()); } }
    paths
}

async fn search(state: &mut State, path: &str, name: &str) -> Result<Vec<Value>, ()> {
    let token = match &state.token {
        Some((token, at)) if at.elapsed() < TOKEN_TTL => token.clone(),
        _ => {
            let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
            let text = get_text(state, &format!("{BASE}{path}/init?t={now}")).await.unwrap_or_default();
            let token = serde_json::from_str::<Value>(&text).ok().as_ref().and_then(token_from_json).unwrap_or_default();
            state.token = Some((token.clone(), Instant::now()));
            token
        }
    };
    let terms: Vec<String> = normalize(name).split(' ').filter(|t| !t.is_empty()).map(str::to_owned).collect();
    let mut body = json!({
        "searchType": "games", "searchTerms": terms, "searchPage": 1, "size": 20,
        "searchOptions": {
            "games": { "userId": 0, "platform": "", "sortCategory": "popular", "rangeCategory": "main", "rangeTime": { "min": 0, "max": 0 },
                "gameplay": { "perspective": "", "flow": "", "genre": "", "difficulty": "" }, "rangeYear": { "max": "", "min": "" }, "modifier": "hide_dlc" },
            "users": { "sortCategory": "postcount" }, "lists": { "sortCategory": "follows" }, "filter": "", "sort": 0, "randomizer": 0
        },
        "useCache": true
    });
    if let Some(key) = &token.key { body[key.as_str()] = Value::String(token.value.clone().unwrap_or_default()); }
    polite(state).await;
    let mut request = CLIENT.post(format!("{BASE}{path}")).json(&body)
        .header("Accept", "*/*").header("Origin", BASE).header("Referer", format!("{BASE}/"));
    if let Some(t) = &token.token { request = request.header("x-auth-token", t); }
    if let Some(k) = &token.key { request = request.header("x-hp-key", k).header("x-hp-val", token.value.clone().unwrap_or_default()); }
    let response = request.send().await.map_err(|_| ())?;
    if !response.status().is_success() { state.token = None; return Err(()); }
    let json: Value = response.json().await.map_err(|_| ())?;
    json.get("data").and_then(Value::as_array).map(|rows| rows.iter().take(40).cloned().collect()).ok_or(())
}

/// Times for a game, or `None` when HowLongToBeat has none or can't be reached right now.
pub async fn lookup(name: &str, app_id: Option<u32>) -> Option<HltbTimes> {
    let mut state = STATE.lock().await;
    if state.paused_until.is_some_and(|until| Instant::now() < until) { return None; }
    for path in find_path(&mut state).await {
        match search(&mut state, &path, name).await {
            Ok(rows) => {
                state.path = Some(path);
                return pick_row(&rows, name, app_id).and_then(times_from_row);
            }
            Err(()) => continue,
        }
    }
    state.paused_until = Some(Instant::now() + PAUSE);
    state.path = None;
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_normalised_like_core_legacy() {
        assert_eq!(normalize("Persona 3 Reload™"), "persona 3 reload");
        assert_eq!(normalize("Super Metroid (USA, Europe)"), "super metroid (usa europe)");
        assert_eq!(normalize("Super Metroid (USA) [!]"), "super metroid");
        assert_eq!(normalize("Half-Life: Alyx"), "half life alyx");
    }

    #[test]
    fn finds_the_post_search_call() {
        let script = r#"x=fetch("/api/search/init?t=1");y=fetch("/api/find/abc",{headers:{a:1},method:"POST"})"#;
        assert_eq!(search_path_from_script(script).as_deref(), Some("/api/find/abc"));
    }

    #[test]
    fn picks_the_steam_id_then_the_name() {
        let rows = vec![json!({"game_id": 1, "game_name": "Other", "profile_steam": 10, "comp_main": 3600}),
            json!({"game_id": 2, "game_name": "Hades", "comp_main": 72000})];
        assert_eq!(pick_row(&rows, "Hades", Some(10)).and_then(|r| r["game_id"].as_i64()), Some(1));
        assert_eq!(pick_row(&rows, "Hades", None).and_then(|r| r["game_id"].as_i64()), Some(2));
        assert_eq!(times_from_row(&rows[1]).map(|t| t.main), Some(20.0));
    }
}
