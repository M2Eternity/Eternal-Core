//! Core 2.5.0 (his "Add all three", 22 Dec): the tour report. One button (Settings › Health, and Start on the Activities
//! page) saves ONE zip on this PC, in Documents\Core tour reports\, holding aster.log (and its older copies),
//! control-center-input.log and the self-checks: the Health page's rows (sent by the page, which runs them), Windows'
//! own health reads, the Downloads check and the Music self-check (its last full run when the page has one, otherwise a
//! light run that plays nothing). Core sends it nowhere.
//!
//! Every text file is scrubbed line by line before it goes in (`scrub_line`): Steam account numbers (SteamID64),
//! anything that reads as a token, cookie or JWT, `key=`, `token=`, `password` values, Authorization and Cookie
//! headers, and the query string (and fragment) of every web address. The log gets one line:
//! `[core:report] tour report saved (N files, N lines scrubbed)`.
//!
//! Core 2.5.0, voice item 8: a "voice" block in the self-checks, from the ears part's `voice_check` (which the page asks
//! for and hands over: the engine, the mic, the peak level of the last try, how fast it was ready and finished, the last
//! reason, tries) and mic.rs's mute and recording devices' names. Only those named fields are copied (`voice_block`), so his
//! words, a transcript or audio can never ride along. Without the ears part it says "voice check unavailable".
//!
//! Core 3.0.0: `controller-checks.txt`, the results Check a controller saved (one block per controller and connection).

use serde::Serialize;
use serde_json::{json, Value};
use std::borrow::Cow;
use std::io::Write;
use std::path::Path;
use std::time::Duration;
use tauri::{AppHandle, Manager};

/// What the page shows: "Saved to <path>".
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TourReport {
    pub path: String,
    pub files: usize,
    pub scrubbed: usize,
}

const FOLDER: &str = "Core tour reports";
/// A log bigger than this is cut to its last part (the newest lines matter most).
const MAX_FILE_BYTES: usize = 24 * 1024 * 1024;

// ---------------------------------------------------------------------------------------------------------------------
// The scrubber (pure, tested below).

const REMOVED: &str = "[removed]";
const TOKEN: &str = "[token removed]";
const STEAM_ID: &str = "[steam id]";
const QUERY: &str = "?[query removed]";

/// Names whose value is never kept (`name=value`, `"name": "value"`), compared without case, `_`, `-` or `.`.
const SECRET_ENDINGS: [&str; 18] = ["key", "token", "password", "passwd", "pwd", "secret", "cookie", "cookies", "session", "sessionid",
    "auth", "authorization", "signature", "sig", "ticket", "bearer", "credential", "credentials"];
const SECRET_NAMES: [&str; 5] = ["sid", "pass", "steamloginsecure", "jwt", "otp"];
/// Long ids YouTube Music uses for lists and pages: kept, they say which list, not who.
const KEPT_PREFIXES: [&str; 7] = ["OLAK5uy_", "PL", "VL", "RD", "UC", "MPRE", "FEmusic"];

fn secret_name(name: &str) -> bool {
    let plain: String = name.chars().filter(|c| !matches!(c, '_' | '-' | '.')).flat_map(char::to_lowercase).collect();
    !plain.is_empty() && (SECRET_NAMES.contains(&plain.as_str()) || SECRET_ENDINGS.iter().any(|end| plain.ends_with(end)))
}

