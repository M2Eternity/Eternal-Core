//! The Retro Games Club's free public API (playretrogamesclub.com/api/v1), shaped for Core.
//!
//! `current.json` (each event's current pick), `schedule.json` (periods and vote windows),
//! `games.json` (every past pick) and `index.json`. No key and no account. The documents could not be
//! read from where this was written, so every field is optional and looked up under the names the
//! club documents plus their usual spellings (`title`/`name`, `console`/`system`, `starts`/`start_date`,
//! ...); numbers may come as text; a list may come as an object keyed by event. Pure functions only:
//! club.rs fetches and caches.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::club_pages::{event_of_words, site_url};

const MAX_GAMES: usize = 3000;

fn get<'a>(value: &'a Value, keys: &[&str]) -> Option<&'a Value> {
    let object = value.as_object()?;
    keys.iter().find_map(|key| object.get(*key).filter(|v| !v.is_null()))
}

fn text_value(value: &Value) -> Option<String> {
    match value {
        Value::String(text) => Some(text.split_whitespace().collect::<Vec<_>>().join(" ")),
        Value::Number(number) => Some(number.to_string()),
        _ => None,
    }.filter(|t| !t.is_empty()).map(|t| t.chars().take(300).collect())
}

fn each<'a>(value: &'a Value, keys: &[&str]) -> impl Iterator<Item = &'a Value> + 'a {
    let object = value.as_object();
    let keys: Vec<String> = keys.iter().map(|k| k.to_string()).collect();
    keys.into_iter().filter_map(move |key| object.and_then(|o| o.get(&key)).filter(|v| !v.is_null()))
}

fn text(value: &Value, keys: &[&str]) -> Option<String> {
    each(value, keys).find_map(text_value)
}

fn number_value(value: &Value) -> Option<f64> {
    match value {
        Value::Number(number) => number.as_f64(),
        Value::String(text) => {
            let cleaned: String = text.chars().filter(|c| *c != ',').collect();
            let start = cleaned.find(|c: char| c.is_ascii_digit())?;
            let rest = &cleaned[start..];
            let end = rest.find(|c: char| !(c.is_ascii_digit() || c == '.')).unwrap_or(rest.len());
            rest[..end].trim_end_matches('.').parse().ok()
        }
        Value::Object(_) => get(value, &["main", "hours", "value", "count", "total", "average", "avg"]).and_then(number_value),
        _ => None,
    }.filter(|n: &f64| n.is_finite() && *n >= 0.0)
}

fn number(value: &Value, keys: &[&str]) -> Option<f64> {
    each(value, keys).find_map(number_value)
}

fn count(value: &Value, keys: &[&str]) -> Option<u64> {
    number(value, keys).map(|n| n as u64)
}

/// An https address: the club's own (relative paths resolved), or any https link for guides and manuals.
fn url(value: &Value, keys: &[&str], any_host: bool) -> Option<String> {
    each(value, keys).find_map(|found| {
        let raw = match found {
            Value::Object(_) => text(found, &["url", "href", "link"])?,
            other => text_value(other)?,
        };
        site_url(&raw).or_else(|| (any_host && raw.starts_with("https://") && !raw.contains(char::is_whitespace)).then(|| raw.chars().take(400).collect()))
    })
}

/// A date or date-time as the API writes it (the frontend reads ISO dates and epoch numbers).
fn when(value: &Value, keys: &[&str]) -> Option<String> {
    each(value, keys).find_map(|found| match found {
        Value::Number(number) => {
            let n = number.as_f64()?;
            // Epoch milliseconds or seconds, written out as seconds.
            Some(format!("{}", if n > 1e11 { (n / 1000.0) as i64 } else { n as i64 }))
        }
        other => text_value(other).filter(|t| t.len() <= 40),
    })
}

fn event_code(value: &str) -> Option<&'static str> {
    event_of_words(value)
}

const EVENT_KEYS: [&str; 9] = ["event", "event_id", "event_code", "type", "kind", "key", "code", "slug", "id"];

