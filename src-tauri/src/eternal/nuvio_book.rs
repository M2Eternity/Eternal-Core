//! Core 4.1.0 (M41Nuvio): the copy of his Nuvio library, places and add-ons on this PC, and what still has to go up. Pure apart
//! from `sync`, which talks through nuvio_client.rs. When Nuvio doesn't answer everything plays from this copy; his places
//! wait here and go up later, and a place from another device that is newer than a waiting one wins.

use super::nuvio_client::{Event, Item, ItemRow, Nuvio, Place, PlaceRow, Secret, Wrong, PAGE};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// A change of his that Nuvio hasn't got yet.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "do", rename_all = "lowercase")]
pub enum Waiting {
    Save { item: Item },
    Drop { id: String, kind: String },
    Place { place: Place },
    Clear { keys: Vec<String>, at: i64 },
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Book {
    #[serde(default)] pub library: BTreeMap<String, Item>,
    #[serde(default)] pub places: BTreeMap<String, Place>,
    /// Names and posters of titles that are only half watched: Nuvio's places don't carry them.
    #[serde(default)] pub titles: BTreeMap<String, Item>,
    #[serde(default)] pub waiting: Vec<Waiting>,
    #[serde(default)] pub library_at: Option<u64>,
    #[serde(default)] pub places_at: Option<u64>,
    /// Since when Nuvio hasn't answered (ms), for Health's one line.
    #[serde(default)] pub away_since: Option<i64>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub id: String,
    #[serde(rename = "type")] pub kind: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")] pub poster: Option<String>,
    pub saved: bool,
    #[serde(skip_serializing_if = "Option::is_none")] pub video_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub position: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")] pub duration: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")] pub last_watched: Option<String>,
}

pub fn kind_ok(kind: &str) -> bool { matches!(kind, "movie" | "series") }
pub fn text_ok(text: &str, most: usize) -> bool { !text.trim().is_empty() && text.len() <= most && !text.chars().any(char::is_control) }
fn slot(kind: &str, id: &str) -> String { format!("{kind}|{id}") }
/// Past nine tenths it's watched (Nuvio's own line), so it isn't something to go on with.
fn half_watched(place: &Place) -> bool { place.position > 0 && place.duration > 0 && place.position * 10 < place.duration * 9 }

/// "tt0903747:1:3" is season 1, episode 3.
pub fn episode_of(video_id: &str) -> (Option<u32>, Option<u32>) {
    let mut parts = video_id.rsplitn(3, ':');
    let (episode, season) = (parts.next().and_then(|p| p.parse().ok()), parts.next().and_then(|p| p.parse().ok()));
    if parts.next().is_some() && season.is_some() && episode.is_some() { (season, episode) } else { (None, None) }
}

/// "2026-12-31T21:12:00.000Z" for a time in ms (the form the Streaming page sorts by).
pub fn stamp(ms: i64) -> String {
    let (days, rest) = (ms.div_euclid(86_400_000), ms.rem_euclid(86_400_000));
    // Civil date from days since 1970 (Howard Hinnant's rule).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (day, month) = (doy - (153 * mp + 2) / 5 + 1, if mp < 10 { mp + 3 } else { mp - 9 });
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z", rest / 3_600_000, rest / 60_000 % 60, rest / 1000 % 60, rest % 1000)
}

impl Book {
    // ---- What he does here ----
    fn wait(&mut self, job: Waiting) {
        // A newer change of the same thing replaces the one still waiting.
        self.waiting.retain(|old| match (&job, old) {
            (Waiting::Save { item }, Waiting::Save { item: was }) => was.content_id != item.content_id,
            (Waiting::Save { item }, Waiting::Drop { id, .. }) => *id != item.content_id,
            (Waiting::Drop { id, .. }, Waiting::Save { item }) => item.content_id != *id,
            (Waiting::Drop { id, .. }, Waiting::Drop { id: was, .. }) => was != id,
            (Waiting::Place { place }, Waiting::Place { place: was }) => was.key() != place.key(),
            (Waiting::Clear { keys, .. }, Waiting::Place { place }) => !keys.contains(&place.key()),
            _ => true,
        });
        self.waiting.push(job);
    }
    fn know(&mut self, item: &Item) {
        if item.name.is_some() { self.titles.insert(slot(&item.content_type, &item.content_id), item.clone()); }
    }
    /// Names and posters from Stremio, so a half-watched title that isn't in the library still has them.
    pub fn learn(&mut self, list: &[FromStremio]) {
        for entry in list.iter().filter(|entry| kind_ok(&entry.kind) && text_ok(&entry.id, 512) && text_ok(&entry.name, 400)) {
            self.titles.entry(slot(&entry.kind, &entry.id)).or_insert_with(|| Item { content_id: entry.id.clone(), content_type: entry.kind.clone(),
                name: Some(entry.name.clone()), poster: entry.poster.clone().filter(|url| url.starts_with("https://")), added_at: None });
        }
    }
    pub fn save(&mut self, item: Item) {
        self.know(&item);
        self.library.insert(slot(&item.content_type, &item.content_id), item.clone());
        self.wait(Waiting::Save { item });
    }
    pub fn unsave(&mut self, id: &str, kind: &str) {
        self.library.remove(&slot(kind, id));
        self.wait(Waiting::Drop { id: id.into(), kind: kind.into() });
    }
    pub fn place(&mut self, title: &Item, place: Place) {
        self.know(title);
        self.places.insert(place.key(), place.clone());
        self.wait(Waiting::Place { place });
    }
    /// Remove from continue watching: this title's places, named one by one.
    pub fn clear(&mut self, id: &str, at: i64) {
        let keys: Vec<String> = self.places.iter().filter(|(_, place)| place.content_id == id).map(|(key, _)| key.clone()).collect();
        if keys.is_empty() { return; }
        for key in &keys { self.places.remove(key); }
        self.wait(Waiting::Clear { keys, at });
    }

