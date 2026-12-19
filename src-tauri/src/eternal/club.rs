//! The Retro Games Club (playretrogamesclub.com), Vonn's retro game club, in Core.
//!
//! Two sources, both public, no key, no account, nothing ever posted:
//! - the club's free API (club_api.rs): the current picks every 15 minutes at most, the schedule and
//!   the index hourly, the list of past picks every 6 hours (the club asks for no more than one read
//!   every few minutes);
//! - the club's public pages (club_pages.rs): home, leaderboards, nominations, Hall of Fame, reviews and
//!   the member's own page (from the club name Vonn types in Settings), at most once an hour, one page
//!   at a time with a pause between them, obeying robots.txt.
//! Everything read is kept in Core's data folder (%LOCALAPPDATA%\Core\Club) and served from there when
//! the club can't be reached. A page that stops parsing keeps its last good copy and is listed in
//! `unread`, so the screen can say so calmly.

use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::LazyLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::sync::Mutex;

use super::club_api::{self, IndexInfo, PastGame, Pick, Schedule};
use super::club_pages::{self, Board, HallOfFame, HomePage, Member, NominationGroup, Review, SITE};

const API: &str = "https://www.playretrogamesclub.com/api/v1";
const CURRENT_EVERY: u64 = 15 * 60;
const SCHEDULE_EVERY: u64 = 3600;
const GAMES_EVERY: u64 = 6 * 3600;
/// Asked for again ("Refresh") no sooner than this.
const FORCED_AFTER: u64 = 5 * 60;
const PAGES_EVERY: u64 = 3600;
const MEMBER_RETRY: u64 = 10 * 60;
/// After a failed read, wait this long before trying again.
const RETRY_AFTER: u64 = 2 * 60;
const PAGE_GAP: Duration = Duration::from_millis(1500);
const LIMIT: usize = 6 * 1024 * 1024;

static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| reqwest::Client::builder()
    .user_agent("Core (Eternal; a club member's TV app)")
    .timeout(Duration::from_secs(15))
    .build()
    .unwrap_or_default());
/// One read of the club at a time (the Club tab and the widget can ask together).
static READING: LazyLock<Mutex<()>> = LazyLock::new(|| Mutex::new(()));

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn folder() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(|root| PathBuf::from(root).join("Core").join("Club"))
}