fn ident_char(c: char) -> bool { c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.') }
fn token_char(c: char) -> bool { c.is_ascii_alphanumeric() || matches!(c, '_' | '-') }
/// Where a value written after `=` ends.
fn value_end(c: char) -> bool { c.is_whitespace() || matches!(c, '&' | ';' | ',' | '"' | '\'' | ')' | ']' | '}' | '>' | '<') }
fn url_end(c: char) -> bool { c.is_whitespace() || matches!(c, '"' | '\'' | '<' | '>' | '`' | ')' | ']' | '}' | '|') }

/// Byte index of `needle` (ASCII, lower case) in `haystack`, ignoring ASCII case, from `from`.
fn find_ci(haystack: &str, needle: &str, from: usize) -> Option<usize> {
    let bytes = haystack.as_bytes();
    let wanted = needle.as_bytes();
    if wanted.is_empty() || bytes.len() < wanted.len() { return None; }
    (from..=bytes.len() - wanted.len()).find(|&at| bytes[at..at + wanted.len()].eq_ignore_ascii_case(wanted))
}

/// Headers and the word "password": everything after the separator goes.
fn headers(line: &str) -> Option<String> {
    for marker in ["proxy-authorization:", "authorization:", "authorization=", "set-cookie:", "cookie:", "x-api-key:"] {
        if let Some(at) = find_ci(line, marker, 0) {
            let keep = at + marker.len();
            if line[keep..].trim() == REMOVED { continue; }
            // A cookie header holds name=value pairs; "the sign-in cookie: Steam took it" is a sentence.
            if marker.ends_with("cookie:") && !line[keep..].contains('=') { continue; }
            return Some(format!("{} {REMOVED}", &line[..keep]));
        }
    }
    let mut from = 0;
    while let Some(at) = find_ci(line, "password", from) {
        // "password", "password_hash", "\"password\"", then spaces, then ':' or '='.
        let rest = &line[at + "password".len()..];
        let after = rest.trim_start_matches(|c: char| c.is_ascii_alphanumeric() || c == '_').trim_start_matches(['"', '\'']).trim_start();
        let skipped = rest.len() - after.len();
        if after.starts_with(':') || after.starts_with('=') {
            let keep = at + "password".len() + skipped + 1;
            if line[keep..].trim() == REMOVED { return None; }
            return Some(format!("{} {REMOVED}", &line[..keep]));
        }
        from = at + 1;
    }
    None
}

/// Every web address keeps its scheme, host and path; its query string and fragment go.
fn urls(line: &str) -> Cow<'_, str> {
    let mut out = String::new();
    let mut last = 0;
    let mut from = 0;
    while let Some(at) = [find_ci(line, "https://", from), find_ci(line, "http://", from)].into_iter().flatten().min() {
        let end = line[at..].find(url_end).map_or(line.len(), |n| at + n);
        let address = &line[at..end];
        if let Some(cut) = address.find(['?', '#']) {
            out.push_str(&line[last..at + cut]);
            out.push_str(if address.as_bytes()[cut] == b'?' { QUERY } else { "#[removed]" });
            last = end;
        }
        from = end.max(at + 1);
    }
    if last == 0 { return Cow::Borrowed(line); }
    out.push_str(&line[last..]);
    Cow::Owned(out)
}

/// `name=value` where the name is a secret's.
fn assignments(line: &str) -> Cow<'_, str> {
    let mut out = String::new();
    let mut last = 0;
    for (at, _) in line.match_indices('=') {
        if at < last { continue; }
        let name_start = line[..at].rfind(|c: char| !ident_char(c)).map_or(0, |n| n + 1);
        if !secret_name(&line[name_start..at]) { continue; }
        let value_start = at + 1;
        let value_end = line[value_start..].find(value_end).map_or(line.len(), |n| value_start + n);
        let value = &line[value_start..value_end];
        // Empty, or already scrubbed ("[removed]", "[token removed]", "[steam id]").
        if value.is_empty() || value.starts_with('[') { continue; }
        out.push_str(&line[last..value_start]);
        out.push_str(REMOVED);
        last = value_end;
    }
    if last == 0 { return Cow::Borrowed(line); }
    out.push_str(&line[last..]);
    Cow::Owned(out)
}

/// `"name": "value"` (JSON) where the name is a secret's.
fn json_pairs(line: &str) -> Cow<'_, str> {
    let mut out = String::new();
    let mut last = 0;
    let bytes = line.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] != b'"' { index += 1; continue; }
        let name_start = index + 1;
        let Some(name_len) = line[name_start..].find('"') else { break };
        let name_end = name_start + name_len;
        let rest = &line[name_end + 1..];
        let colon = rest.len() - rest.trim_start().len();
        if !rest[colon..].starts_with(':') { index = name_end + 1; continue; }
        let after = &rest[colon + 1..];
        let space = after.len() - after.trim_start().len();
        if !after[space..].starts_with('"') || !secret_name(&line[name_start..name_end]) { index = name_end + 1; continue; }
        let value_start = name_end + 1 + colon + 1 + space + 1;
        // The value's closing quote (an escaped quote doesn't close it).
        let mut end = value_start;
        let mut escaped = false;
        while end < bytes.len() {
            match bytes[end] { b'\\' if !escaped => escaped = true, b'"' if !escaped => break, _ => escaped = false }
            end += 1;
        }
        let value = &line[value_start..end.min(line.len())];
        if !value.is_empty() && !value.starts_with('[') {
            out.push_str(&line[last..value_start]);
            out.push_str(REMOVED);
            last = end.min(line.len());
        }
        index = end + 1;
    }
    if last == 0 { return Cow::Borrowed(line); }
    out.push_str(&line[last..]);
    Cow::Owned(out)
}

