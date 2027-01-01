// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! The second level of the voice assistant, for who chose it: a question Aster has no answer for is looked up on
//! Wikipedia, and a small model on this PC says in a sentence or two what was found there. It runs on the processor
//! only, is started for that one question and freed right after. Neither the question nor the answer is ever logged.
use super::{files, sound::Language, voice::Engine};
use serde_json::{json, Value};
use std::sync::{atomic::{AtomicU64, Ordering}, mpsc, Mutex};
use std::time::Duration;
use tauri::Webview;

/// Sent away while it was thinking.
static TURN: AtomicU64 = AtomicU64::new(0);
static ONE: Mutex<()> = Mutex::new(());

/// Words that say nothing to a search.
const ITALIAN: &str = "chi che cosa cos è e ha hanno il lo la i gli le un una di del dello della dei degli delle dell d da dal dalla in nel nella a al alla per con come si fa fare quale qual quali quanto quanti quanta quando dove perché vuol dire consigliami tre c tra senza spoiler sono l batto simili anno sai dirmi dimmi spiegami parlami";
const ENGLISH: &str = "who what which when where why how is are was were the of a an did does do in to for with and tell me about explain can you";

fn words(question: &str, language: &str) -> String {
    let own = Language::of(language).and_then(super::tongue::of);
    let filler: Vec<&str> = own.map_or_else(|| if language == "it" { ITALIAN } else { ENGLISH }.split(' ').collect(), |own| own.skip.clone());
    let plain: String = question.chars().map(|c| if c.is_alphanumeric() || c == '-' { c } else { ' ' }).collect();
    let kept: Vec<&str> = plain.split_whitespace().filter(|word| !filler.iter().any(|known| *known == word.to_lowercase())).collect();
    if kept.is_empty() { plain.split_whitespace().collect::<Vec<_>>().join(" ") } else { kept.join(" ") }
}