    // ---- What comes from Nuvio ----
    fn waiting_place(&self, key: &str) -> Option<i64> {
        self.waiting.iter().find_map(|job| match job { Waiting::Place { place } if place.key() == key => Some(place.last_watched), _ => None })
    }
    fn waiting_title(&self, id: &str) -> bool {
        self.waiting.iter().any(|job| match job { Waiting::Save { item } => item.content_id == id, Waiting::Drop { id: was, .. } => was == id, _ => false })
    }
    fn cleared(&self, key: &str) -> Option<i64> {
        self.waiting.iter().find_map(|job| match job { Waiting::Clear { keys, at } if keys.iter().any(|k| k == key) => Some(*at), _ => None })
    }
    pub fn take_place(&mut self, place: Place) {
        if !kind_ok(&place.content_type) || !text_ok(&place.content_id, 512) || !text_ok(&place.video_id, 512) { return; }
        let key = place.key();
        if self.cleared(&key).is_some_and(|at| at >= place.last_watched) { return; }
        if self.waiting_place(&key).is_some_and(|mine| mine >= place.last_watched) { return; }
        // The other device watched on since: its place wins, and the one waiting here isn't sent.
        self.waiting.retain(|job| !matches!(job, Waiting::Place { place: mine } if mine.key() == key));
        self.places.insert(key, place);
    }
    pub fn take_item(&mut self, item: Item) {
        if !kind_ok(&item.content_type) || !text_ok(&item.content_id, 512) || self.waiting_title(&item.content_id) { return; }
        self.know(&item);
        self.library.insert(slot(&item.content_type, &item.content_id), item);
    }
    fn item_event(&mut self, event: Event<ItemRow>) {
        let row = event.row;
        if event.operation == "delete" {
            if !self.waiting_title(&row.content_id) { self.library.remove(&slot(&row.content_type, &row.content_id)); }
        } else {
            self.take_item(Item { content_id: row.content_id, content_type: row.content_type, name: row.name, poster: row.poster, added_at: row.added_at });
        }
    }
    fn place_event(&mut self, event: Event<PlaceRow>) {
        let row = event.row;
        if event.operation == "delete" {
            let key = row.progress_key.or(row.content_id.map(|id| match (row.season, row.episode) { (Some(s), Some(e)) => format!("{id}_s{s}e{e}"), _ => id }));
            if let Some(key) = key { if self.waiting_place(&key).is_none() { self.places.remove(&key); } }
            return;
        }
        let (Some(content_id), Some(content_type), Some(video_id)) = (row.content_id, row.content_type, row.video_id) else { return };
        self.take_place(Place { content_id, content_type, video_id, season: row.season, episode: row.episode,
            position: row.position.unwrap_or(0), duration: row.duration.unwrap_or(0), last_watched: row.last_watched.unwrap_or(0) });
    }

