//! Core 4.1.0 (M41Nuvio, drawing 112): his Nuvio account under Core's own Streaming page, in place of Stremio's. Off until he
//! signs in and chooses it; Stremio stays the way back (Settings, Accounts). The calls are in nuvio_client.rs, the copy on this
//! PC and what waits to go up in nuvio_book.rs.
//!
//! His password goes to Nuvio once, over https, and is wiped; only the refresh token is kept, in Windows' Credential Manager
//! ("Core/nuvio-token"). The add-ons' addresses can carry his keys, so the copy of them is sealed for his Windows user, as
//! Stremio's session is, and never goes to the page. Nothing here logs an address, a title, an email or a token.

use super::nuvio_book::{self as book, Book, Entry, FromStremio};
use super::nuvio_client::{Item, Nuvio, Place, Profile, Secret, Session, Wrong, BASE};
use crate::stremio_account::{addon_url, json_response, kept_addons, resource_url, StremioLink};
use crate::store::{secret, AppState};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::LazyLock;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

const TOKEN: &str = "nuvio-token";
static NUVIO: LazyLock<Nuvio> = LazyLock::new(|| Nuvio::new(BASE));
static LIVE: LazyLock<tokio::sync::Mutex<Live>> = LazyLock::new(Default::default);
static RETRYING: AtomicBool = AtomicBool::new(false);
/// The add-ons as last listed, on their own: a film's sources never wait while the library is read from Nuvio.
static ADDONS: std::sync::Mutex<Vec<(String, String, reqwest::Url)>> = std::sync::Mutex::new(Vec::new());
fn addons_now() -> std::sync::MutexGuard<'static, Vec<(String, String, reqwest::Url)>> { ADDONS.lock().unwrap_or_else(|e| e.into_inner()) }

/// What this PC remembers of the account: which profile is his, never the sign-in.
#[derive(Serialize, Deserialize, Clone, Default)]
struct Account {
    #[serde(default)] who: String,
    #[serde(default)] origin: String,
    #[serde(default)] profile: Option<Profile>,
    /// He answered "Bring your library over?" (brought it, or started empty).
    #[serde(default)] settled: bool,
    /// His library lives with Nuvio (Settings, Accounts); off: with Stremio, as always.
    #[serde(default)] on: bool,
    /// Stremio's add-ons as they came over, sealed: [[name, address], …]. Nuvio's page has no way to add one that doesn't
    /// replace the whole list, so they stay here beside the ones Nuvio has.
    #[serde(default)] addons: String,
    /// Nuvio's own, as last read, sealed the same way.
    #[serde(default)] theirs: String,
}

#[derive(Default)]
struct Live {
    access: Option<(Secret, Instant)>,
    /// Kept in memory too while Core runs, in case Credential Manager refuses a write after the old one was used up.
    refresh: Option<Secret>,
    account: Option<Account>,
    book: Option<Book>,
    addons_until: Option<Instant>,
    /// When Nuvio last gave no answer.
    silent: Option<Instant>,
    numbered: u64,
}

fn now() -> i64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0) }
fn words(wrong: Wrong) -> String {
    match wrong {
        Wrong::Away => "Nuvio isn't answering. Try again in a minute.",
        Wrong::Busy => "Nuvio asked Core to wait a moment. Try again in a minute.",
        Wrong::SignIn => "Nuvio didn't accept that email and password.",
        Wrong::Refused => "Nuvio said no to that.",
    }.into()
}

/// The same, past the sign-in page: there a sign-in that isn't good any more has run out.
fn later_words(wrong: Wrong) -> String { if wrong == Wrong::SignIn { "Nuvio's sign-in ran out. Sign in again.".into() } else { words(wrong) } }