/// The event an object names: as text ("gotw", "Game of the Week") or as an object ({"code": "gotw", "name": ...}).
fn event_in(value: &Value, keys: &[&str]) -> Option<&'static str> {
    each(value, keys).find_map(|found| match found {
        Value::Object(_) => text(found, &["code", "id", "slug", "key", "short", "name", "label", "title"]).as_deref().and_then(event_code),
        other => text_value(other).as_deref().and_then(event_code),
    })
}

/// An event's own name, when the event is an object ({"name": "Christmas Special"}).
fn event_label(value: &Value) -> Option<String> {
    each(value, &["event"]).find(|v| v.is_object()).and_then(|event| text(event, &["name", "label", "title"]))
}

fn slug_of_page(page: &str) -> Option<String> {
    let path = page.split(".com").nth(1)?.split(['?', '#']).next()?;
    let rest = path.strip_prefix("/games/")?.trim_end_matches('/');
    (!rest.is_empty() && !rest.contains('/')).then(|| rest.to_ascii_lowercase())
}

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct RaSet {
    pub id: Option<u64>,
    pub url: Option<String>,
}

fn ra_set(value: &Value) -> Option<RaSet> {
    let found = get(value, &["retroachievements", "ra", "ra_set", "ra_game_id", "ra_id", "ra_ids", "retroachievements_id", "ra_game", "achievements"])?;
    let from = |item: &Value| -> Option<RaSet> {
        match item {
            Value::Number(n) => n.as_u64().map(|id| RaSet { id: Some(id), url: Some(format!("https://retroachievements.org/game/{id}")) }),
            Value::String(text) => {
                let id = text.split("retroachievements.org/game/").nth(1).unwrap_or(text)
                    .trim_end_matches('/').split(['/', '?', '#']).next().and_then(|n| n.parse::<u64>().ok());
                id.map(|id| RaSet { id: Some(id), url: Some(format!("https://retroachievements.org/game/{id}")) })
            }
            Value::Object(_) => {
                let id = count(item, &["id", "game_id", "ra_game_id"]);
                let url = text(item, &["url", "link"]).filter(|u| u.starts_with("https://retroachievements.org/"))
                    .or_else(|| id.map(|id| format!("https://retroachievements.org/game/{id}")));
                (id.is_some() || url.is_some()).then_some(RaSet { id, url })
            }
            Value::Bool(true) => Some(RaSet::default()),
            _ => None,
        }
    };
    match found {
        Value::Array(items) => items.iter().find_map(from),
        other => from(other),
    }
}

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Period {
    pub event: Option<String>,
    pub label: Option<String>,
    pub starts: Option<String>,
    pub ends: Option<String>,
    /// When the pick is revealed, where the API says.
    pub reveal: Option<String>,
}

fn period(value: &Value) -> Option<Period> {
    let out = Period {
        event: event_in(value, &["event", "event_id", "type", "kind"]).map(String::from),
        label: text(value, &["label", "name", "period", "title"]),
        starts: when(value, &["starts", "start", "starts_at", "start_date", "start_at", "from", "begins"]),
        ends: when(value, &["ends", "end", "ends_at", "end_date", "end_at", "until", "to"]),
        reveal: when(value, &["reveal", "reveals", "reveal_at", "reveals_at", "revealed_at", "announce", "announced_at"]),
    };
    (out.starts.is_some() || out.ends.is_some() || out.label.is_some() || out.reveal.is_some()).then_some(out)
}

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct VoteWindow {
    pub event: Option<String>,
    pub label: Option<String>,
    /// "open", "closed", "upcoming", as the API words it.
    pub status: Option<String>,
    pub opens: Option<String>,
    pub closes: Option<String>,
}