/// SteamID64s, JWTs and other three-part base64url tokens, `Bearer <token>`, and long opaque tokens.
fn words(line: &str) -> Cow<'_, str> {
    let mut out = String::new();
    let mut last = 0;
    let mut index = 0;
    let bytes = line.as_bytes();
    while index < bytes.len() {
        let c = bytes[index] as char;
        if !(token_char(c) || c == '.') || !c.is_ascii() { index += 1; continue; }
        let start = index;
        while index < bytes.len() && (token_char(bytes[index] as char) || bytes[index] == b'.') { index += 1; }
        let run = &line[start..index];
        let replacement = steam_ids(run).or_else(|| token(run).then(|| TOKEN.to_owned()));
        if let Some(replacement) = replacement {
            out.push_str(&line[last..start]);
            out.push_str(&replacement);
            last = index;
        }
    }
    let line: Cow<'_, str> = if last == 0 { Cow::Borrowed(line) } else { out.push_str(&line[last..]); Cow::Owned(out) };
    // "Bearer <anything>": the word after it.
    match find_ci(&line, "bearer ", 0) {
        Some(at) => {
            let start = at + "bearer ".len();
            let end = line[start..].find(value_end).map_or(line.len(), |n| start + n);
            // A word of 8 or more that isn't already scrubbed ("the bearer of" keeps "of").
            if end >= start + 8 && !line[start..].starts_with('[') {
                Cow::Owned(format!("{}{TOKEN}{}", &line[..start], &line[end..]))
            } else { line }
        }
        None => line,
    }
}

/// A run with SteamID64s in it (17 digits from 7656119), each one replaced.
fn steam_ids(run: &str) -> Option<String> {
    let bytes = run.as_bytes();
    let mut out = String::new();
    let mut last = 0;
    let mut index = 0;
    while index < bytes.len() {
        if !bytes[index].is_ascii_digit() { index += 1; continue; }
        let start = index;
        while index < bytes.len() && bytes[index].is_ascii_digit() { index += 1; }
        if index - start == 17 && run[start..].starts_with("7656119") {
            out.push_str(&run[last..start]);
            out.push_str(STEAM_ID);
            last = index;
        }
    }
    (last > 0).then(|| { out.push_str(&run[last..]); out })
}

/// Whether a run reads as a token: a JWT (three base64url parts, the first `eyJ`), any three base64url parts of at least
/// 8 characters each and 40 in all, or one long opaque part (40 or more, upper and lower case and digits).
fn token(run: &str) -> bool {
    let parts: Vec<&str> = run.split('.').collect();
    let b64 = |part: &str| !part.is_empty() && part.chars().all(token_char);
    if parts.len() == 3 && parts.iter().all(|part| b64(part)) {
        if run.starts_with("eyJ") && run.len() >= 20 { return true; }
        if parts.iter().all(|part| part.len() >= 8) && run.len() >= 40 { return true; }
    }
    if parts.len() == 1 && run.len() >= 40 && !KEPT_PREFIXES.iter().any(|prefix| run.starts_with(prefix)) {
        let upper = run.chars().any(|c| c.is_ascii_uppercase());
        let lower = run.chars().any(|c| c.is_ascii_lowercase());
        let digit = run.chars().any(|c| c.is_ascii_digit());
        return upper && lower && digit;
    }
    false
}

/// One line, scrubbed. `Cow::Borrowed` when nothing was found.
pub fn scrub_line(line: &str) -> Cow<'_, str> {
    let headed = headers(line);
    let base: &str = headed.as_deref().unwrap_or(line);
    let addressed = urls(base);
    let assigned = assignments(&addressed);
    let paired = json_pairs(&assigned);
    let worded = words(&paired);
    if headed.is_none() && worded == line { return Cow::Borrowed(line); }
    Cow::Owned(worded.into_owned())
}

/// A whole text, scrubbed line by line (line endings kept), and how many lines changed.
pub fn scrub_text(text: &str) -> (String, usize) {
    let mut out = String::with_capacity(text.len());
    let mut changed = 0;
    for piece in text.split_inclusive('\n') {
        let (body, ending) = match piece.strip_suffix("\r\n") {
            Some(body) => (body, "\r\n"),
            None => match piece.strip_suffix('\n') { Some(body) => (body, "\n"), None => (piece, "") },
        };
        let scrubbed = scrub_line(body);
        if matches!(scrubbed, Cow::Owned(_)) { changed += 1; }
        out.push_str(&scrubbed);
        out.push_str(ending);
    }
    (out, changed)
}

// ---------------------------------------------------------------------------------------------------------------------
// Names and files.