// ---- The files on this PC ----
fn file(name: &str) -> PathBuf { crate::paths::get().data().join(name) }
fn book_file(profile: u8) -> PathBuf { file(&format!("nuvio-{profile}.json")) }
fn write<T: Serialize>(path: &PathBuf, value: &T) {
    let Ok(bytes) = serde_json::to_vec(value) else { return };
    let temporary = path.with_extension("json.tmp");
    if std::fs::write(&temporary, bytes).and_then(|_| std::fs::rename(&temporary, path)).is_err() { crate::log::warn("[core:nuvio] the copy on this PC couldn't be saved"); }
}
fn read<T: serde::de::DeserializeOwned + Default>(path: &PathBuf) -> T {
    std::fs::read(path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
}
fn seal(list: &[(String, String)]) -> String { serde_json::to_string(list).ok().and_then(|text| secret::seal(&text)).unwrap_or_default() }
fn open(sealed: &str) -> Vec<(String, String)> { secret::open_sealed(sealed).and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default() }

impl Live {
    fn account(&mut self) -> &mut Account {
        self.account.get_or_insert_with(|| {
            let mut account: Account = read(&file("nuvio.json"));
            if account.origin.is_empty() {
                let mut random = [0u8; 16];
                let _ = getrandom::getrandom(&mut random);
                account.origin = format!("core-{}", random.iter().map(|byte| format!("{byte:02x}")).collect::<String>());
            }
            account
        })
    }
    fn keep_account(&mut self) { let account = self.account().clone(); write(&file("nuvio.json"), &account); }
    /// A try in the last minute got no answer: pages take the copy at once, and `try_later` is the one that asks again.
    fn away(&self) -> bool { self.silent.is_some_and(|at| at.elapsed() < Duration::from_secs(60)) }
    fn profile(&mut self) -> Option<u8> { self.account().profile.as_ref().map(|profile| profile.profile_index) }
    fn book(&mut self) -> Option<&mut Book> {
        let profile = self.profile()?;
        Some(self.book.get_or_insert_with(|| read(&book_file(profile))))
    }
    fn keep_book(&mut self) {
        let Some(profile) = self.profile() else { return };
        if let Some(book) = &self.book { write(&book_file(profile), book); }
    }
    fn take(&mut self, session: Session) {
        if super::vault::set_held(TOKEN, session.refresh.show()).is_err() { crate::log::warn("[core:nuvio] Credential Manager didn't take the sign-in; it lasts until Core closes"); }
        self.access = Some((session.access, Instant::now() + Duration::from_secs(session.seconds.saturating_sub(60))));
        self.refresh = Some(session.refresh);
        self.silent = None;
    }
    /// A token that works now; a new pair when the last one is running out. A refresh token works once, so this is only ever
    /// called with LIVE held.
    async fn access(&mut self) -> Result<Secret, Wrong> {
        if let Some((access, until)) = &self.access { if *until > Instant::now() { return Ok(Secret::new(access.show().into())); } }
        let refresh = self.refresh.take().or_else(|| super::vault::get_held(TOKEN).map(Secret::new)).ok_or(Wrong::SignIn)?;
        match NUVIO.renew(&refresh).await {
            Ok(session) => self.take(session),
            Err(Wrong::SignIn) => {
                let _ = super::vault::set_held(TOKEN, "");
                self.access = None;
                crate::log::info("[core:nuvio] the sign-in ran out; the copy plays on until he signs in again");
                return Err(Wrong::SignIn);
            }
            Err(wrong) => { self.refresh = Some(refresh); return Err(wrong); }
        }
        self.access.as_ref().map(|(access, _)| Secret::new(access.show().into())).ok_or(Wrong::SignIn)
    }
    /// The copy and Nuvio brought together, once. Whatever happens the copy is whole and kept.
    async fn sync(&mut self) -> Result<(), Wrong> {
        let Some(profile) = self.profile() else { return Err(Wrong::SignIn) };
        let origin = self.account().origin.clone();
        self.book();
        let mut done = Err(Wrong::SignIn);
        for _ in 0..2 {
            let access = match self.access().await { Ok(access) => access, Err(wrong) => { done = Err(wrong); break; } };
            let Some(book) = self.book.as_mut() else { break };
            done = tokio::time::timeout(Duration::from_secs(20), book::sync(&NUVIO, &access, profile, &origin, book)).await.unwrap_or(Err(Wrong::Away));
            // The access token was turned down early: one new pair, one more try.
            if done == Err(Wrong::SignIn) { self.access = None; } else { break; }
        }
        self.silent = matches!(done, Err(Wrong::Away | Wrong::Busy)).then(Instant::now);
        if let Some(book) = self.book.as_mut() {
            match done {
                Ok(()) => { if book.away_since.take().is_some() { crate::log::info("[core:nuvio] Nuvio answers again; what waited has gone up"); } }
                Err(wrong) => if book.away_since.is_none() {
                    book.away_since = Some(now());
                    crate::log::warn(&format!("[core:nuvio] Nuvio doesn't answer ({wrong:?}); playing from the copy, {} change(s) wait", book.waiting.len()));
                },
            }
        }
        self.keep_book();
        done
    }
}

/// What waits is tried again every few minutes while Core runs, until it has gone up.
fn try_later(app: &AppHandle) {
    if RETRYING.swap(true, Ordering::AcqRel) { return; }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut wait = 2;
        loop {
            tokio::time::sleep(Duration::from_secs(wait)).await;
            let mut live = LIVE.lock().await;
            if live.profile().is_none() { break; }
            let done = live.sync().await;
            let waiting = live.book().map_or(0, |book| book.waiting.len());
            drop(live);
            let _ = app.emit("core-nuvio", json!({ "waiting": waiting, "away": done.is_err() }));
            if done.is_ok() || done == Err(Wrong::SignIn) { break; }
            wait = (wait * 4).clamp(60, 600);
        }
        RETRYING.store(false, Ordering::Release);
    });
}