fn vote(value: &Value) -> Option<VoteWindow> {
    if let Some(status) = text_value(value) {
        return Some(VoteWindow { status: Some(status), ..Default::default() });
    }
    if let Value::Bool(open) = value {
        return Some(VoteWindow { status: Some(if *open { "open" } else { "closed" }.into()), ..Default::default() });
    }
    let out = VoteWindow {
        event: event_in(value, &["event", "event_id", "type", "kind"]).map(String::from),
        label: text(value, &["label", "name", "title", "period"]),
        status: text(value, &["status", "state", "phase"]).or_else(|| get(value, &["open", "is_open"]).and_then(Value::as_bool)
            .map(|open| if open { "open".into() } else { "closed".into() })),
        opens: when(value, &["opens", "opens_at", "open_at", "starts", "start", "starts_at", "from", "open_date"]),
        closes: when(value, &["closes", "closes_at", "close_at", "ends", "end", "ends_at", "until", "close_date"]),
    };
    (out.status.is_some() || out.opens.is_some() || out.closes.is_some()).then_some(out)
}

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Pick {
    /// week, month, romhack, season or special.
    pub event: String,
    /// The event's own name ("Game of the Week", "Christmas Special").
    pub label: Option<String>,
    pub title: String,
    pub console: Option<String>,
    pub romhack: bool,
    pub starts: Option<String>,
    pub ends: Option<String>,
    /// Time to beat, hours.
    pub hours: Option<f64>,
    pub guide: Option<String>,
    pub manual: Option<String>,
    pub retro_achievements: Option<RaSet>,
    pub beaten: Option<u64>,
    pub hundred: Option<u64>,
    pub mastered: Option<u64>,
    pub rating: Option<f64>,
    pub cover: Option<String>,
    pub page: Option<String>,
    pub slug: Option<String>,
    pub year: Option<String>,
    pub genre: Option<String>,
    pub developer: Option<String>,
    pub next: Option<Period>,
    pub vote: Option<VoteWindow>,
}

const PICK_KEYS: [&str; 5] = ["pick", "game", "current", "current_pick", "item"];

/// One object to read a pick from: the event entry's nested period and stats, then the entry itself,
/// then the pick (which wins where both say something).
fn merged(entry: &Value) -> (Value, bool) {
    let pick = each(entry, &PICK_KEYS).find(|v| v.is_object());
    let mut map = Map::new();
    let mut add = |value: Option<&Value>, skip_picks: bool| {
        if let Some(Value::Object(object)) = value {
            for (key, item) in object {
                if item.is_null() || skip_picks && PICK_KEYS.contains(&key.as_str()) && item.is_object() { continue; }
                map.insert(key.clone(), item.clone());
            }
        }
    };
    add(get(entry, &["period", "current_period"]), false);
    add(get(entry, &["stats", "counts"]), false);
    add(Some(entry), true);
    if let Some(pick) = pick {
        add(get(pick, &["stats", "counts"]), false);
        add(Some(pick), false);
    }
    (Value::Object(map), pick.is_some())
}