/// The zip's name: "Core 2.5.0 tour report 2026-12-22 18-40-05.zip" (no colons: Windows file names).
pub fn report_name(version: &str, (year, month, day, hour, minute, second): (u16, u16, u16, u16, u16, u16)) -> String {
    let version: String = version.chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '+')).take(32).collect();
    format!("Core {version} tour report {year:04}-{month:02}-{day:02} {hour:02}-{minute:02}-{second:02}.zip")
}

/// The logs that go in: aster.log, its older copies (aster.old.log, aster-*.log) and control-center-input.log.
pub fn log_files(names: &[String]) -> Vec<String> {
    let mut chosen: Vec<String> = names.iter().filter(|name| {
        let lower = name.to_ascii_lowercase();
        lower == "aster.log" || lower == "aster.old.log" || (lower.starts_with("aster-") && lower.ends_with(".log"))
            || lower == "control-center-input.log"
    }).cloned().collect();
    chosen.sort_by_key(|name| (name.to_ascii_lowercase() != "aster.log", name.to_ascii_lowercase()));
    chosen
}

#[cfg(windows)]
fn local_now() -> (u16, u16, u16, u16, u16, u16) {
    use windows_sys::Win32::System::SystemInformation::GetLocalTime;
    let mut time: windows_sys::Win32::Foundation::SYSTEMTIME = unsafe { std::mem::zeroed() };
    unsafe { GetLocalTime(&mut time) };
    (time.wYear, time.wMonth, time.wDay, time.wHour, time.wMinute, time.wSecond)
}
#[cfg(not(windows))]
fn local_now() -> (u16, u16, u16, u16, u16, u16) {
    let date = time::OffsetDateTime::from_unix_timestamp(crate::model::now()).unwrap_or(time::OffsetDateTime::UNIX_EPOCH);
    (date.year() as u16, date.month() as u16, date.day() as u16, date.hour() as u16, date.minute() as u16, date.second() as u16)
}

// ---------------------------------------------------------------------------------------------------------------------
// The voice check (pure, tested below).

/// The ears part's `voice_check` fields that are copied, and how: numbers and short reasons only, never words.
const VOICE_NUMBERS: [&str; 5] = ["micLevelPeak", "readyMs", "lastFinishMs", "tries", "okTries"];
const VOICE_TEXTS: [&str; 4] = ["engine", "mic", "lastReason", "modelState"];

fn short_text(value: &Value) -> Value {
    match value.as_str() {
        Some(text) => Value::String(text.chars().filter(|c| !c.is_control()).take(80).collect()),
        None => Value::Null,
    }
}

/// The self-checks' "voice" block: the named fields of `voice_check` (anything else it holds is left out), and the mute
/// and the recording devices' names from mic.rs.
pub fn voice_block(voice: Option<&Value>, mic: &super::mic::MicReport) -> Value {
    let mic_part = json!({ "muted": mic.muted, "default": mic.default, "devices": mic.devices.iter().take(16).collect::<Vec<_>>(),
        "mutedDevices": mic.muted_devices });
    let Some(check) = voice.filter(|value| value.is_object()) else {
        return json!({ "check": "voice check unavailable", "mute": mic_part });
    };
    let mut out = serde_json::Map::new();
    for key in VOICE_NUMBERS {
        out.insert(key.into(), check.get(key).filter(|value| value.is_number()).cloned().unwrap_or(Value::Null));
    }
    for key in VOICE_TEXTS {
        out.insert(key.into(), check.get(key).map(short_text).unwrap_or(Value::Null));
    }
    json!({ "check": Value::Object(out), "mute": mic_part })
}