// ---- The account ----
#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    signed_in: bool, on: bool, profile: Option<Profile>, settled: bool, cache: Option<String>, away_since: Option<i64>, waiting: usize,
    /// The sign-in ran out at Nuvio: everything plays from the copy, and he signs in again when he likes.
    again: bool,
}

#[tauri::command]
pub async fn nuvio_status() -> Status {
    let mut live = LIVE.lock().await;
    let signed_in = live.refresh.is_some() || super::vault::get_held(TOKEN).map(Secret::new).is_some();
    let account = live.account().clone();
    let (away_since, waiting) = live.book().map_or((None, 0), |book| (book.away_since, book.waiting.len()));
    let cache = account.profile.as_ref().map(|profile| {
        use sha2::{Digest, Sha256};
        format!("{:x}", Sha256::digest(format!("core-nuvio:{}:{}", account.who, profile.profile_index)))
    });
    Status { signed_in, on: account.on && account.settled && account.profile.is_some(), again: !signed_in && account.profile.is_some(), profile: account.profile, settled: account.settled, cache, away_since, waiting }
}

/// His email and password, typed in Core, sent to Nuvio once. Answers his profiles there.
#[tauri::command]
pub async fn nuvio_sign_in(email: String, password: String) -> Result<Vec<Profile>, String> {
    let (email, password) = (Secret::new(email), Secret::new(password));
    let address = email.show().trim();
    if address.len() > 254 || !address.contains('@') || address.chars().any(char::is_control) || password.show().is_empty() || password.show().len() > 512 {
        return Err("Type the email and the password of your Nuvio account.".into());
    }
    let mut live = LIVE.lock().await;
    let session = NUVIO.sign_in(address, &password).await.map_err(words)?;
    let who = session.who.clone();
    if live.account().who != who {
        // Another account than last time: its own copy from the start.
        forget_files();
        live.account = None;
        live.book = None;
        addons_now().clear();
        live.addons_until = None;
        live.account().who = who;
        live.keep_account();
    }
    live.take(session);
    let access = live.access().await.map_err(words)?;
    let list = NUVIO.profiles(&access).await.map_err(words)?;
    crate::log::info(&format!("[core:nuvio] signed in, {} profile(s)", list.len()));
    Ok(list)
}

#[tauri::command]
pub async fn nuvio_profiles() -> Result<Vec<Profile>, String> {
    let mut live = LIVE.lock().await;
    let access = live.access().await.map_err(later_words)?;
    NUVIO.profiles(&access).await.map_err(later_words)
}

