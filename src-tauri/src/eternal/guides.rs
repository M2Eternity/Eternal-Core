//! Guides for the game being played (Core 1.4.0, the Now playing card's guide): a walkthrough video from
//! YouTube's public search, its chapters, and Steam Community guides, read from the public pages the way a
//! browser would, with no sign-in, no key and nothing stored here (the frontend keeps answers for a day).
//! Every reading is best effort: a page that changed shape gives an empty answer, never an error to the
//! player beyond "nothing found".

use serde::Serialize;
use serde_json::Value;
use std::sync::LazyLock;
use std::time::Duration;

const LIMIT: usize = 6 * 1024 * 1024;
const BROWSER: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| reqwest::Client::builder()
    .user_agent(BROWSER)
    .timeout(Duration::from_secs(15))
    .build()
    .unwrap_or_default());

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Video { pub id: String, pub title: String, pub channel: Option<String>, pub seconds: Option<u64> }

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Chapter { pub title: String, pub at: u64 }

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Guide { pub id: String, pub title: String, pub summary: Option<String>, pub rating: Option<u8>, pub author: Option<String> }

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Section { pub title: String, pub text: String }

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GuideText { pub title: String, pub sections: Vec<Section> }

async fn page(url: &str) -> Result<String, String> {
    let response = CLIENT.get(url).header("Accept-Language", "en-US,en;q=0.8").send().await
        .map_err(|_| "The page didn't answer".to_string())?;
    if !response.status().is_success() { return Err(format!("The page answered {}", response.status().as_u16())); }
    let bytes = response.bytes().await.map_err(|_| "The page didn't finish".to_string())?;
    if bytes.len() > LIMIT { return Err("The page is too large".into()); }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

fn video_id(id: &str) -> bool {
    id.len() == 11 && id.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

/// The JSON object a YouTube page assigns to `name` (ytInitialData, ytInitialPlayerResponse).
fn embedded_json(html: &str, name: &str) -> Option<Value> {
    let start = html.find(&format!("{name} = ")).map(|at| at + name.len() + 3)
        .or_else(|| html.find(&format!("{name}=")).map(|at| at + name.len() + 1))?;
    let rest = html[start..].trim_start();
    serde_json::Deserializer::from_str(rest).into_iter::<Value>().next()?.ok()
}

/// Every object under `value` that has `key`, depth first, at most `max`.
fn objects_with<'a>(value: &'a Value, key: &str, out: &mut Vec<&'a Value>, max: usize) {
    if out.len() >= max { return; }
    match value {
        Value::Object(map) => {
            if let Some(found) = map.get(key) { out.push(found); }
            for child in map.values() { objects_with(child, key, out, max); }
        }
        Value::Array(items) => for item in items { objects_with(item, key, out, max); },
        _ => {}
    }
}

fn text_of(value: &Value) -> Option<String> {
    if let Some(simple) = value.get("simpleText").and_then(Value::as_str) { return Some(simple.trim().to_string()); }
    let runs = value.get("runs")?.as_array()?;
    let joined: String = runs.iter().filter_map(|run| run.get("text").and_then(Value::as_str)).collect();
    let joined = joined.trim().to_string();
    (!joined.is_empty()).then_some(joined)
}

/// "3:58:00" → 14280.
fn clock_seconds(text: &str) -> Option<u64> {
    let parts: Vec<u64> = text.trim().split(':').map(|part| part.trim().parse::<u64>().ok()).collect::<Option<_>>()?;
    if parts.is_empty() || parts.len() > 3 { return None; }
    Some(parts.iter().fold(0, |total, part| total * 60 + part))
}

fn parse_search(html: &str) -> Vec<Video> {
    let Some(data) = embedded_json(html, "ytInitialData") else { return Vec::new() };
    let mut renderers = Vec::new();
    objects_with(&data, "videoRenderer", &mut renderers, 40);
    let mut videos: Vec<Video> = renderers.into_iter().filter_map(|renderer| {
        let id = renderer.get("videoId")?.as_str()?;
        if !video_id(id) { return None; }
        Some(Video {
            id: id.to_string(),
            title: renderer.get("title").and_then(text_of)?.chars().take(200).collect(),
            channel: renderer.get("ownerText").or_else(|| renderer.get("longBylineText")).and_then(text_of).map(|name| name.chars().take(80).collect()),
            seconds: renderer.get("lengthText").and_then(text_of).and_then(|text| clock_seconds(&text)),
        })
    }).collect();
    videos.dedup_by(|a, b| a.id == b.id);
    // A walkthrough runs long: prefer the videos of an hour or more, in YouTube's order.
    videos.sort_by_key(|video| if video.seconds.unwrap_or(0) >= 3600 { 0 } else if video.seconds.unwrap_or(0) >= 900 { 1 } else { 2 });
    videos.truncate(6);
    videos
}

pub async fn videos(query: &str) -> Result<Vec<Video>, String> {
    let query: String = query.chars().filter(|ch| !ch.is_control()).take(120).collect();
    if query.trim().is_empty() { return Ok(Vec::new()); }
    let url = reqwest::Url::parse_with_params("https://www.youtube.com/results", &[("search_query", query.as_str())])
        .map_err(|error| error.to_string())?;
    Ok(parse_search(&page(url.as_str()).await?))
}

/// "12:34 Title" lines of a description, when the video has no chapter list of its own.
fn description_chapters(text: &str) -> Vec<Chapter> {
    let mut chapters = Vec::new();
    for line in text.lines() {
        let line = line.trim().trim_start_matches(['-', '•', '*', '(', '[']).trim();
        let Some(end) = line.find(|ch: char| !(ch.is_ascii_digit() || ch == ':')) else { continue };
        let (stamp, rest) = line.split_at(end);
        if !stamp.contains(':') { continue; }
        let Some(at) = clock_seconds(stamp) else { continue };
        let title = rest.trim_start_matches([')', ']', ' ', '-', '–', '—', ':', '|']).trim();
        if title.is_empty() { continue; }
        if chapters.last().is_some_and(|last: &Chapter| last.at >= at) { continue; }
        chapters.push(Chapter { title: title.chars().take(120).collect(), at });
    }
    if chapters.len() >= 3 { chapters } else { Vec::new() }
}

fn parse_watch(html: &str) -> Vec<Chapter> {
    if let Some(data) = embedded_json(html, "ytInitialData") {
        let mut found = Vec::new();
        objects_with(&data, "chapterRenderer", &mut found, 400);
        let chapters: Vec<Chapter> = found.into_iter().filter_map(|chapter| Some(Chapter {
            title: chapter.get("title").and_then(text_of)?.chars().take(120).collect(),
            at: chapter.get("timeRangeStartMillis")?.as_u64()? / 1000,
        })).collect();
        if chapters.len() >= 2 {
            let mut unique: Vec<Chapter> = Vec::new();
            for chapter in chapters { if !unique.iter().any(|seen| seen.at == chapter.at) { unique.push(chapter); } }
            return unique;
        }
    }
    embedded_json(html, "ytInitialPlayerResponse")
        .and_then(|player| player.get("videoDetails")?.get("shortDescription")?.as_str().map(description_chapters))
        .unwrap_or_default()
}

pub async fn chapters(video: &str) -> Result<Vec<Chapter>, String> {
    if !video_id(video) { return Err("Not a video".into()); }
    Ok(parse_watch(&page(&format!("https://www.youtube.com/watch?v={video}&hl=en")).await?))
}

fn clean(text: &str) -> String { text.split_whitespace().collect::<Vec<_>>().join(" ") }

fn guide_id(href: &str) -> Option<String> {
    let id = href.split("id=").nth(1)?.split(['&', '#']).next()?;
    (!id.is_empty() && id.len() <= 20 && id.bytes().all(|byte| byte.is_ascii_digit())).then(|| id.to_string())
}

fn parse_guides(html: &str) -> Vec<Guide> {
    use dom_query::{Document, Selection};
    let document = Document::from(html);
    let mut guides: Vec<Guide> = Vec::new();
    for item in document.select("a.workshopItemCollection, div.workshopItem a[href*='filedetails']").nodes() {
        let Some(id) = item.attr("href").and_then(|href| guide_id(&href)) else { continue };
        if guides.iter().any(|guide| guide.id == id) { continue; }
        let node = Selection::from(item.clone());
        let title = clean(&node.select(".workshopItemTitle").text());
        if title.is_empty() { continue; }
        let summary = clean(&node.select(".workshopItemShortDesc").text());
        let rating = node.select("img.fileRating").nodes().first()
            .and_then(|image| image.attr("src"))
            .and_then(|src| src.split('/').next_back().and_then(|file| file.chars().next()).and_then(|ch| ch.to_digit(10)))
            .map(|stars| stars as u8).filter(|stars| (1..=5).contains(stars));
        guides.push(Guide {
            id, title: title.chars().take(160).collect(),
            summary: (!summary.is_empty()).then(|| summary.chars().take(200).collect()),
            rating, author: None,
        });
        if guides.len() >= 12 { break; }
    }
    guides
}

pub async fn list(appid: u32) -> Result<Vec<Guide>, String> {
    if appid == 0 { return Ok(Vec::new()); }
    Ok(parse_guides(&page(&format!("https://steamcommunity.com/app/{appid}/guides/?browsefilter=toprated&l=english")).await?))
}

/// A guide's HTML as plain paragraphs: line breaks kept, tags dropped, the usual entities decoded.
fn plain(html: &str) -> String {
    let mut text = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(open) = rest.find('<') {
        text.push_str(&rest[..open]);
        let Some(close) = rest[open..].find('>') else { rest = ""; break };
        let tag = rest[open + 1..open + close].trim_start_matches('/').to_ascii_lowercase();
        let name: String = tag.chars().take_while(|ch| ch.is_ascii_alphanumeric()).collect();
        match name.as_str() {
            "br" => text.push('\n'),
            "p" | "div" | "li" | "h1" | "h2" | "h3" | "h4" | "blockquote" | "ul" | "ol" | "table" | "tr" => text.push_str("\n\n"),
            _ => {}
        }
        rest = &rest[open + close + 1..];
    }
    text.push_str(rest);
    let text = text.replace("&nbsp;", " ").replace("&quot;", "\"").replace("&#39;", "'").replace("&apos;", "'")
        .replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&");
    let mut out = String::new();
    let mut blank = 0;
    for line in text.lines() {
        let line = line.split_whitespace().collect::<Vec<_>>().join(" ");
        if line.is_empty() { blank += 1; continue; }
        if !out.is_empty() { out.push_str(if blank > 0 { "\n\n" } else { "\n" }); }
        out.push_str(&line);
        blank = 0;
    }
    out
}

fn parse_guide(html: &str) -> GuideText {
    use dom_query::{Document, Selection};
    let document = Document::from(html);
    let title = clean(&document.select(".workshopItemTitle").text());
    let mut sections = Vec::new();
    for node in document.select(".subSection").nodes() {
        let node = Selection::from(node.clone());
        let heading = clean(&node.select(".subSectionTitle").text());
        let body = plain(&node.select(".subSectionDesc").inner_html());
        if body.is_empty() && heading.is_empty() { continue; }
        sections.push(Section { title: heading.chars().take(160).collect(), text: body.chars().take(40_000).collect() });
        if sections.len() >= 120 { break; }
    }
    if sections.is_empty() {
        let body = plain(&document.select(".guide, #highlightContent, .workshopItemDescription").inner_html());
        if !body.is_empty() { sections.push(Section { title: String::new(), text: body.chars().take(60_000).collect() }); }
    }
    GuideText { title: title.chars().take(160).collect(), sections }
}

pub async fn read(id: &str) -> Result<GuideText, String> {
    if guide_id(&format!("id={id}")).as_deref() != Some(id) { return Err("Not a guide".into()); }
    Ok(parse_guide(&page(&format!("https://steamcommunity.com/sharedfiles/filedetails/?id={id}&l=english")).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_clocks_and_description_chapters() {
        assert_eq!(clock_seconds("3:58:00"), Some(14280));
        assert_eq!(clock_seconds("12:05"), Some(725));
        let chapters = description_chapters("Intro\n0:00 Start\n12:30 Back to Vectera\n1:02:30 - Into the Unknown\nThanks!");
        assert_eq!(chapters.len(), 3);
        assert_eq!(chapters[2], Chapter { title: "Into the Unknown".into(), at: 3750 });
    }

    #[test]
    fn reads_a_search_page() {
        let html = r#"<script>var ytInitialData = {"contents":{"list":[{"videoRenderer":{"videoId":"abcdefghijk","title":{"runs":[{"text":"Starfield full walkthrough"}]},"ownerText":{"runs":[{"text":"Someone"}]},"lengthText":{"simpleText":"3:58:00"}}},{"videoRenderer":{"videoId":"bad"}}]}};</script>"#;
        let videos = parse_search(html);
        assert_eq!(videos.len(), 1);
        assert_eq!(videos[0].seconds, Some(14280));
        assert_eq!(videos[0].channel.as_deref(), Some("Someone"));
    }

    #[test]
    fn plain_text_keeps_paragraphs() {
        assert_eq!(plain("One<br>two<div>three &amp; four</div>"), "One\ntwo\n\nthree & four");
        assert_eq!(guide_id("https://steamcommunity.com/sharedfiles/filedetails/?id=123456&searchtext="), Some("123456".into()));
    }
}
