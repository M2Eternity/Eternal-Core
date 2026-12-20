//! Podcasts for the Music tab (Core 1.4.0, T13MusicLibrary): finding shows and reading their episodes.
//!
//! Shows are found through Apple's public podcast directory (no key, no account): GET
//! https://itunes.apple.com/search?media=podcast&entity=podcast&term=<words> answers each show's name, its
//! author, its artwork and the address of its RSS feed. A show's episodes come from that feed, read as plain RSS
//! (title, date, length, the audio file). What the user follows, how far they got and what they finished stay in
//! the Music tab (the page's own storage); nothing here signs in anywhere or keeps anything about the user.
//! Feeds are kept 20 minutes. Only http(s) addresses on public hosts are read.

use serde::Serialize;
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

const DIRECTORY: &str = "https://itunes.apple.com/search";
const KEEP: Duration = Duration::from_secs(20 * 60);
const MAX_FEED: usize = 16 * 1024 * 1024;
const MAX_EPISODES: usize = 200;

static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| reqwest::Client::builder()
    .timeout(Duration::from_secs(15)).user_agent("Core (Eternal) podcasts").build().unwrap_or_default());
static FEEDS: LazyLock<Mutex<HashMap<String, (Instant, Feed)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Show {
    pub id: String,
    pub title: String,
    pub author: Option<String>,
    pub art: Option<String>,
    pub feed: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Episode {
    /// The feed's guid, or the audio address when there is none.
    pub id: String,
    pub title: String,
    /// RFC 2822 date as the feed gives it; the page reads it.
    pub published: Option<String>,
    /// Seconds, when the feed says.
    pub duration: Option<f64>,
    pub audio: String,
    pub art: Option<String>,
    pub summary: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Feed {
    pub title: String,
    pub author: Option<String>,
    pub art: Option<String>,
    pub description: Option<String>,
    pub episodes: Vec<Episode>,
}

/// An address Core may read: http(s), no credentials or odd port, and not this PC or the home network.
pub(crate) fn public_url(value: &str) -> Option<reqwest::Url> {
    let url = reqwest::Url::parse(value.trim()).ok()?;
    if !matches!(url.scheme(), "http" | "https") || !url.username().is_empty() || url.password().is_some() { return None; }
    let host = url.host_str()?.trim_start_matches('[').trim_end_matches(']').to_ascii_lowercase();
    let private = match host.parse::<std::net::IpAddr>() {
        Ok(std::net::IpAddr::V4(ip)) => ip.is_private() || ip.is_loopback() || ip.is_link_local() || ip.is_unspecified() || ip.is_broadcast(),
        Ok(std::net::IpAddr::V6(ip)) => ip.is_loopback() || ip.is_unspecified() || (ip.segments()[0] & 0xfe00) == 0xfc00 || (ip.segments()[0] & 0xffc0) == 0xfe80,
        Err(_) => host == "localhost" || host.ends_with(".local") || host.ends_with(".lan") || host.ends_with(".home") || !host.contains('.'),
    };
    (!private).then_some(url)
}

/// Audio plays from the page, which only loads https media: plain http enclosures are asked for over https.
fn audio_url(value: &str) -> Option<String> {
    let mut url = public_url(value)?;
    if url.scheme() == "http" { url.set_scheme("https").ok()?; }
    Some(url.to_string())
}

fn clean(text: &str, limit: usize) -> String {
    // Show notes are HTML more often than not: drop the tags and squeeze the spaces.
    let mut out = String::with_capacity(text.len().min(limit * 2));
    let mut tag = false;
    for ch in text.chars() {
        match ch {
            '<' => tag = true,
            '>' if tag => { tag = false; out.push(' '); }
            _ if !tag => out.push(ch),
            _ => {}
        }
    }
    let squeezed = out.replace("&nbsp;", " ").replace("&amp;", "&").replace("&quot;", "\"").replace("&#39;", "'")
        .split_whitespace().collect::<Vec<_>>().join(" ");
    if squeezed.chars().count() <= limit { squeezed } else { squeezed.chars().take(limit).collect::<String>() + "…" }
}

fn duration(text: &str) -> Option<f64> {
    let parts: Vec<f64> = text.trim().split(':').map(|part| part.trim().parse::<f64>()).collect::<Result<_, _>>().ok()?;
    let seconds = parts.iter().fold(0.0, |total, part| total * 60.0 + part);
    (seconds.is_finite() && seconds > 0.0 && parts.len() <= 3).then_some(seconds)
}

pub async fn search(term: &str) -> Result<Vec<Show>, String> {
    let term: String = term.chars().filter(|ch| !ch.is_control()).take(120).collect();
    if term.trim().is_empty() { return Ok(Vec::new()); }
    let response = CLIENT.get(DIRECTORY)
        .query(&[("media", "podcast"), ("entity", "podcast"), ("limit", "20"), ("term", term.trim())])
        .send().await.map_err(|error| format!("Podcast search failed: {error}"))?;
    if !response.status().is_success() { return Err(format!("Podcast search failed ({})", response.status())); }
    let body: serde_json::Value = response.json().await.map_err(|_| "Podcast search answered oddly".to_string())?;
    let text = |item: &serde_json::Value, key: &str| item.get(key).and_then(|value| value.as_str()).map(str::trim)
        .filter(|value| !value.is_empty()).map(str::to_string);
    Ok(body.get("results").and_then(|value| value.as_array()).into_iter().flatten().filter_map(|item| {
        let feed = text(item, "feedUrl").filter(|feed| public_url(feed).is_some())?;
        Some(Show {
            id: item.get("collectionId").map(|id| id.to_string()).unwrap_or_else(|| feed.clone()),
            title: text(item, "collectionName")?,
            author: text(item, "artistName"),
            art: text(item, "artworkUrl600").or_else(|| text(item, "artworkUrl100")),
            feed,
        })
    }).collect())
}

pub async fn feed(address: &str) -> Result<Feed, String> {
    let url = public_url(address).ok_or("That feed can't be read")?;
    let key = url.to_string();
    if let Some((at, feed)) = FEEDS.lock().ok().and_then(|cache| cache.get(&key).cloned()) {
        if at.elapsed() < KEEP { return Ok(feed); }
    }
    let response = CLIENT.get(url).send().await.map_err(|error| format!("The feed didn't answer: {error}"))?;
    if !response.status().is_success() { return Err(format!("The feed didn't answer ({})", response.status())); }
    if response.content_length().is_some_and(|length| length as usize > MAX_FEED) { return Err("The feed is too large".into()); }
    let bytes = response.bytes().await.map_err(|_| "The feed broke off".to_string())?;
    if bytes.len() > MAX_FEED { return Err("The feed is too large".into()); }
    let text = String::from_utf8_lossy(&bytes);
    let parsed = parse(&text).ok_or("That isn't a podcast feed")?;
    if let Ok(mut cache) = FEEDS.lock() {
        if cache.len() > 64 { cache.clear(); }
        cache.insert(key, (Instant::now(), parsed.clone()));
    }
    Ok(parsed)
}

fn parse(text: &str) -> Option<Feed> {
    let options = roxmltree::ParsingOptions { allow_dtd: true, ..Default::default() };
    let doc = roxmltree::Document::parse_with_options(text, options).ok()?;
    let channel = doc.descendants().find(|node| node.has_tag_name("channel"))?;
    let child_text = |node: roxmltree::Node, name: &str| node.children()
        .find(|child| child.is_element() && child.tag_name().name() == name)
        .and_then(|child| child.text()).map(str::trim).filter(|value| !value.is_empty()).map(str::to_string);
    let image = |node: roxmltree::Node| node.children()
        .find(|child| child.is_element() && child.tag_name().name() == "image" && child.attribute("href").is_some())
        .and_then(|child| child.attribute("href")).map(str::to_string)
        .or_else(|| node.children().find(|child| child.is_element() && child.tag_name().name() == "image")
            .and_then(|image| image.children().find(|child| child.has_tag_name("url"))).and_then(|url| url.text()).map(|url| url.trim().to_string()))
        .filter(|url| url.starts_with("https://") || url.starts_with("http://"));
    let art = image(channel);
    let mut episodes = Vec::new();
    for item in channel.children().filter(|child| child.has_tag_name("item")) {
        let Some(audio) = item.children().find(|child| child.has_tag_name("enclosure"))
            .and_then(|enclosure| enclosure.attribute("url")).and_then(audio_url) else { continue };
        let Some(title) = child_text(item, "title") else { continue };
        episodes.push(Episode {
            id: child_text(item, "guid").unwrap_or_else(|| audio.clone()),
            title: clean(&title, 200),
            published: child_text(item, "pubDate"),
            duration: child_text(item, "duration").as_deref().and_then(duration),
            art: image(item),
            summary: child_text(item, "summary").or_else(|| child_text(item, "description")).map(|text| clean(&text, 280)),
            audio,
        });
        if episodes.len() >= MAX_EPISODES { break; }
    }
    Some(Feed {
        title: clean(&child_text(channel, "title")?, 160),
        author: child_text(channel, "author").map(|text| clean(&text, 120)),
        description: child_text(channel, "summary").or_else(|| child_text(channel, "description")).map(|text| clean(&text, 400)),
        art,
        episodes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_a_feed() {
        let feed = parse(r#"<?xml version="1.0"?><rss xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel>
            <title>Show</title><itunes:author>Host</itunes:author><itunes:image href="https://example.com/a.jpg"/>
            <item><title>One</title><guid>g1</guid><pubDate>Mon, 14 Dec 2026 10:00:00 GMT</pubDate><itunes:duration>1:02:03</itunes:duration>
            <enclosure url="http://cdn.example.com/1.mp3" type="audio/mpeg"/><description>&lt;p&gt;Hi &amp;amp; bye&lt;/p&gt;</description></item>
            <item><title>No audio</title></item></channel></rss>"#).unwrap();
        assert_eq!(feed.title, "Show");
        assert_eq!(feed.author.as_deref(), Some("Host"));
        assert_eq!(feed.episodes.len(), 1);
        assert_eq!(feed.episodes[0].audio, "https://cdn.example.com/1.mp3");
        assert_eq!(feed.episodes[0].duration, Some(3723.0));
        assert_eq!(feed.episodes[0].summary.as_deref(), Some("Hi & bye"));
    }
    #[test]
    fn keeps_to_public_hosts() {
        assert!(public_url("https://feeds.example.com/rss").is_some());
        for bad in ["file:///C:/x", "https://localhost/x", "http://192.168.1.4/feed", "https://user:pw@example.com/", "http://router/x"] {
            assert!(public_url(bad).is_none(), "{bad}");
        }
    }
}