/// Which one is him. Another profile has its own library and places; the one before keeps its copy here.
#[tauri::command]
pub async fn nuvio_choose(index: u8) -> Result<(), String> {
    let mut live = LIVE.lock().await;
    let access = live.access().await.map_err(later_words)?;
    let list = NUVIO.profiles(&access).await.map_err(later_words)?;
    let chosen = list.into_iter().find(|profile| profile.profile_index == index).ok_or("That profile isn't there any more.")?;
    if chosen.pin_enabled == Some(true) { return Err("That profile has a PIN at Nuvio. Core can't ask for it, so pick another one or take the PIN off there.".into()); }
    if live.profile() != Some(index) { live.book = None; live.account().settled = false; }
    live.account().profile = Some(chosen);
    live.addons_until = None;
    live.keep_account();
    Ok(())
}

fn forget_files() {
    let _ = std::fs::remove_file(file("nuvio.json"));
    for profile in 1..=6 { let _ = std::fs::remove_file(book_file(profile)); }
}

/// On his press: the sign-in, the copy and the add-ons leave this PC. Nothing changes at Nuvio or at Stremio.
#[tauri::command]
pub async fn nuvio_sign_out() {
    let mut live = LIVE.lock().await;
    if let Some((access, _)) = live.access.take() { let _ = tokio::time::timeout(Duration::from_secs(5), NUVIO.sign_out(&access)).await; }
    let _ = super::vault::set_held(TOKEN, "");
    forget_files();
    *live = Live::default();
    addons_now().clear();
    crate::log::info("[core:nuvio] signed out");
}

// ---- Bringing Stremio's library over, once ----
#[derive(Serialize)]
pub struct Brought { library: usize, places: usize, addons: usize, missing: usize, watched: usize }

/// Adds what he has at Stremio to Nuvio: titles and places there already stay as they are, newer places win, and nothing at
/// Stremio changes. Safe to run again if it stopped half way.
#[tauri::command]
pub async fn nuvio_bring(app: AppHandle, list: Vec<FromStremio>) -> Result<Brought, String> {
    // Stremio's add-ons first: they only come to this PC.
    let _ = crate::stremio_account::stremio_account_addons(app.state::<AppState>(), app.state::<StremioLink>()).await;
    let addons = kept_addons(&app.state::<StremioLink>());
    let mut live = LIVE.lock().await;
    live.sync().await.map_err(later_words)?;
    let (Some(profile), origin) = (live.profile(), live.account().origin.clone()) else { return Err("Choose your profile first.".into()) };
    let (items, places) = match live.book() { Some(book) => { book.learn(&list); book::bring(&list, book, now()) } None => return Err("Choose your profile first.".into()) };
    let total = items.len() + places.len();
    let mut done = 0;
    let tell = |done: usize| { let _ = app.emit("core-nuvio-bring", json!({ "done": done, "total": total })); };
    tell(0);
    for part in items.chunks(20) {
        let access = live.access().await.map_err(later_words)?;
        NUVIO.library_add(&access, profile, &origin, part).await.map_err(later_words)?;
        done += part.len();
        tell(done);
    }
    for part in places.chunks(20) {
        let access = live.access().await.map_err(later_words)?;
        NUVIO.places_add(&access, profile, part).await.map_err(later_words)?;
        done += part.len();
        tell(done);
    }
    // Read back from Nuvio: the figure he sees is what is really there.
    live.sync().await.map_err(later_words)?;
    let (titles, left) = live.book().map_or((0, Vec::new()), |book| (items.iter().filter(|item| !book.library.values().any(|have| have.content_id == item.content_id)).count(),
        places.iter().map(Place::key).filter(|key| !book.places.contains_key(key)).collect::<Vec<_>>()));
    // Nuvio takes no place for what it already has as watched: those are finished there, not missing.
    let watched = if left.is_empty() { 0 } else {
        let access = live.access().await.map_err(later_words)?;
        NUVIO.watched(&access, profile).await.map_or(0, |seen| left.iter().filter(|key| seen.contains(*key)).count())
    };
    let missing = titles + left.len() - watched;
    // Stremio not answering just now doesn't empty what came over before.
    if !addons.is_empty() || live.account().addons.is_empty() { live.account().addons = seal(&addons); }
    live.account().settled = true;
    live.account().on = true;
    live.addons_until = None;
    live.keep_account();
    crate::log::info(&format!("[core:nuvio] brought over: {} title(s), {} place(s), {} add-on(s) kept here, {watched} already watched at Nuvio, {missing} not taken by Nuvio", items.len(), places.len(), addons.len()));
    Ok(Brought { library: items.len(), places: places.len(), addons: addons.len(), missing, watched })
}
#[tauri::command]
pub async fn nuvio_start_empty() {
    let mut live = LIVE.lock().await;
    live.account().settled = true;
    live.account().on = true;
    live.keep_account();
}
/// Settings, Accounts, "Your library lives with": Nuvio, or Stremio as before. Both keep what they have.
#[tauri::command]
pub async fn nuvio_use(on: bool) {
    let mut live = LIVE.lock().await;
    live.account().on = on;
    live.keep_account();
    crate::log::info(if on { "[core:nuvio] the library lives with Nuvio" } else { "[core:nuvio] the library lives with Stremio" });
}