fn load<T: DeserializeOwned + Default>(name: &str) -> T {
    folder().and_then(|dir| std::fs::read(dir.join(name)).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
}

fn keep<T: Serialize>(name: &str, value: &T) {
    let Some(dir) = folder() else { return };
    let _ = std::fs::create_dir_all(&dir);
    if let Ok(bytes) = serde_json::to_vec(value) {
        let temporary = dir.join(format!("{name}.tmp"));
        if std::fs::write(&temporary, bytes).is_ok() { let _ = std::fs::rename(&temporary, dir.join(name)); }
    }
}

async fn fetch(url: &str) -> Result<String, String> {
    let response = CLIENT.get(url).send().await.map_err(|_| "Couldn't reach the club".to_string())?;
    if !response.status().is_success() { return Err(format!("The club answered {}", response.status().as_u16())); }
    if response.content_length().is_some_and(|length| length as usize > LIMIT) { return Err("Too large".into()); }
    let bytes = response.bytes().await.map_err(|_| "Couldn't reach the club".to_string())?;
    if bytes.len() > LIMIT { return Err("Too large".into()); }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

async fn fetch_json(name: &str) -> Result<Value, String> {
    let text = fetch(&format!("{API}/{name}")).await?;
    serde_json::from_str(&text).map_err(|_| "The club's feed changed".to_string())
}

// ---------------------------------------------------------------------------------------------
// The API
// ---------------------------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct ApiCache {
    current: Value,
    current_at: u64,
    schedule: Value,
    index: Value,
    schedule_at: u64,
    games: Value,
    games_at: u64,
    tried_at: u64,
    failed: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Feed {
    /// When the picks were last read from the club (seconds since 1970), None if never.
    pub fetched_at: Option<u64>,
    /// The last read failed: what's shown is the copy kept on this PC.
    pub offline: bool,
    pub picks: Vec<Pick>,
    pub schedule: Schedule,
    pub games: Vec<PastGame>,
    pub links: IndexInfo,
}

pub async fn feed(force: bool) -> Feed {
    let _one = READING.lock().await;
    let mut cache: ApiCache = load("api.json");
    let time = now();
    let age = time.saturating_sub(cache.current_at);
    let due = cache.current_at == 0 || age >= CURRENT_EVERY || force && age >= FORCED_AFTER;
    if due && time.saturating_sub(cache.tried_at) >= RETRY_AFTER {
        cache.tried_at = time;
        match fetch_json("current.json").await {
            Ok(current) => {
                cache.current = current;
                cache.current_at = time;
                cache.failed = false;
                if time.saturating_sub(cache.schedule_at) >= SCHEDULE_EVERY {
                    tokio::time::sleep(PAGE_GAP).await;
                    if let Ok(schedule) = fetch_json("schedule.json").await { cache.schedule = schedule; cache.schedule_at = time; }
                    tokio::time::sleep(PAGE_GAP).await;
                    if let Ok(index) = fetch_json("index.json").await { cache.index = index; }
                }
                if time.saturating_sub(cache.games_at) >= GAMES_EVERY {
                    tokio::time::sleep(PAGE_GAP).await;
                    if let Ok(games) = fetch_json("games.json").await { cache.games = games; cache.games_at = time; }
                }
            }
            Err(error) => {
                cache.failed = true;
                eprintln!("[core] club feed: {error}");
            }
        }
        keep("api.json", &cache);
    }
    Feed {
        fetched_at: (cache.current_at > 0).then_some(cache.current_at),
        offline: cache.failed,
        picks: club_api::current_picks(&cache.current),
        schedule: club_api::schedule(&cache.schedule),
        games: club_api::games(&cache.games),
        links: club_api::index_info(&[&cache.index, &cache.current]),
    }
}

// ---------------------------------------------------------------------------------------------
// The pages
// ---------------------------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase", default)]
pub struct Site {
    pub fetched_at: Option<u64>,
    /// Pages that couldn't be read (or no longer parse) on the last try; their last good copy is kept.
    pub unread: Vec<String>,
    pub home: HomePage,
    pub boards: Vec<Board>,
    pub nominations: Vec<NominationGroup>,
    pub hall: HallOfFame,
    pub reviews: Vec<Review>,
    /// Vonn's own page, from the club name in Settings.
    pub member: Option<Member>,
}

/// What's kept on disk: the pages as read, and when each part was last asked for.
#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct SiteCache {
    site: Site,
    member_name: String,
    member_at: u64,
    member_tried: u64,
    tried_at: u64,
    disallowed: Vec<String>,
    robots_at: u64,
}

/// "Disallow" lines that apply to every robot (`User-agent: *`), or to Core by name.
fn disallowed(robots: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut applies = false;
    let mut in_agents = false;
    for raw in robots.lines() {
        let line = raw.split('#').next().unwrap_or("").trim();
        let Some((key, value)) = line.split_once(':') else { continue };
        let (key, value) = (key.trim().to_ascii_lowercase(), value.trim());
        if key == "user-agent" {
            let matches = value == "*" || value.to_ascii_lowercase().starts_with("core");
            applies = if in_agents { applies || matches } else { matches };
            in_agents = true;
        } else {
            in_agents = false;
            if applies && key == "disallow" && !value.is_empty() { out.push(value.to_string()); }
        }
    }
    out
}

fn allowed(rules: &[String], path: &str) -> bool {
    !rules.iter().any(|rule| path.starts_with(rule.trim_end_matches('*')))
}

/// A page's path on the club's site, from a full address the home page linked to.
fn path_of(url: Option<&String>, fallback: &str) -> String {
    url.and_then(|u| u.strip_prefix(SITE)).filter(|p| p.starts_with('/')).map(String::from).unwrap_or_else(|| fallback.to_string())
}

async fn page(rules: &[String], path: &str) -> Result<String, String> {
    if !allowed(rules, path) { return Err("The club asks apps not to read this page".into()); }
    fetch(&format!("{SITE}{path}")).await
}

pub async fn site(name: Option<String>, force: bool) -> Site {
    let _one = READING.lock().await;
    let mut cache: SiteCache = load("site.json");
    let mut site = std::mem::take(&mut cache.site);
    let time = now();
    let age = time.saturating_sub(site.fetched_at.unwrap_or(0));
    let due = site.fetched_at.is_none() || age >= PAGES_EVERY || force && age >= PAGES_EVERY / 6;
    if due && time.saturating_sub(cache.tried_at) >= RETRY_AFTER {
        cache.tried_at = time;
        site.unread.clear();
        if time.saturating_sub(cache.robots_at) >= 24 * 3600 {
            match fetch(&format!("{SITE}/robots.txt")).await {
                Ok(robots) => { cache.disallowed = disallowed(&robots); cache.robots_at = time; }
                // No robots.txt (or none readable) means nothing is asked of apps.
                Err(_) => { cache.disallowed.clear(); cache.robots_at = time; }
            }
            tokio::time::sleep(PAGE_GAP).await;
        }
        let mut read_any = false;
        match page(&cache.disallowed, "/").await {
            Ok(html) => {
                read_any = true;
                let home = club_pages::parse_home(&html);
                if home.picks.is_empty() && home.stats.players.is_none() { site.unread.push("home".into()); } else { site.home = home; }
            }
            Err(_) => site.unread.push("home".into()),
        }
        let hall_path = path_of(site.home.links.hall_of_fame.as_ref(), "/hall-of-fame/");
        let reviews_path = path_of(site.home.links.reviews.as_ref(), "/reviews/");
        let pages: [(&str, String); 4] = [("leaderboard", "/leaderboards/".into()), ("nominations", "/nominations/".into()),
            ("hallOfFame", hall_path), ("reviews", reviews_path)];
        for (section, path) in pages {
            tokio::time::sleep(PAGE_GAP).await;
            let Ok(html) = page(&cache.disallowed, &path).await else { site.unread.push(section.into()); continue };
            read_any = true;
            let parsed = match section {
                "leaderboard" => { let boards = club_pages::parse_leaderboards(&html); let ok = !boards.is_empty(); if ok { site.boards = boards; } ok }
                "nominations" => { let groups = club_pages::parse_nominations(&html); let ok = !groups.is_empty(); if ok { site.nominations = groups; } ok }
                "hallOfFame" => {
                    let hall = club_pages::parse_hall_of_fame(&html);
                    let ok = !hall.figures.is_empty() || !hall.lists.is_empty();
                    if ok { site.hall = hall; }
                    ok
                }
                _ => { let reviews = club_pages::parse_reviews(&html); let ok = !reviews.is_empty(); if ok { site.reviews = reviews; } ok }
            };
            if !parsed { site.unread.push(section.into()); }
        }
        if read_any { site.fetched_at = Some(time); }
        else { eprintln!("[core] club pages: none could be read"); }
    }

    // Vonn's own page: read when his club name is set, again hourly, and at once when the name changes.
    let name = name.map(|n| n.trim().chars().take(64).collect::<String>()).unwrap_or_default();
    if name.is_empty() {
        site.member = None;
        cache.member_name.clear();
    } else {
        let changed = cache.member_name != name;
        if changed { site.member = None; }
        let stale = changed || time.saturating_sub(cache.member_at) >= PAGES_EVERY;
        if stale && time.saturating_sub(cache.member_tried) >= if changed { 0 } else { MEMBER_RETRY } {
            cache.member_tried = time;
            cache.member_name = name.clone();
            if let Some(slug) = club_pages::member_slug(&name, &site.boards) {
                let path = format!("/members/{slug}/");
                if let Ok(html) = page(&cache.disallowed, &path).await {
                    let mut member = club_pages::parse_member(&html, &slug);
                    // The board's figures stand in for any the page didn't show.
                    if let Some(row) = site.boards.first().and_then(|board| board.rows.iter().find(|row| row.slug.as_deref() == Some(slug.as_str()))) {
                        member.rank = member.rank.or(Some(row.rank));
                        member.beaten = member.beaten.or(Some(row.beaten));
                        if member.name.is_empty() { member.name = row.name.clone(); }
                    }
                    if member.of.is_none() { member.of = site.boards.first().map(|b| b.rows.len() as u64).filter(|n| *n > 0); }
                    site.member = Some(member);
                    cache.member_at = time;
                } else if !site.unread.iter().any(|s| s == "member") {
                    site.unread.push("member".into());
                }
            }
        }
    }
    cache.site = site.clone();
    keep("site.json", &cache);
    site
}

#[cfg(test)]
mod tests {
    #[test]
    fn robots_rules_for_everyone() {
        let rules = super::disallowed("User-agent: Googlebot\nDisallow: /x\n\nUser-agent: *\nDisallow: /admin/\nDisallow:\n");
        assert_eq!(rules, vec!["/admin/".to_string()]);
    }
}