/// The voice block as readable lines.
fn voice_text(voice: &Value) -> Vec<String> {
    let mut lines = vec!["Voice check:".to_owned()];
    match &voice["check"] {
        Value::Object(check) => {
            let show = |key: &str| match check.get(key) { Some(Value::Null) | None => "-".to_owned(), Some(Value::String(text)) => text.clone(),
                Some(other) => other.to_string() };
            lines.push(format!("  engine: {}, mic: {}, model: {}", show("engine"), show("mic"), show("modelState")));
            lines.push(format!("  last try: level peak {}, ready in {} ms, finished in {} ms, reason {}", show("micLevelPeak"), show("readyMs"),
                show("lastFinishMs"), show("lastReason")));
            lines.push(format!("  tries this session: {} ({} with words)", show("tries"), show("okTries")));
        }
        other => lines.push(format!("  {}", other.as_str().unwrap_or("voice check unavailable"))),
    }
    let mute = &voice["mute"];
    lines.push(format!("  mute: {} ({} of the recording devices muted)", if mute["muted"].as_bool() == Some(true) { "on" } else { "off" },
        mute["mutedDevices"].as_u64().unwrap_or(0)));
    lines.push(format!("  default mic: {}", mute["default"].as_str().unwrap_or("none")));
    let devices: Vec<&str> = mute["devices"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
    lines.push(format!("  recording devices: {}", if devices.is_empty() { "none".to_owned() } else { devices.join(", ") }));
    lines
}

fn read_text(path: &Path) -> Option<String> {
    let bytes = std::fs::read(path).ok()?;
    let start = bytes.len().saturating_sub(MAX_FILE_BYTES);
    let text = String::from_utf8_lossy(&bytes[start..]).into_owned();
    // Cut at a line's start when the front was dropped.
    Some(if start > 0 { text.split_once('\n').map_or(text.clone(), |(_, rest)| rest.to_owned()) } else { text })
}

/// The self-checks as readable lines (the same facts as the JSON).
fn checks_text(checks: &Value) -> String {
    let mut lines = vec![format!("Core tour report self-checks, {}", checks["saved"].as_str().unwrap_or(""))];
    lines.push(String::new());
    lines.push("Health (Settings > Health):".into());
    match checks["health"].as_array() {
        Some(rows) if !rows.is_empty() => for row in rows {
            lines.push(format!("  [{}] {}: {}", row["state"].as_str().unwrap_or("?"), row["title"].as_str().unwrap_or(""), row["detail"].as_str().unwrap_or("")));
        },
        _ => lines.push("  (the page sent no rows)".into()),
    }
    lines.push(String::new());
    lines.push("Windows (the PC side of Health):".into());
    if let Some(map) = checks["windows"].as_object() {
        for (key, value) in map { lines.push(format!("  {key}: {value}")); }
    }
    lines.push(String::new());
    lines.push("Downloads check:".into());
    for line in checks["downloads"]["lines"].as_array().into_iter().flatten() {
        let mark = match line["ok"].as_bool() { Some(true) => "ok", Some(false) => "FAILED", None => "-" };
        lines.push(format!("  [{mark}] {}: {}", line["label"].as_str().unwrap_or(""), line["detail"].as_str().unwrap_or("")));
    }
    if let Some(error) = checks["downloads"]["error"].as_str() { lines.push(format!("  (didn't run: {error})")); }
    lines.push(String::new());
    lines.push(format!("Music self-check ({}):", checks["music"]["source"].as_str().unwrap_or("?")));
    for step in checks["music"]["steps"].as_array().into_iter().flatten() {
        lines.push(format!("  [{}] {}: {}", step["state"].as_str().unwrap_or("?"), step["title"].as_str().unwrap_or(""), step["detail"].as_str().unwrap_or("")));
    }
    if let Some(error) = checks["music"]["error"].as_str() { lines.push(format!("  (didn't run: {error})")); }
    if checks.get("voice").is_some() {
        lines.push(String::new());
        lines.extend(voice_text(&checks["voice"]));
    }
    lines.join("\r\n") + "\r\n"
}

async fn self_checks(app: &AppHandle, health: Option<Value>, music: Option<Value>, voice: Option<Value>, saved: &str) -> Value {
    let windows = match tokio::time::timeout(Duration::from_secs(30), super::health::check()).await {
        Ok(read) => serde_json::to_value(read).unwrap_or(Value::Null),
        Err(_) => json!({ "error": "no answer in 30 s" }),
    };
    let downloads = match tokio::time::timeout(Duration::from_secs(90), super::steam_check::steam_download_check(app.clone(), None, None)).await {
        Ok(report) => serde_json::to_value(report).unwrap_or(Value::Null),
        Err(_) => json!({ "error": "no answer in 90 s" }),
    };
    // The page's last full run when it has one (it may have played songs silently); otherwise the light run, which
    // plays nothing (as if music were playing): signed in, the lists, the backup player.
    let music = match music.filter(|value| value["steps"].as_array().is_some_and(|steps| !steps.is_empty())) {
        Some(last) => json!({ "source": "the last full run on the Health page", "at": last["at"], "steps": last["steps"] }),
        None => match tokio::time::timeout(Duration::from_secs(90), super::music_check::music_self_check(app.clone(), false)).await {
            Ok(Ok(answer)) => json!({ "source": "a light run for this report (nothing played)", "steps": answer["steps"] }),
            Ok(Err(error)) => json!({ "source": "a light run for this report", "error": error }),
            Err(_) => json!({ "source": "a light run for this report", "error": "no answer in 90 s" }),
        },
    };
    let health = health.and_then(|value| value.as_array().cloned()).map(|rows| rows.into_iter().take(200).map(|row| json!({
        "id": row["id"], "group": row["group"], "state": row["state"], "title": row["title"], "detail": row["detail"],
    })).collect::<Vec<_>>()).unwrap_or_default();
    let mic = tauri::async_runtime::spawn_blocking(super::mic::report).await.unwrap_or_default();
    let voice = voice_block(voice.as_ref(), &mic);
    json!({ "saved": saved, "version": app.package_info().version.to_string(), "health": health, "windows": windows,
        "downloads": downloads, "music": music, "voice": voice })
}

fn write_zip(target: &Path, entries: &[(String, String)]) -> Result<(), String> {
    use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};
    let part = target.with_extension("zip.part");
    let file = std::fs::File::create(&part).map_err(|error| format!("Couldn't write in Documents ({error})"))?;
    let mut zip = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut filled: Result<(), String> = Ok(());
    for (name, text) in entries {
        if let Err(error) = zip.start_file(name.as_str(), options) { filled = Err(error.to_string()); break; }
        if let Err(error) = zip.write_all(text.as_bytes()) { filled = Err(error.to_string()); break; }
    }
    let written = filled.and_then(|()| zip.finish().map(|_| ()).map_err(|error| error.to_string()));
    if let Err(error) = written {
        let _ = std::fs::remove_file(&part);
        return Err(format!("Couldn't write the report ({error})"));
    }
    std::fs::rename(&part, target).map_err(|error| { let _ = std::fs::remove_file(&part); format!("Couldn't write the report ({error})") })
}