// ---- What the Streaming page asks, as it asks Stremio's account ----
/// The half-watched titles Nuvio gave no name for: asked from Cinemeta, Stremio's public list of titles, a few at a time.
async fn name_them(live: &mut Live) {
    let wanted: Vec<_> = live.book().map(|book| book.nameless()).unwrap_or_default().into_iter().take(12).collect();
    for (kind, id) in wanted {
        let Ok(url) = addon_url("https://v3-cinemeta.strem.io/manifest.json").ok_or(()).and_then(|url| resource_url(url, "meta", Some(&kind), Some(&id), None).map_err(|_| ())) else { continue };
        let Some(response) = crate::cinema_torrent::public_media_response(url.as_str(), reqwest::Method::GET, None, Some(Duration::from_secs(4))).await else { return };
        let Ok(answer) = json_response(response, 2 * 1024 * 1024).await else { continue };
        let text = |key: &str| answer.pointer(key).and_then(Value::as_str).map(str::to_owned);
        if let (Some(name), Some(book)) = (text("/meta/name").filter(|name| book::text_ok(name, 400)), live.book()) {
            book.titles.insert(format!("{kind}|{id}"), Item { content_id: id, content_type: kind, name: Some(name), poster: text("/meta/poster"), added_at: None });
        }
    }
}

#[tauri::command]
pub async fn nuvio_library(app: AppHandle) -> Result<Vec<Entry>, String> {
    let mut live = LIVE.lock().await;
    if live.profile().is_none() { return Ok(Vec::new()); }
    let done = if live.away() { Err(Wrong::Away) } else { live.sync().await };
    if done.is_ok() { name_them(&mut live).await; live.keep_book(); }
    let entries = live.book().map(|book| book.entries()).unwrap_or_default();
    drop(live);
    if matches!(done, Err(Wrong::Away | Wrong::Busy)) { try_later(&app); }
    Ok(entries)
}