fn untagged(text: &str) -> String {
    let (mut out, mut inside) = (String::with_capacity(text.len()), false);
    for c in text.chars() { match c { '<' => inside = true, '>' => inside = false, c if !inside => out.push(c), _ => {} } }
    let out = out.replace("&quot;", "\"").replace("&#039;", "'").replace("&#39;", "'").replace("&amp;", "&");
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// The beginning of the three pages that fit best, and the lines where the words were found.
async fn sources(question: &str, language: &str) -> Result<String, String> {
    let client = reqwest::Client::builder().timeout(Duration::from_secs(8))
        .user_agent(concat!("Aster/", env!("CARGO_PKG_VERSION"), " (https://github.com/LoZazaMastro)")).build().map_err(|error| error.to_string())?;
    let answer = client.get(format!("https://{language}.wikipedia.org/w/api.php"))
        .query(&[("format", "json"), ("formatversion", "2"), ("action", "query"), ("maxlag", "5"), ("generator", "search"), ("gsrlimit", "3"), ("gsrprop", "snippet"),
            ("prop", "extracts"), ("exintro", "1"), ("explaintext", "1"), ("exlimit", "3"), ("gsrsearch", &words(question, language))])
        .send().await.and_then(reqwest::Response::error_for_status).map_err(|error| error.without_url().to_string())?;
    let answer: Value = answer.json().await.map_err(|error| error.without_url().to_string())?;
    let mut pages: Vec<&Value> = answer["query"]["pages"].as_array().into_iter().flatten().collect();
    pages.sort_by_key(|page| page["index"].as_i64().unwrap_or(i64::MAX));
    Ok(pages.into_iter().map(|page| {
        let start: String = page["extract"].as_str().unwrap_or_default().split_whitespace().collect::<Vec<_>>().join(" ").chars().take(900).collect();
        format!("{}: {start} [...] {}", page["title"].as_str().unwrap_or_default(), untagged(page["snippet"].as_str().unwrap_or_default()))
    }).collect::<Vec<_>>().join("\n\n"))
}

/// The model's own way of saying that the pages do not tell.
fn does_not_know(answer: &str, language: &str) -> bool {
    let start = answer.trim_start().to_lowercase().replace('’', "'");
    start.is_empty() || ["non lo so", "non so", "non conosco", "i do not know", "i don't know"].iter().any(|none| start.starts_with(none))
        || Language::of(language).and_then(super::tongue::of).is_some_and(|own| own.unknown.iter().any(|none| start.starts_with(none)))
}

fn think(question: &str, language: &str, sources: &str, turn: u64) -> Result<Option<String>, String> {
    let _one = ONE.lock().unwrap_or_else(|state| state.into_inner());
    let folder = files::folder();
    let stopped = || TURN.load(Ordering::Acquire) != turn;
    if stopped() { return Ok(None); }
    let engine = Engine::open("the assistant's model", &folder.join("mind-engine").join("llama-server.exe"), |command, port| {
        command.arg("-m").arg(folder.join("mind").join("model.gguf"))
            .args(["-t", "4", "-c", "2048", "--cache-ram", "0", "-ctxcp", "0", "-ub", "256", "-np", "1", "--host", "127.0.0.1", "--port"]).arg(port.to_string())
            .args(["--no-webui", "--reasoning-budget", "0", "--offline"]);
    }, &stopped)?;
    let tongue = match language { "it" => "italiano", "fr" => "français", "de" => "Deutsch", "es" => "español", "pt" => "português do Brasil", _ => "English" };
    let body = json!({ "max_tokens": 90, "temperature": 0, "chat_template_kwargs": { "enable_thinking": false }, "messages": [
        { "role": "system", "content": format!("You are Aster, a voice assistant. Answer in {tongue}, in one or two short spoken sentences, without lists or symbols. Use only what the texts say. If the texts do not contain the answer, say only that you do not know.") },
        { "role": "user", "content": format!("{sources}\n\n---\n{question}") } ] }).to_string();
    let (send, answer) = mpsc::channel();
    std::thread::scope(|scope| {
        let mut engine = Some(engine);
        let door = engine.as_ref().map(Engine::door);
        scope.spawn(move || { let _ = send.send(door.map(|door| door.ask("POST /v1/chat/completions", &body, Duration::from_secs(40)))); });
        loop {
            match answer.recv_timeout(Duration::from_millis(100)) {
                Ok(answer) => {
                    drop(engine.take());
                    let answer: Value = serde_json::from_slice(&answer.ok_or("no model")??).map_err(|error| error.to_string())?;
                    let said = answer["choices"][0]["message"]["content"].as_str().unwrap_or_default().trim().to_owned();
                    return Ok((!does_not_know(&said, language)).then_some(said));
                }
                // Closing it ends the question too.
                Err(mpsc::RecvTimeoutError::Timeout) => if stopped() { drop(engine.take()); return Ok(None); },
                Err(mpsc::RecvTimeoutError::Disconnected) => return Err("no answer".into()),
            }
        }
    })
}

/// What Wikipedia says about it, in the assistant's words. None: it does not know.
#[tauri::command(async)]
pub async fn assistant_think(webview: Webview, question: String, language: String) -> Result<Option<String>, &'static str> {
    if !crate::eternal::aster_guards::ASTER_VOICE_ASSISTANT { return Err("Unavailable"); } // Core 4.1.0
    if webview.label() != "main" || Language::of(&language).is_none() || question.len() > 400 { return Err("Unavailable"); }
    if !files::ready("ai") { return Err("missing"); }
    let turn = TURN.fetch_add(1, Ordering::AcqRel) + 1;
    let failed = |why: String| { crate::log::warn(&format!("assistant: no answer: {why}")); "Unavailable" };
    let sources = sources(&question, &language).await.map_err(failed)?;
    if sources.is_empty() { return Ok(None); }
    tokio::task::spawn_blocking(move || think(&question, &language, &sources, turn)).await.map_err(|error| failed(error.to_string()))?.map_err(failed)
}

#[tauri::command]
pub fn assistant_think_stop() { TURN.fetch_add(1, Ordering::AcqRel); }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_question_keeps_only_what_can_be_searched() {
        assert_eq!(words("Chi ha dipinto la Gioconda?", "it"), "dipinto Gioconda");
        assert_eq!(words("Che cos'è?", "it"), "Che cos è");
        assert_eq!(untagged("<span class=\"x\">Dark</span> Souls &amp; co"), "Dark Souls & co");
        assert!(does_not_know("Non lo so.", "it") && !does_not_know("Leonardo da Vinci.", "it") && does_not_know("Ich weiß es nicht.", "de") && !does_not_know("Johannes Gutenberg.", "de"));
    }
}