fn pick_of(entry: &Value, key: Option<&str>) -> Option<Pick> {
    let (pick, nested) = merged(entry);
    let title = if nested { text(&pick, &["title", "name", "game_title", "game"]) } else { text(&pick, &["title", "game_title", "game", "name"]) }?;
    let event = event_in(entry, &EVENT_KEYS)
        .or_else(|| key.and_then(event_code))
        .or_else(|| text(entry, &["event_name", "label", "name"]).as_deref().and_then(event_code))
        .or_else(|| event_in(&pick, &["event", "event_id", "event_code"]))?;
    let console = text(&pick, &["console", "system", "platform", "sys"]);
    let label = event_label(entry).or_else(|| text(entry, &["event_name", "event_label", "label"]))
        .or_else(|| if nested { text(entry, &["name", "title"]) } else { None });
    let romhack = event == "romhack" || console.as_deref().is_some_and(|c| c.to_ascii_lowercase().contains("romhack"))
        || get(&pick, &["romhack", "is_romhack"]).and_then(Value::as_bool).unwrap_or(false);
    let page = url(&pick, &["page", "url", "page_url", "link", "permalink"], false);
    let next = each(&pick, &["next_period", "next", "upcoming"]).find_map(period);
    let vote = each(&pick, &["vote", "vote_status", "voting", "votes"]).find_map(vote);
    let found = Pick {
        event: event.into(),
        label,
        title,
        console: console.map(|c| c.replace(" romhack", "").replace(" Romhack", "")),
        romhack,
        starts: when(&pick, &["starts", "start", "starts_at", "start_date", "start_at", "from"]),
        ends: when(&pick, &["ends", "end", "ends_at", "end_date", "end_at", "until", "to"]),
        hours: number(&pick, &["time_to_beat", "hltb_hours", "hltb", "hours", "ttb", "time_to_beat_hours"]),
        guide: url(&pick, &["guide_url", "guide", "guide_link"], true),
        manual: url(&pick, &["manual_url", "manual", "manual_link"], true),
        retro_achievements: ra_set(&pick),
        beaten: count(&pick, &["beaten", "beaten_count", "beats", "clears", "completions"]),
        hundred: count(&pick, &["completed_100", "hundred", "100", "100%", "at_100", "percent_100", "perfect", "completed"]),
        mastered: count(&pick, &["mastered", "mastered_count", "masteries"]),
        rating: number(&pick, &["rating", "avg_rating", "average_rating", "score"]).filter(|r| *r <= 10.0),
        cover: url(&pick, &["cover", "cover_url", "image", "box_art", "boxart", "art", "img"], true),
        slug: text(&pick, &["slug"]).filter(|s| event_code(s).is_none() || s.contains('-')).or_else(|| page.as_deref().and_then(slug_of_page)),
        page,
        year: text(&pick, &["release_year", "year", "released"]),
        genre: text(&pick, &["genre"]).or_else(|| get(&pick, &["genres"]).and_then(Value::as_array)
            .map(|list| list.iter().filter_map(text_value).take(3).collect::<Vec<_>>().join(", ")).filter(|g| !g.is_empty())),
        developer: text(&pick, &["developer", "developers"]),
        next,
        vote,
    };
    Some(found)
}

/// Event entries of current.json: an array, an object holding one (`events`, `picks`, `current`),
/// or an object keyed by event ("gotw": {...}).
fn entries(root: &Value) -> Vec<(Option<String>, &Value)> {
    match root {
        Value::Array(items) => items.iter().map(|item| (None, item)).collect(),
        Value::Object(object) => {
            for key in ["events", "picks", "current", "data", "items"] {
                if let Some(inner) = object.get(key).filter(|v| v.is_array() || v.is_object()) {
                    let found = entries(inner);
                    if !found.is_empty() { return found; }
                }
            }
            let keyed: Vec<_> = object.iter().filter(|(key, value)| value.is_object() && event_code(key).is_some())
                .map(|(key, value)| (Some(key.clone()), value)).collect();
            if !keyed.is_empty() { return keyed; }
            if get(root, &["title", "name", "pick", "game"]).is_some() { vec![(None, root)] } else { Vec::new() }
        }
        _ => Vec::new(),
    }
}

pub fn current_picks(root: &Value) -> Vec<Pick> {
    let mut picks: Vec<Pick> = Vec::new();
    for (key, entry) in entries(root) {
        // An event can hold several current picks (two specials at once).
        let many = get(entry, &["picks", "games"]).and_then(Value::as_array);
        let found: Vec<Pick> = match many {
            Some(list) => list.iter().filter_map(|item| {
                let mut merged = entry.as_object().cloned().unwrap_or_default();
                merged.remove("picks"); merged.remove("games");
                merged.insert("pick".into(), item.clone());
                pick_of(&Value::Object(merged), key.as_deref())
            }).collect(),
            None => pick_of(entry, key.as_deref()).into_iter().collect(),
        };
        for pick in found {
            if picks.iter().any(|p| p.event == pick.event && p.title == pick.title) { continue; }
            picks.push(pick);
        }
        if picks.len() >= 12 { break; }
    }
    // The club's order: week, month, romhack, season, specials.
    let rank = |event: &str| ["week", "month", "romhack", "season", "special"].iter().position(|e| *e == event).unwrap_or(9);
    picks.sort_by_key(|pick| rank(&pick.event));
    picks
}

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Schedule {
    pub periods: Vec<Period>,
    pub votes: Vec<VoteWindow>,
}