#[derive(Deserialize)]
pub struct Title { id: String, #[serde(rename = "type")] kind: String, name: String, #[serde(default)] poster: Option<String> }
impl Title {
    fn item(self) -> Result<Item, String> {
        if !book::kind_ok(&self.kind) || !book::text_ok(&self.id, 512) || !book::text_ok(&self.name, 400) { return Err("That title can't be kept.".into()); }
        Ok(Item { content_id: self.id, content_type: self.kind, name: Some(self.name), poster: self.poster.filter(|url| url.starts_with("https://") && url.len() <= 2048), added_at: Some(now()) })
    }
}

/// Add to or take out of his library: in the copy at once, at Nuvio a moment later.
#[tauri::command]
pub async fn nuvio_set(app: AppHandle, item: Title, saved: bool) -> Result<(), String> {
    let item = item.item()?;
    let mut live = LIVE.lock().await;
    let book = live.book().ok_or("Sign in to Nuvio first.")?;
    if saved { book.save(item); } else { book.unsave(&item.content_id, &item.content_type); }
    live.keep_book();
    drop(live);
    try_later(&app);
    Ok(())
}

/// Where he stopped, in seconds. Nothing and not watched: he took it out of Continue watching. Watched: the whole length, so
/// Nuvio marks the episode watched itself.
#[tauri::command]
pub async fn nuvio_place(app: AppHandle, item: Title, video_id: Option<String>, position: f64, duration: f64, watched: bool) -> Result<(), String> {
    if !position.is_finite() || !duration.is_finite() || position < 0.0 || duration < position || duration > 604_800.0 { return Err("That place can't be kept.".into()); }
    let item = item.item()?;
    let at = now();
    let mut live = LIVE.lock().await;
    let book = live.book().ok_or("Sign in to Nuvio first.")?;
    if duration == 0.0 { book.clear(&item.content_id, at); }
    else {
        let video_id = video_id.filter(|id| book::text_ok(id, 512)).unwrap_or_else(|| item.content_id.clone());
        let (season, episode) = if item.content_type == "series" { book::episode_of(&video_id) } else { (None, None) };
        let place = Place { content_id: item.content_id.clone(), content_type: item.content_type.clone(), video_id, season, episode,
            position: ((if watched { duration } else { position }) * 1000.0) as i64, duration: (duration * 1000.0) as i64, last_watched: at };
        book.place(&item, place);
    }
    live.keep_book();
    drop(live);
    try_later(&app);
    Ok(())
}

#[derive(Serialize)]
pub struct AddonName { id: String, name: String }

/// The add-ons: Nuvio's that are on, then the ones that came over from Stremio and aren't there. Names only; the addresses
/// stay here.
#[tauri::command]
pub async fn nuvio_addons() -> Vec<AddonName> {
    let mut live = LIVE.lock().await;
    let Some(whose) = live.account().profile.as_ref().map(Profile::addons_of) else { return Vec::new() };
    if live.addons_until.is_none_or(|until| until < Instant::now()) {
        let fresh = if live.away() { Err(Wrong::Away) } else { match live.access().await { Ok(access) => NUVIO.addons(&access, whose).await, Err(wrong) => Err(wrong) } };
        if let Ok(list) = &fresh {
            live.account().theirs = seal(&list.iter().filter(|addon| addon.enabled).map(|addon| (addon.name.clone().unwrap_or_default(), addon.url.clone())).collect::<Vec<_>>());
            live.keep_account();
        }
        let (theirs, brought) = { let account = live.account(); (open(&account.theirs), open(&account.addons)) };
        let (was, mut list) = (addons_now().clone(), Vec::<(String, String, reqwest::Url)>::new());
        for (name, address) in theirs.into_iter().chain(brought).take(120) {
            let Some(url) = addon_url(&address) else { continue };
            if list.iter().any(|(_, _, have)| *have == url) { continue; }
            let name = Some(name).filter(|name| book::text_ok(name, 120)).unwrap_or_else(|| url.host_str().unwrap_or("Add-on").into());
            let id = was.iter().find(|(_, _, have)| *have == url).map(|(id, _, _)| id.clone()).unwrap_or_else(|| { live.numbered += 1; format!("nuvio:{}", live.numbered) });
            list.push((id, name, url));
        }
        *addons_now() = list;
        live.addons_until = Some(Instant::now() + Duration::from_secs(if fresh.is_ok() { 300 } else { 30 }));
    }
    addons_now().iter().map(|(id, name, _)| AddonName { id: id.clone(), name: name.clone() }).collect()
}

/// As `stremio_account_resource`, for one of these add-ons.
#[tauri::command]
pub async fn nuvio_resource(addon_id: String, resource: String, media_type: Option<String>, media_id: Option<String>, extra: Option<String>) -> Result<Value, String> {
    let url = addons_now().iter().find(|(id, _, _)| *id == addon_id).map(|(_, _, url)| url.clone()).ok_or("That add-on isn't there any more.")?;
    let url = resource_url(url, &resource, media_type.as_deref(), media_id.as_deref(), extra.as_deref())?;
    let response = crate::cinema_torrent::public_media_response(url.as_str(), reqwest::Method::GET, None, Some(Duration::from_secs(10)))
        .await.ok_or("That add-on didn't answer.")?;
    json_response(response, 2 * 1024 * 1024).await.map_err(|_| "That add-on didn't answer.".into())
}