    // ---- What the Streaming page gets ----
    pub fn entries(&self) -> Vec<Entry> {
        let mut newest: BTreeMap<String, &Place> = BTreeMap::new();
        for place in self.places.values() {
            let at = newest.entry(slot(&place.content_type, &place.content_id)).or_insert(place);
            if place.last_watched > at.last_watched { *at = place; }
        }
        let slots: BTreeSet<&String> = self.library.keys().chain(newest.keys()).collect();
        let mut list: Vec<(i64, Entry)> = Vec::new();
        for key in slots {
            let saved = self.library.get(key);
            let place = newest.get(key).copied();
            let half = place.filter(|place| half_watched(place));
            if saved.is_none() && half.is_none() { continue; }
            let known = self.titles.get(key);
            // Its name, from the library or as Core last knew it; a title without one waits until it has (`nameless`).
            let Some(name) = saved.and_then(|item| item.name.clone()).or_else(|| known.and_then(|item| item.name.clone())) else { continue };
            let Some((kind, id)) = key.split_once('|') else { continue };
            list.push((saved.and_then(|item| item.added_at).unwrap_or(0), Entry {
                id: id.into(), kind: kind.into(), name,
                poster: saved.and_then(|item| item.poster.clone()).or_else(|| known.and_then(|item| item.poster.clone())).filter(|url| url.starts_with("https://")),
                saved: saved.is_some(), video_id: half.map(|place| place.video_id.clone()),
                position: half.map(|place| place.position as f64 / 1000.0), duration: half.map(|place| place.duration as f64 / 1000.0),
                last_watched: place.map(|place| stamp(place.last_watched)),
            }));
        }
        list.sort_by_key(|(added, _)| std::cmp::Reverse(*added));
        list.into_iter().map(|(_, entry)| entry).collect()
    }
    /// Half-watched titles Core has no name for yet: (kind, id), newest first.
    pub fn nameless(&self) -> Vec<(String, String)> {
        let mut wanted: BTreeMap<String, i64> = BTreeMap::new();
        for place in self.places.values().filter(|place| half_watched(place)) {
            let key = slot(&place.content_type, &place.content_id);
            let named = [self.library.get(&key), self.titles.get(&key)].into_iter().flatten().any(|item| item.name.is_some());
            if !named { let at = wanted.entry(key).or_default(); *at = (*at).max(place.last_watched); }
        }
        let mut list: Vec<_> = wanted.into_iter().collect();
        list.sort_by_key(|(_, at)| std::cmp::Reverse(*at));
        list.into_iter().filter_map(|(key, _)| key.split_once('|').map(|(kind, id)| (kind.into(), id.into()))).collect()
    }
}

/// Reads what changed, then sends what waits. The first time: the cursor, then every page, then what changed meanwhile, as
/// Nuvio's page asks. Nothing is ever replaced as a whole.
pub async fn sync(nuvio: &Nuvio, access: &Secret, profile: u8, origin: &str, book: &mut Book) -> Result<(), Wrong> {
    if book.library_at.is_none() {
        let at = nuvio.library_cursor(access, profile).await?;
        let (mut all, mut offset) = (Vec::new(), 0);
        loop {
            // Until an empty page: Nuvio may give fewer at a time than Core asks for.
            let (page, count) = nuvio.library_page(access, profile, offset).await?;
            all.extend(page);
            offset += count;
            if count == 0 || offset > 50_000 { break; }
        }
        book.library.clear();
        let waiting: Vec<Item> = book.waiting.iter().filter_map(|job| match job { Waiting::Save { item } => Some(item.clone()), _ => None }).collect();
        for item in waiting { book.library.insert(slot(&item.content_type, &item.content_id), item); }
        for item in all { book.take_item(item); }
        book.library_at = Some(at);
    }
    if book.places_at.is_none() {
        let at = nuvio.places_cursor(access, profile).await?;
        for place in nuvio.places_page(access, profile).await? { book.take_place(place); }
        book.places_at = Some(at);
    }
    for _ in 0..40 {
        let mut events = nuvio.library_since(access, profile, book.library_at.unwrap_or(0)).await?;
        events.sort_by_key(|event| event.event_id);
        let count = events.len();
        for event in events { book.library_at = Some(event.event_id.max(book.library_at.unwrap_or(0))); book.item_event(event); }
        if count < PAGE { break; }
    }
    for _ in 0..40 {
        let mut events = nuvio.places_since(access, profile, book.places_at.unwrap_or(0)).await?;
        events.sort_by_key(|event| event.event_id);
        let count = events.len();
        for event in events { book.places_at = Some(event.event_id.max(book.places_at.unwrap_or(0))); book.place_event(event); }
        if count < PAGE { break; }
    }
    send(nuvio, access, profile, origin, book).await
}

/// What waits goes up in order; a change Nuvio refuses as such is let go, anything else keeps waiting.
pub async fn send(nuvio: &Nuvio, access: &Secret, profile: u8, origin: &str, book: &mut Book) -> Result<(), Wrong> {
    while let Some(job) = book.waiting.first().cloned() {
        let sent = match &job {
            Waiting::Save { item } => nuvio.library_add(access, profile, origin, std::slice::from_ref(item)).await,
            Waiting::Drop { id, kind } => nuvio.library_drop(access, profile, origin, id, kind).await,
            Waiting::Place { place } => nuvio.places_add(access, profile, std::slice::from_ref(place)).await,
            Waiting::Clear { keys, .. } => nuvio.places_drop(access, profile, keys).await,
        };
        if sent == Err(Wrong::Refused) { crate::log::warn("[core:nuvio] Nuvio said no to one change; it stays in the copy on this PC"); }
        match sent { Ok(()) | Err(Wrong::Refused) => { book.waiting.remove(0); } Err(wrong) => return Err(wrong) }
    }
    Ok(())
}

/// What comes over from Stremio, as the Streaming page reads it there. Nothing is changed or taken out at Stremio.
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FromStremio { pub id: String, #[serde(rename = "type")] pub kind: String, pub name: String, #[serde(default)] pub poster: Option<String>, pub saved: bool,
    #[serde(default)] pub video_id: Option<String>, #[serde(default)] pub position: Option<f64>, #[serde(default)] pub duration: Option<f64>, #[serde(default)] pub watched_ms: Option<i64> }

/// The titles and places to add: in Stremio's own order, and only places newer than the ones Nuvio already has.
pub fn bring(list: &[FromStremio], book: &Book, now: i64) -> (Vec<Item>, Vec<Place>) {
    let (mut items, mut places) = (Vec::new(), Vec::new());
    for (at, entry) in list.iter().enumerate() {
        if !kind_ok(&entry.kind) || !text_ok(&entry.id, 512) || !text_ok(&entry.name, 400) { continue; }
        let item = Item { content_id: entry.id.clone(), content_type: entry.kind.clone(), name: Some(entry.name.clone()),
            poster: entry.poster.clone().filter(|url| url.starts_with("https://")), added_at: Some(now - at as i64 * 1000) };
        if entry.saved && !book.library.contains_key(&slot(&entry.kind, &entry.id)) { items.push(item); }
        let (Some(position), Some(duration)) = (entry.position, entry.duration) else { continue };
        if !(position > 0.0 && duration >= position && duration < 604_800.0) { continue; }
        let video_id = entry.video_id.clone().filter(|id| text_ok(id, 512)).unwrap_or_else(|| entry.id.clone());
        let (season, episode) = if entry.kind == "series" { episode_of(&video_id) } else { (None, None) };
        if entry.kind == "series" && episode.is_none() { continue; } // no episode to put the place on
        let place = Place { content_id: entry.id.clone(), content_type: entry.kind.clone(), video_id, season, episode,
            position: (position * 1000.0) as i64, duration: (duration * 1000.0) as i64, last_watched: entry.watched_ms.filter(|ms| *ms > 0 && *ms <= now).unwrap_or(now - at as i64 * 1000) };
        if book.places.get(&place.key()).is_none_or(|have| have.last_watched < place.last_watched) { places.push(place); }
    }
    (items, places)
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::nuvio_client::fake;
    use serde_json::json;

    const NOW: i64 = 1_798_750_000_000;
    fn film(id: &str) -> Item { Item { content_id: id.into(), content_type: "movie".into(), name: Some(format!("Film {id}")), poster: None, added_at: Some(NOW) } }
    fn at(id: &str, minutes: i64, when: i64) -> Place {
        Place { content_id: id.into(), content_type: "movie".into(), video_id: id.into(), position: minutes * 60_000, duration: 7_200_000, last_watched: when, ..Default::default() }
    }
    async fn signed(fake: &fake::Fake) -> (Nuvio, Secret) {
        let nuvio = Nuvio::new(&fake.base);
        let session = nuvio.sign_in("me@example.com", &Secret::new("right".into())).await.unwrap();
        (nuvio, Secret::new(session.access.show().to_string()))
    }

    #[test]
    fn dates_and_episodes_read_as_the_streaming_page_has_them() {
        assert_eq!(stamp(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(stamp(1_709_210_096_789), "2024-02-29T12:34:56.789Z");
        assert_eq!(episode_of("tt0903747:1:3"), (Some(1), Some(3)));
        assert_eq!(episode_of("kitsu:12:4"), (Some(12), Some(4)));
        assert_eq!(episode_of("tt0111161"), (None, None));
        assert_eq!(Place { season: Some(1), episode: Some(3), ..at("tt1", 1, 1) }.key(), "tt1_s1e3");
    }

    #[tokio::test]
    async fn signs_in_once_renews_once_and_says_nothing_about_the_password() {
        let fake = fake::start();
        let nuvio = Nuvio::new(&fake.base);
        assert_eq!(nuvio.sign_in("me@example.com", &Secret::new("wrong".into())).await.err(), Some(Wrong::SignIn));
        let first = nuvio.sign_in("me@example.com", &Secret::new("right".into())).await.unwrap();
        assert_eq!(format!("{:?}", first.refresh), "(kept secret)");
        let second = nuvio.renew(&first.refresh).await.unwrap();
        assert_ne!(second.refresh.show(), first.refresh.show());
        assert_eq!(nuvio.renew(&first.refresh).await.err(), Some(Wrong::SignIn), "the old one is used up");
        let profiles = nuvio.profiles(&second.access).await.unwrap();
        assert_eq!(profiles.iter().map(|p| (p.profile_index, p.addons_of())).collect::<Vec<_>>(), vec![(1, 1), (2, 1)]);
        assert_eq!(nuvio.addons(&second.access, 1).await.unwrap().iter().filter(|addon| addon.enabled).count(), 1);
    }

    #[tokio::test]
    async fn the_first_read_takes_every_page_then_only_what_changed() {
        let fake = fake::start();
        for n in 0..1203 { fake.state.lock().unwrap().add_item(json!({ "content_id": format!("tt{n:07}"), "content_type": "movie", "name": format!("Film {n}") })); }
        let (nuvio, access) = signed(&fake).await;
        let mut book = Book::default();
        sync(&nuvio, &access, 1, "core", &mut book).await.unwrap();
        assert_eq!(book.library.len(), 1203);
        { let mut state = fake.state.lock().unwrap(); state.calls.clear(); state.drop_item("tt0000001"); state.add_item(json!({ "content_id": "tt9", "content_type": "series", "name": "New" })); }
        sync(&nuvio, &access, 1, "core", &mut book).await.unwrap();
        assert_eq!(book.library.len(), 1203);
        assert!(book.library.contains_key("series|tt9") && !book.library.contains_key("movie|tt0000001"));
        assert_eq!(fake.state.lock().unwrap().calls, ["sync_pull_library_delta", "sync_pull_watch_progress_delta"]);
    }

    #[tokio::test]
    async fn a_row_core_cant_read_doesnt_end_the_first_read() {
        let fake = fake::start();
        for n in 0..1203 { fake.state.lock().unwrap().add_item(json!({ "content_id": format!("tt{n:07}"), "content_type": "movie", "name": format!("Film {n}") })); }
        fake.state.lock().unwrap().library.get_mut("tt0000007").unwrap()["added_at"] = json!("yesterday");
        let (nuvio, access) = signed(&fake).await;
        let mut book = Book::default();
        sync(&nuvio, &access, 1, "core", &mut book).await.unwrap();
        assert_eq!(book.library.len(), 1202);
        assert!(book.library.contains_key("movie|tt0001202"));
    }

    #[tokio::test]
    async fn with_nuvio_away_everything_stays_and_his_place_goes_up_later() {
        let fake = fake::start();
        let (nuvio, access) = signed(&fake).await;
        let mut book = Book::default();
        sync(&nuvio, &access, 1, "core", &mut book).await.unwrap();
        fake.state.lock().unwrap().down = true;
        book.save(film("tt1"));
        book.place(&film("tt1"), at("tt1", 10, NOW));
        book.place(&film("tt1"), at("tt1", 42, NOW + 60_000));
        assert_eq!(sync(&nuvio, &access, 1, "core", &mut book).await, Err(Wrong::Away));
        assert_eq!(book.waiting.len(), 2, "one save and the newest place");
        let entry = &book.entries()[0];
        assert_eq!((entry.saved, entry.position, entry.last_watched.as_deref()), (true, Some(2520.0), Some(stamp(NOW + 60_000).as_str())));
        fake.state.lock().unwrap().down = false;
        sync(&nuvio, &access, 1, "core", &mut book).await.unwrap();
        assert!(book.waiting.is_empty());
        let state = fake.state.lock().unwrap();
        assert_eq!(state.places["tt1"]["position"], 2_520_000);
        assert!(state.library.contains_key("tt1"));
    }

    #[tokio::test]
    async fn a_newer_place_from_the_handheld_wins_over_one_that_waited() {
        let fake = fake::start();
        let (nuvio, access) = signed(&fake).await;
        let mut book = Book::default();
        sync(&nuvio, &access, 1, "core", &mut book).await.unwrap();
        book.place(&film("tt1"), at("tt1", 10, NOW));
        book.place(&film("tt2"), at("tt2", 30, NOW + 9));
        fake.state.lock().unwrap().add_place(serde_json::to_value(at("tt1", 55, NOW + 5)).unwrap());
        fake.state.lock().unwrap().add_place(serde_json::to_value(at("tt2", 5, NOW + 5)).unwrap());
        sync(&nuvio, &access, 1, "core", &mut book).await.unwrap();
        let state = fake.state.lock().unwrap();
        assert_eq!(state.places["tt1"]["position"], 55 * 60_000);
        assert_eq!(state.places["tt2"]["position"], 30 * 60_000);
        assert_eq!(book.places["tt1"].position, 55 * 60_000);
    }

    #[tokio::test]
    async fn removing_names_what_goes_and_leaves_the_rest() {
        let fake = fake::start();
        let (nuvio, access) = signed(&fake).await;
        let mut book = Book::default();
        for id in ["tt1", "tt2"] { book.save(film(id)); book.place(&film(id), at(id, 20, NOW)); }
        sync(&nuvio, &access, 1, "core", &mut book).await.unwrap();
        book.clear("tt1", NOW + 1);
        book.unsave("tt2", "movie");
        sync(&nuvio, &access, 1, "core", &mut book).await.unwrap();
        let state = fake.state.lock().unwrap();
        assert_eq!(state.places.keys().collect::<Vec<_>>(), ["tt2"]);
        assert_eq!(state.library.keys().collect::<Vec<_>>(), ["tt1"]);
    }

    #[tokio::test]
    async fn bringing_stremio_over_twice_changes_nothing_the_second_time() {
        let fake = fake::start();
        let (nuvio, access) = signed(&fake).await;
        let list: Vec<FromStremio> = serde_json::from_value(json!([
            { "id": "tt1", "type": "movie", "name": "A film", "saved": true },
            { "id": "tt2", "type": "series", "name": "A show", "saved": false, "videoId": "tt2:1:3", "position": 600.0, "duration": 2800.0, "watchedMs": NOW - 5 },
            { "id": "tt3", "type": "series", "name": "No episode", "saved": true, "position": 600.0, "duration": 2800.0 },
            { "id": "x", "type": "channel", "name": "Not a title", "saved": true }])).unwrap();
        let mut book = Book::default();
        sync(&nuvio, &access, 1, "core", &mut book).await.unwrap();
        let (items, places) = bring(&list, &book, NOW);
        assert_eq!((items.len(), places.len()), (2, 1));
        assert_eq!(places[0].key(), "tt2_s1e3");
        nuvio.library_add(&access, 1, "core", &items).await.unwrap();
        nuvio.places_add(&access, 1, &places).await.unwrap();
        book.learn(&list);
        sync(&nuvio, &access, 1, "core", &mut book).await.unwrap();
        assert_eq!(book.entries().iter().map(|entry| entry.name.as_str()).collect::<Vec<_>>(), ["A film", "No episode", "A show"]);
        assert_eq!(bring(&list, &book, NOW), (vec![], vec![]));
    }

    /// His 147 places on 1 January: 87 weren't there afterwards, and nothing said why.
    #[tokio::test]
    async fn a_place_nuvio_has_as_watched_is_told_apart_from_one_it_lacks() {
        let fake = fake::start();
        fake.state.lock().unwrap().watched = vec![json!({ "content_id": "tt2", "content_type": "series", "season": 1, "episode": 3, "watched_at": NOW })];
        let (nuvio, access) = signed(&fake).await;
        let mut book = Book::default();
        let show = Place { content_id: "tt2".into(), content_type: "series".into(), video_id: "tt2:1:3".into(), season: Some(1), episode: Some(3), position: 600_000, duration: 2_800_000, last_watched: NOW - 5 };
        nuvio.places_add(&access, 1, &[at("tt1", 20, NOW), show.clone()]).await.unwrap();
        sync(&nuvio, &access, 1, "core", &mut book).await.unwrap();
        assert_eq!(book.places.keys().collect::<Vec<_>>(), ["tt1"]);
        let seen = nuvio.watched(&access, 1).await.unwrap();
        assert!(seen.contains(&show.key()) && seen.len() == 1);
    }
    #[tokio::test]
    async fn more_than_two_hundred_places_are_all_read() {
        let fake = fake::start();
        for n in 0..450 { fake.state.lock().unwrap().add_place(serde_json::to_value(at(&format!("tt{n}"), 20, NOW - n)).unwrap()); }
        let (nuvio, access) = signed(&fake).await;
        let mut book = Book::default();
        sync(&nuvio, &access, 1, "core", &mut book).await.unwrap();
        assert_eq!(book.places.len(), 450);
    }
}