/// schedule.json: every object that carries dates, read as a period or (when it speaks of votes) a
/// vote window. The event comes from the object or from the key it sits under.
pub fn schedule(root: &Value) -> Schedule {
    let mut out = Schedule::default();
    fn walk(value: &Value, event: Option<&'static str>, voting: bool, depth: usize, out: &mut Schedule) {
        if depth > 5 || out.periods.len() + out.votes.len() > 400 { return; }
        match value {
            Value::Array(items) => for item in items { walk(item, event, voting, depth + 1, out); },
            Value::Object(object) => {
                let kind = text(value, &["type", "kind", "phase"]).unwrap_or_default().to_ascii_lowercase();
                let is_vote = voting || kind.contains("vote") || object.keys().any(|k| k.starts_with("opens") || k.starts_with("closes"));
                let own_event = event_in(value, &["event", "event_id", "event_code"]).or(event);
                let has_dates = object.keys().any(|k| ["start", "end", "open", "close", "from", "until", "reveal"].iter().any(|w| k.contains(w)));
                if has_dates {
                    if is_vote {
                        if let Some(mut window) = vote(value) { window.event = window.event.or(own_event.map(String::from)); out.votes.push(window); }
                    } else if let Some(mut found) = period(value) {
                        found.event = found.event.or(own_event.map(String::from));
                        out.periods.push(found);
                    }
                }
                for (key, child) in object {
                    if !(child.is_object() || child.is_array()) { continue; }
                    let lower = key.to_ascii_lowercase();
                    let child_vote = is_vote && has_dates || lower.contains("vote");
                    walk(child, event_code(key).or(own_event), child_vote, depth + 1, out);
                }
            }
            _ => {}
        }
    }
    walk(root, None, false, 0, &mut out);
    out
}

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct PickRun {
    pub event: String,
    pub period: Option<String>,
    pub starts: Option<String>,
    pub ends: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct PastGame {
    pub title: String,
    pub console: Option<String>,
    pub year: Option<String>,
    pub genre: Option<String>,
    pub developer: Option<String>,
    pub publisher: Option<String>,
    pub retro_achievements: Option<RaSet>,
    pub hours: Option<f64>,
    pub guide: Option<String>,
    pub manual: Option<String>,
    pub beaten: Option<u64>,
    pub hundred: Option<u64>,
    pub mastered: Option<u64>,
    pub rating: Option<f64>,
    pub page: Option<String>,
    pub slug: Option<String>,
    pub cover: Option<String>,
    pub picks: Vec<PickRun>,
}

pub fn games(root: &Value) -> Vec<PastGame> {
    let list: Vec<&Value> = match root {
        Value::Array(items) => items.iter().collect(),
        Value::Object(object) => match ["games", "data", "items", "picks"].iter().find_map(|k| object.get(*k)) {
            Some(Value::Array(items)) => items.iter().collect(),
            Some(Value::Object(map)) => map.values().collect(),
            _ => object.values().filter(|v| v.is_object()).collect(),
        },
        _ => Vec::new(),
    };
    let mut out = Vec::new();
    for game in list.into_iter().take(MAX_GAMES) {
        let Some(title) = text(game, &["title", "name", "game_title"]) else { continue };
        let page = url(game, &["page", "url", "page_url", "link", "permalink"], false);
        let runs = get(game, &["picks", "runs", "events", "history"]).and_then(Value::as_array).map(|items| items.iter().filter_map(|run| {
            let event = event_in(run, &["event", "event_id", "event_code", "type", "kind"])
                .or_else(|| text_value(run).as_deref().and_then(event_code))?;
            Some(PickRun { event: event.into(), period: text(run, &["period", "label", "name"]),
                starts: when(run, &["starts", "start", "starts_at", "start_date", "from"]),
                ends: when(run, &["ends", "end", "ends_at", "end_date", "until", "to"]) })
        }).collect()).unwrap_or_else(|| {
            // A game with its one pick inline.
            event_in(game, &["event", "event_id", "type"]).map(|event| vec![PickRun { event: event.into(),
                period: text(game, &["period"]), starts: when(game, &["starts", "start", "start_date"]), ends: when(game, &["ends", "end", "end_date"]) }])
                .unwrap_or_default()
        });
        out.push(PastGame {
            title,
            console: text(game, &["console", "system", "platform", "sys"]).map(|c| c.replace(" romhack", "").replace(" Romhack", "")),
            year: text(game, &["release_year", "year", "released"]),
            genre: text(game, &["genre"]).or_else(|| get(game, &["genres"]).and_then(Value::as_array)
                .map(|list| list.iter().filter_map(text_value).take(3).collect::<Vec<_>>().join(", ")).filter(|g| !g.is_empty())),
            developer: text(game, &["developer", "developers"]),
            publisher: text(game, &["publisher", "publishers"]),
            retro_achievements: ra_set(game),
            hours: number(game, &["hltb_hours", "time_to_beat", "hltb", "hours", "ttb"]),
            guide: url(game, &["guide_url", "guide", "guide_link"], true),
            manual: url(game, &["manual_url", "manual", "manual_link"], true),
            beaten: count(game, &["beaten", "beaten_count", "beats", "clears"]),
            hundred: count(game, &["completed_100", "hundred", "100", "100%", "at_100", "perfect", "completed"]),
            mastered: count(game, &["mastered", "mastered_count"]),
            rating: number(game, &["rating", "avg_rating", "average_rating", "score"]).filter(|r| *r <= 10.0),
            cover: url(game, &["cover", "cover_url", "image", "box_art", "boxart", "art", "img"], true),
            slug: text(game, &["slug"]).or_else(|| page.as_deref().and_then(slug_of_page)),
            page,
            picks: runs,
        });
    }
    out
}

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct IndexInfo {
    pub discord: Option<String>,
    pub forum: Option<String>,
    pub players: Option<u64>,
    pub beaten: Option<u64>,
}

/// Links and totals anywhere in index.json (or the other documents): a Discord invite, a forum, club totals.
pub fn index_info(documents: &[&Value]) -> IndexInfo {
    let mut out = IndexInfo::default();
    fn walk(value: &Value, key: &str, depth: usize, out: &mut IndexInfo) {
        if depth > 6 { return; }
        match value {
            Value::String(text) => {
                let lower = text.to_ascii_lowercase();
                if out.discord.is_none() && lower.starts_with("https://") && (lower.contains("discord.gg/") || lower.contains("discord.com/invite/")
                    || lower.contains("discord.com/channels/")) && !lower.contains(char::is_whitespace) {
                    out.discord = Some(text.chars().take(200).collect());
                }
                if out.forum.is_none() && lower.starts_with("https://") && (key.contains("forum") || lower.contains("/forum")) && !lower.contains(char::is_whitespace) {
                    out.forum = Some(text.chars().take(200).collect());
                }
            }
            Value::Number(_) if depth <= 3 => {
                let key = key.to_ascii_lowercase();
                if out.players.is_none() && (key == "players" || key == "members" || key == "player_count" || key == "member_count") {
                    out.players = number_value(value).map(|n| n as u64);
                }
                if out.beaten.is_none() && (key == "games_beaten" || key == "beaten_total" || key == "total_beaten" || key == "club_games_beaten") {
                    out.beaten = number_value(value).map(|n| n as u64);
                }
            }
            Value::Array(items) => for item in items.iter().take(200) { walk(item, key, depth + 1, out); },
            Value::Object(object) => for (k, v) in object { walk(v, k, depth + 1, out); },
            _ => {}
        }
    }
    for document in documents { walk(document, "", 0, &mut out); }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_current_picks_in_several_shapes() {
        let keyed = json!({"gotw": {"title": "DuckTales", "console": "NES", "starts": "2026-12-13", "ends": "2026-12-19",
            "time_to_beat": 1.5, "beaten": "30", "completed_100": 3, "rating": 6.9, "ra_game_id": 1448,
            "cover": "/img/1448.png", "page": "/games/ducktales-nes/", "guide_url": "https://gamefaqs.gamespot.com/x"}});
        let picks = current_picks(&keyed);
        assert_eq!(picks.len(), 1);
        let pick = &picks[0];
        assert_eq!((pick.event.as_str(), pick.title.as_str()), ("week", "DuckTales"));
        assert_eq!((pick.beaten, pick.hundred, pick.rating, pick.hours), (Some(30), Some(3), Some(6.9), Some(1.5)));
        assert_eq!(pick.slug.as_deref(), Some("ducktales-nes"));
        assert_eq!(pick.cover.as_deref(), Some("https://www.playretrogamesclub.com/img/1448.png"));
        assert_eq!(pick.retro_achievements.as_ref().and_then(|r| r.id), Some(1448));

        let listed = json!({"events": [{"event": "gotm", "name": "Game of the Month", "pick": {"name": "Shadow of the Colossus", "system": "PS2"},
            "period": {"start_date": "2026-12-01", "end_date": "2026-12-31"}, "vote": {"status": "upcoming", "opens_at": "2026-12-28T19:00:00Z"},
            "next_period": {"label": "January 2027", "starts": "2027-01-01"}},
            {"event": "special", "name": "Christmas Special", "picks": [{"title": "Nightmare Before Christmas"}, {"title": "Another"}]}]});
        let picks = current_picks(&listed);
        assert_eq!(picks.len(), 3);
        assert_eq!(picks[0].label.as_deref(), Some("Game of the Month"));
        assert_eq!(picks[0].ends.as_deref(), Some("2026-12-31"));
        assert_eq!(picks[0].vote.as_ref().and_then(|v| v.status.as_deref()), Some("upcoming"));
        assert_eq!(picks[0].next.as_ref().and_then(|n| n.label.as_deref()), Some("January 2027"));
        assert_eq!(picks[2].label.as_deref(), Some("Christmas Special"));

        let objects = json!([{"event": {"code": "rhotm", "name": "Romhack of the Month"}, "game": {"title": "Banjo-Kazooie: Gruntch", "console": "N64 romhack"}}]);
        let picks = current_picks(&objects);
        assert_eq!((picks[0].event.as_str(), picks[0].label.as_deref(), picks[0].console.as_deref()), ("romhack", Some("Romhack of the Month"), Some("N64")));
    }

    #[test]
    fn reads_schedule_and_games() {
        let doc = json!({"periods": [{"event": "gotw", "starts": "2026-12-20", "ends": "2026-12-26"}],
            "votes": [{"event": "gotm", "opens": "2026-12-28T19:00:00Z", "closes": "2026-12-31T23:59:00Z"}]});
        let found = schedule(&doc);
        assert_eq!(found.periods.len(), 1);
        assert_eq!(found.votes.len(), 1);
        assert_eq!(found.votes[0].event.as_deref(), Some("month"));

        let list = json!([{"title": "Paper Mario", "console": "N64", "release_year": 2000, "genre": "RPG", "hltb_hours": "23.1",
            "beaten": 26, "rating": 8.5, "page": "https://www.playretrogamesclub.com/games/paper-mario-n64/",
            "picks": [{"event": "gots", "period": "October to December 2026", "starts": "2026-10-01", "ends": "2026-12-31"}]}]);
        let past = games(&list);
        assert_eq!(past[0].year.as_deref(), Some("2000"));
        assert_eq!(past[0].picks[0].event, "season");
        assert_eq!(past[0].slug.as_deref(), Some("paper-mario-n64"));
    }
}
