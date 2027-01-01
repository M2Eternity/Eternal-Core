//! Core 4.1.0 (M35Skip): where an episode's intro, recap and credits are, from TheIntroDB (https://theintrodb.org/docs, its
//! API terms read 1 Jan 2027: free for an app on the person's own device, 30 requests in 10 s and 5,000 a day, no copy of the
//! database). Asked once per title and length, with the file's length; kept in memory only, never on disk. No account.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

const BASE: &str = "https://api.theintrodb.org/v4/media";
static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| reqwest::Client::builder()
    .timeout(Duration::from_secs(8)).user_agent(concat!("Core/", env!("CARGO_PKG_VERSION"))).build().unwrap_or_default());

#[derive(Deserialize, Clone, Copy)]
struct Times { start_ms: Option<u64>, end_ms: Option<u64> }
#[derive(Deserialize, Default)]
struct Answer {
    #[serde(default)] intro: Option<Vec<Times>>,
    #[serde(default)] recap: Option<Vec<Times>>,
    #[serde(default)] credits: Option<Vec<Times>>,
}
type Span = (Option<u64>, Option<u64>);
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct Parts { intro: Vec<Span>, recap: Vec<Span>, credits: Vec<Span> }

/// Pure: the question, or nothing for an id that isn't IMDb's.
fn url_for(imdb: &str, season: Option<u32>, episode: Option<u32>, duration_ms: u64) -> Option<String> {
    let digits = imdb.strip_prefix("tt")?;
    if !(6..=10).contains(&digits.len()) || !digits.bytes().all(|b| b.is_ascii_digit()) { return None; }
    // Their own limits for a length: 5 minutes to 6 hours.
    if !(300_000..=21_600_000).contains(&duration_ms) { return None; }
    let place = match (season, episode) {
        (Some(season), Some(episode)) => format!("&season={season}&episode={episode}"),
        (None, None) => String::new(),
        _ => return None,
    };
    Some(format!("{BASE}?imdb_id={imdb}{place}&duration_ms={duration_ms}"))
}

fn parse(text: &str) -> Option<Parts> {
    let answer: Answer = serde_json::from_str(text).ok()?;
    let spans = |list: Option<Vec<Times>>| list.unwrap_or_default().into_iter().take(6).map(|times| (times.start_ms, times.end_ms)).collect();
    Some(Parts { intro: spans(answer.intro), recap: spans(answer.recap), credits: spans(answer.credits) })
}

#[derive(Default)]
struct State { known: HashMap<String, Option<Parts>>, wait_until: Option<Instant> }
static STATE: LazyLock<Mutex<State>> = LazyLock::new(Default::default);

/// Their parts for a title, or nothing when they have none, don't answer or asked Core to wait.
#[tauri::command]
pub async fn intro_parts(imdb: String, season: Option<u32>, episode: Option<u32>, duration_ms: u64) -> Option<Parts> {
    let url = url_for(&imdb, season, episode, duration_ms)?;
    {
        let state = STATE.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(known) = state.known.get(&url) { return known.clone(); }
        if state.wait_until.is_some_and(|until| until > Instant::now()) { return None; }
    }
    let answer = CLIENT.get(&url).send().await.ok()?;
    let status = answer.status().as_u16();
    if status == 429 {
        let wait = answer.headers().get("retry-after").and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<u64>().ok()).unwrap_or(60).min(86_400);
        STATE.lock().unwrap_or_else(|e| e.into_inner()).wait_until = Some(Instant::now() + Duration::from_secs(wait));
        return None;
    }
    let found = match status { 200 => parse(&answer.text().await.ok()?), 404 => None, _ => return None };
    let mut state = STATE.lock().unwrap_or_else(|e| e.into_inner());
    if state.known.len() > 400 { state.known.clear(); }
    state.known.insert(url, found.clone());
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_only_for_imdb_titles_with_a_real_length() {
        assert_eq!(url_for("tt0903747", Some(1), Some(3), 2_880_000).as_deref(),
            Some("https://api.theintrodb.org/v4/media?imdb_id=tt0903747&season=1&episode=3&duration_ms=2880000"));
        assert!(url_for("tt0903747", None, None, 7_200_000).is_some());
        assert!(url_for("kitsu:12", None, None, 7_200_000).is_none());
        assert!(url_for("tt09&x=1", None, None, 7_200_000).is_none());
        assert!(url_for("tt0903747", Some(1), None, 2_880_000).is_none());
        assert!(url_for("tt0903747", None, None, 30_000).is_none());
    }

    #[test]
    fn reads_their_answer_with_missing_kinds_and_open_ends() {
        let parts = parse(r#"{"tvdb_id":1,"type":"tv","intro":[{"start_ms":null,"end_ms":92000}],"credits":[{"start_ms":2700000,"end_ms":null}],"preview":[]}"#).unwrap();
        assert_eq!(parts.intro, vec![(None, Some(92_000))]);
        assert_eq!(parts.credits, vec![(Some(2_700_000), None)]);
        assert!(parts.recap.is_empty());
        assert!(parse("<html>").is_none());
    }
}