/// Saves the report. `health`: the Health page's rows ({ id, group, state, title, detail }); `music`: the Music
/// self-check's last full run ({ at, steps }), if the page has one; `voice`: the ears part's `voice_check` (2.5.0), when this
/// build has it (only its named number and reason fields are kept).
#[tauri::command]
pub async fn core_tour_report(app: AppHandle, health: Option<Value>, music: Option<Value>, voice: Option<Value>) -> Result<TourReport, String> {
    crate::log::info("[core:report] tour report: gathering the logs and self-checks");
    let now = local_now();
    let saved = format!("{:04}-{:02}-{:02} {:02}:{:02}:{:02}", now.0, now.1, now.2, now.3, now.4, now.5);
    let checks = self_checks(&app, health, music, voice, &saved).await;
    let documents = app.path().document_dir().map_err(|_| "Couldn't find your Documents folder".to_owned())?;
    let folder = documents.join(FOLDER);
    let version = app.package_info().version.to_string();
    let logs = crate::paths::get().logs().to_path_buf();
    let report = tauri::async_runtime::spawn_blocking(move || -> Result<TourReport, String> {
        std::fs::create_dir_all(&folder).map_err(|error| format!("Couldn't make {FOLDER} in Documents ({error})"))?;
        let mut target = folder.join(report_name(&version, now));
        let mut copy = 2;
        while target.exists() && copy < 100 {
            target = folder.join(report_name(&version, now).replace(".zip", &format!(" ({copy}).zip")));
            copy += 1;
        }
        let mut entries: Vec<(String, String)> = Vec::new();
        let mut scrubbed = 0;
        let names: Vec<String> = std::fs::read_dir(&logs).map(|list| list.flatten()
            .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_file()))
            .filter_map(|entry| entry.file_name().into_string().ok()).collect()).unwrap_or_default();
        // The log's own line comes first, so this report's aster.log says it was made.
        for name in log_files(&names) {
            let Some(text) = read_text(&logs.join(&name)) else { continue };
            let (clean, changed) = scrub_text(&text);
            scrubbed += changed;
            entries.push((name, clean));
        }
        let json = serde_json::to_string_pretty(&checks).unwrap_or_else(|_| "{}".into());
        let (json, changed_json) = scrub_text(&json);
        let (text, changed_text) = scrub_text(&checks_text(&checks));
        scrubbed += changed_json + changed_text;
        entries.push(("self-checks.json".into(), json));
        entries.push(("self-checks.txt".into(), text));
        // Core 3.0.0: Check a controller's saved results (pad_check.rs), so he never has to write them down.
        let (pads, changed_pads) = scrub_text(&super::pad_check::report_text());
        scrubbed += changed_pads;
        entries.push(("controller-checks.txt".into(), pads));
        let files = entries.len() + 1;
        let lines: usize = entries.iter().map(|(_, text)| text.lines().count()).sum();
        let about = format!("Core {version} tour report\r\nSaved {saved} on this PC. Core sends it nowhere.\r\n\r\nFiles:\r\n{}\r\n\r\n\
            Scrubbed before zipping: Steam account numbers, tokens, cookies, keys, passwords, sign-in headers and the query string of\r\n\
            every web address. {scrubbed} of {lines} lines had something taken out.\r\n",
            entries.iter().map(|(name, text)| format!("  {name} ({} lines)", text.lines().count())).collect::<Vec<_>>().join("\r\n"));
        entries.insert(0, ("about this report.txt".into(), about));
        write_zip(&target, &entries)?;
        Ok(TourReport { path: target.to_string_lossy().into_owned(), files, scrubbed })
    }).await.map_err(|_| "Couldn't save the report".to_owned())?;
    match &report {
        Ok(saved) => crate::log::info(&format!("[core:report] tour report saved ({} files, {} lines scrubbed) to {}", saved.files, saved.scrubbed, saved.path)),
        Err(error) => crate::log::warn(&format!("[core:report] tour report not saved: {error}")),
    }
    report
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(line: &str) -> String { scrub_line(line).into_owned() }

    #[test]
    fn steam_ids_go() {
        assert_eq!(s("web sign-in: a pass for 76561198012345678: expires"), "web sign-in: a pass for [steam id]: expires");
        assert_eq!(s("profiles/76561198012345678/games"), "profiles/[steam id]/games");
        assert_eq!(s("id76561198012345678x"), "id[steam id]x");
        // Not 17 digits, or not from 7656119: kept.
        assert_eq!(s("game 765611980123456789 and 12345678901234567"), "game 765611980123456789 and 12345678901234567");
        assert_eq!(s("appid 1245620 started"), "appid 1245620 started");
    }

    #[test]
    fn query_strings_go_paths_stay() {
        assert_eq!(s("GET https://store.steampowered.com/api/x?access_token=abc&l=en done"),
            "GET https://store.steampowered.com/api/x?[query removed] done");
        assert_eq!(s("opened https://music.youtube.com/watch?v=dQw4w9WgXcQ"), "opened https://music.youtube.com/watch?[query removed]");
        assert_eq!(s("url=\"https://a.example/b#token=xyz\""), "url=\"https://a.example/b#[removed]\"");
        assert_eq!(s("plain https://steamcommunity.com/chat/ page"), "plain https://steamcommunity.com/chat/ page");
        assert_eq!(s("two http://a.b/c?x=1 and HTTPS://d.e/f?y=2."), "two http://a.b/c?[query removed] and HTTPS://d.e/f?[query removed]");
    }

    #[test]
    fn named_secrets_go() {
        assert_eq!(s("api key=ABCDEF123 next"), "api key=[removed] next");
        assert_eq!(s("access_token=abc.def;other=1"), "access_token=[removed];other=1");
        assert_eq!(s("x apiKey=zzz&page=2"), "x apiKey=[removed]&page=2");
        assert_eq!(s("{\"refresh_token\": \"abc\\\"def\", \"name\": \"Vonn's PC\"}"), "{\"refresh_token\": \"[removed]\", \"name\": \"Vonn's PC\"}");
        assert_eq!(s("{\"steamLoginSecure\":\"xyz\"}"), "{\"steamLoginSecure\":\"[removed]\"}");
        // Words that only look close are kept.
        assert_eq!(s("keyframe_retry=3 keyboard: 2"), "keyframe_retry=3 keyboard: 2");
        assert_eq!(s("this sign-in's token: Performance Log Users yes"), "this sign-in's token: Performance Log Users yes");
    }

    #[test]
    fn headers_and_passwords_go() {
        assert_eq!(s("Authorization: Bearer abc.def.ghi"), "Authorization: [removed]");
        assert_eq!(s("request Cookie: steamLoginSecure=1; sessionid=2"), "request Cookie: [removed]");
        assert_eq!(s("Set-Cookie: a=b"), "Set-Cookie: [removed]");
        assert_eq!(s("passes: the sign-in cookie: Steam took it (expires in 23 h), HTTP 200"), "passes: the sign-in cookie: Steam took it (expires in 23 h), HTTP 200");
        assert_eq!(s("the password: hunter2 typed"), "the password: [removed]");
        assert_eq!(s("password=hunter2"), "password= [removed]");
        assert_eq!(s("sent with Bearer sometoken123"), "sent with Bearer [token removed]");
        // The word alone is not a secret.
        assert_eq!(s("no password needed"), "no password needed");
    }

    #[test]
    fn tokens_go() {
        let jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";
        assert_eq!(s(&format!("pass {jwt} taken")), "pass [token removed] taken");
        assert_eq!(s("AbCdEfGh12.IjKlMnOp34.QrStUvWx56QrStUvWx56"), "[token removed]");
        assert_eq!(s("blob Zx9Yq2Lm8Np4Rt6Vw1Bc3Df5Gh7Jk0Mn2Pq4Rs6Tu8"), "blob [token removed]");
        // Versions, hosts, hashes and YouTube Music's list ids stay.
        assert_eq!(s("Core 2.5.0 on music.youtube.com"), "Core 2.5.0 on music.youtube.com");
        let hash = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";
        assert_eq!(s(hash), hash);
        assert_eq!(s("album OLAK5uy_kHFnU0ruBX2nWg2Np1nT8zbZpMf5cCkB2"), "album OLAK5uy_kHFnU0ruBX2nWg2Np1nT8zbZpMf5cCkB2");
        assert_eq!(s("list PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf"), "list PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf");
    }

    #[test]
    fn clean_lines_stay_borrowed_and_counted() {
        assert!(matches!(scrub_line("12:00 INFO steam account: 1688 owned games"), Cow::Borrowed(_)));
        let (text, changed) = scrub_text("a\r\nkey=1\nb 76561198012345678\nplain");
        assert_eq!(text, "a\r\nkey=[removed]\nb [steam id]\nplain");
        assert_eq!(changed, 2);
        // Scrubbing twice changes nothing more.
        let (again, more) = scrub_text(&text);
        assert_eq!(again, text);
        assert_eq!(more, 0);
    }

    #[test]
    fn the_voice_block_never_carries_words() {
        let mic = crate::eternal::mic::MicReport { muted: true, default: Some("Microphone (DJI Mic 3)".into()),
            devices: vec!["Microphone (DJI Mic 3)".into(), "Headset Microphone (DualSense Wireless Controller)".into()], muted_devices: 2 };
        // Whatever the check holds, only the named numbers and reasons are copied.
        let check = json!({ "engine": "core", "mic": "Microphone (DJI Mic 3)", "micLevelPeak": 0.42, "readyMs": 180, "lastFinishMs": 340,
            "lastReason": "silence", "tries": 4, "okTries": 3, "modelState": "ready",
            "text": "open persona three", "words": "open persona three", "transcript": "x", "audio": "UklGR" });
        let block = voice_block(Some(&check), &mic);
        let flat = block.to_string();
        for banned in ["\"text\"", "\"words\"", "\"transcript\"", "\"audio\"", "persona", "UklGR"] {
            assert!(!flat.contains(banned), "{banned} leaked into {flat}");
        }
        assert_eq!(block["check"]["engine"], "core");
        assert_eq!(block["check"]["readyMs"], 180);
        assert_eq!(block["check"]["lastReason"], "silence");
        assert_eq!(block["mute"]["muted"], true);
        assert_eq!(block["mute"]["mutedDevices"], 2);
        // A field of the wrong kind is dropped, not passed on.
        let odd = voice_block(Some(&json!({ "readyMs": "say something", "engine": 5 })), &mic);
        assert_eq!(odd["check"]["readyMs"], Value::Null);
        assert_eq!(odd["check"]["engine"], Value::Null);
        // The readable lines say the same.
        let text = voice_text(&block).join("\n");
        assert!(text.contains("engine: core") && text.contains("reason silence") && text.contains("mute: on (2 of"));
        assert!(!text.contains("persona"));
    }

    #[test]
    fn without_the_ears_part_it_says_so() {
        let block = voice_block(None, &crate::eternal::mic::MicReport::default());
        assert_eq!(block["check"], "voice check unavailable");
        assert!(voice_text(&block).join("\n").contains("voice check unavailable"));
        assert_eq!(voice_block(Some(&json!(null)), &crate::eternal::mic::MicReport::default())["check"], "voice check unavailable");
    }

    #[test]
    fn names_and_files() {
        assert_eq!(report_name("2.5.0", (2026, 12, 22, 18, 40, 5)), "Core 2.5.0 tour report 2026-12-22 18-40-05.zip");
        assert_eq!(report_name("2.5.0/../x", (2026, 1, 2, 3, 4, 5)), "Core 2.5.0..x tour report 2026-01-02 03-04-05.zip");
        let names: Vec<String> = ["aster-2.log", "control-center-input.log", "control-center-input.old.log", "aster.log", "aster.old.log", "other.log", "aster.log.bak"]
            .iter().map(|name| name.to_string()).collect();
        assert_eq!(log_files(&names), vec!["aster.log", "aster-2.log", "aster.old.log", "control-center-input.log"]);
    }
}
