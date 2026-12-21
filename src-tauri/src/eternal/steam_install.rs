//! Core 1.3.0: a Steam download started from Core without Steam's own Install window on screen.
//!
//! Aster opens `steam://install/<appid>`, which brings Steam's Install window up over the TV. With
//! Gaming Mode › Steam › "Let Core run Steam updates" on (Steam's `.cef-enable-remote-debugging`
//! marker, eternal/steam_tools.rs), Core asks Steam's own install wizard through the same UI connection
//! Aster uses for updates (steam_update_client.rs): it opens the wizard for the game, keeps its window
//! out of sight, and presses on through the folder step with Steam's own choice of folder, as the
//! window's Install button does. Steps that are the player's to answer (a licence agreement, a CD key,
//! a password, a free licence, a sign-up) are never answered by Core: the window comes back on screen
//! for them. Once Steam lists the download, Aster's own follower (steam_install.rs) tracks it, so it
//! shows in Activities like any download.
//!
//! Core 2.1.0 (2.0.0 tour: "downloads now just say queued in Steam… seamless, high priority"). The wizard never
//! completed when Steam answered before it had signed in, or when one Continue left it on the folder step, and Core
//! called that "queued". Now: Core waits until Steam is signed in and knows the game (Steam's window comes forward if
//! it wants a sign-in), picks the folder before Continue, counts Complete as done, retries once, and then puts the
//! game at the front of Steam's queue and starts it. "Queued" is said only while Steam's own queue lists others
//! ahead of it. A wizard that still stalls is the player's: Steam's window comes to the front ("Answer in Steam").
//!
//! Core 2.2.0 (2.1.0 tour, his rule: "Steam should be in silent mode.it should almost never come forward and all of its
//! processes should work in the background"). Steam never comes forward unasked: a still-starting Steam reads "Starting
//! Steam…", not signed out; Core first asks Steam to queue the game with no window at all (`QueueAppUpdate`), and only
//! if Steam doesn't start it that way drives the wizard hidden, with no desktop or Start menu shortcut. Steam's windows
//! for the game are hidden the moment they show (steam_silent.rs, a window event hook). When a step is really the
//! player's (Steam's sign-in, a licence, a CD key) the row says "Steam needs you · A to open Steam", and Steam comes
//! forward only on that press (`open_for_player`).

use serde::Serialize;

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    /// started (Core follows it), needs_you (Steam's window is in front), off, unreachable (Steam didn't answer),
    /// failed, unsupported.
    pub state: &'static str,
    /// Steam's own words for a failure, when it gave any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

impl Outcome {
    fn of(state: &'static str) -> Self { Self { state, detail: None } }
}

/// Steam's own page, and nothing else, answers these expressions.
const PAGE_GUARD: &str = "(location.origin + location.pathname) === 'https://steamloopback.host/index.html' && document.title === 'SharedJSContext'";

/// Core 2.1.0: whether Steam is signed in and knows the game yet. Steam answers its UI connection a while before it
/// has signed in and loaded the library; a wizard opened then never completes (2.0.0 tour: "queued in Steam" for ever).
/// Each signal is null when this Steam doesn't have it, so an unknown shape never blocks the download.
///
/// Core 2.2.0 (2.1.0 tour): an empty `m_CurrentUser` is "still starting", never "signed out". Signed out only when Steam
/// itself says so: its login state is the welcome or credentials screen (ELoginState 1-3), or it has no saved account.
#[cfg_attr(not(windows), allow(dead_code))]
fn ready_expression(appid: u32) -> String {
    format!(
        "{PAGE_GUARD} && (async () => {{
            const app = globalThis.App, store = globalThis.appStore, user = globalThis.SteamClient?.User;
            let signed = null, login = null, saved = null;
            if (app && typeof app === 'object' && app.m_CurrentUser) signed = true;
            if (signed !== true && typeof user?.RegisterForLoginStateChange === 'function') {{
                let handle;
                try {{
                    handle = user.RegisterForLoginStateChange((_, state) => {{ login = Number(state); }});
                    const end = Date.now() + 1200;
                    while (login === null && Date.now() < end) await new Promise((done) => setTimeout(done, 100));
                }} catch {{}} finally {{ try {{ handle?.unregister?.(); }} catch {{}} }}
            }}
            if (signed !== true && typeof user?.GetLoginUsers === 'function') {{
                try {{ const users = await user.GetLoginUsers(); if (Array.isArray(users)) saved = users.length; }} catch {{}}
            }}
            if (signed !== true && login === 7) signed = true;
            if (signed !== true && ([1, 2, 3].includes(login) || saved === 0)) signed = false;
            let known = null;
            if (typeof store?.GetAppOverviewByAppID === 'function') {{ try {{ known = !!store.GetAppOverviewByAppID({appid}); }} catch {{ known = null; }} }}
            const wizard = typeof globalThis.SteamClient?.Installs?.OpenInstallWizard === 'function';
            return {{ signed, known, wizard, login, saved }};
        }})()"
    )
}

/// Core 2.2.0 (2.1.0 tour: "is there no way for it to all work with steam in the background?"): first, one call that
/// puts the game in Steam's download queue with no window at all (`Downloads.QueueAppUpdate`, which Steam's own
/// Downloads page uses). Counted only if Steam lists the game in its queue within 3 s; otherwise Core goes on to the
/// hidden wizard. Once listed it goes to the front of Steam's queue and starts unless another download is running.
#[cfg_attr(not(windows), allow(dead_code))]
fn queue_first_expression(appid: u32) -> String {
    format!(
        "{PAGE_GUARD} && (async () => {{
            const downloads = globalThis.SteamClient?.Downloads;
            if (typeof downloads?.QueueAppUpdate !== 'function' || typeof downloads?.RegisterForDownloadItems !== 'function') return {{ state: 'unsupported' }};
            let queue = null;
            const items = downloads.RegisterForDownloadItems((_, lists) => {{
                const device = (Array.isArray(lists) ? lists : []).find((list) => String(list?.remote_client_id) === '0');
                queue = Array.isArray(device?.item_data) ? device.item_data : [];
            }});
            const pause = (ms) => new Promise((done) => setTimeout(done, ms));
            const until = async (test, ms) => {{
                const end = Date.now() + ms;
                while (Date.now() < end) {{ if (test()) return true; await pause(150); }}
                return test();
            }};
            const mine = () => (queue ?? []).find((entry) => entry?.appid === {appid});
            const running = (entry) => entry?.active === true && entry?.paused !== true;
            try {{
                await until(() => queue !== null, 2000);
                const before = !!mine();
                try {{ await downloads.QueueAppUpdate({appid}, '0'); }} catch (error) {{ return {{ state: 'declined', detail: String(error?.message || error || '') }}; }}
                if (!(await until(() => !!mine(), 3000))) return {{ state: 'declined', before }};
                try {{ if (typeof downloads.SetQueueIndex === 'function') await downloads.SetQueueIndex({appid}, 0, '0'); }} catch {{}}
                if (!queue.some((entry) => entry?.appid !== {appid} && running(entry)) && typeof downloads.ResumeAppUpdate === 'function') {{
                    try {{ await downloads.ResumeAppUpdate({appid}, '0'); }} catch {{}}
                }}
                await until(() => running(mine()), 3000);
                const me = mine(), at = Number(me?.queue_index);
                const ahead = !me || running(me) ? 0 : queue.filter((entry) => entry?.appid !== {appid} && (running(entry)
                    || (entry?.active !== true && Number(entry?.queue_index) >= 0 && at >= 0 && Number(entry.queue_index) < at))).length;
                return {{ state: 'started', listed: true, ahead, active: running(me), before }};
            }} finally {{
                try {{ items?.unregister?.(); }} catch {{}}
            }}
        }})()"
    )
}

/// Steam's install wizard, in its SharedJSContext. EInstallMgrState as Steam's client defines it:
/// 1 setup, 2 waiting for a licence, 3 free licence, 4 CD key, 5 waiting for app info, 6 password, 7 folder (ShowConfig),
/// 8 licence agreements, 9 creating the app, 10 reading media, 11 change media, 12 legacy CD keys, 13 sign-up,
/// 14 complete, 15 failed, 16 cancelled.
///
/// Core 2.1.0 (2.0.0 tour, "seamless"): the folder step gets Steam's own folder (or its default library) before
/// Continue, pressed again if Steam didn't move on; Complete counts as done; while Steam is still working (1, 2, 5,
/// 9, 10) the wizard gets up to 45 s. Once Steam lists the download it goes to the front of Steam's queue and starts
/// unless another download is running, which Steam's own queue then shows ahead of it ("2nd in line").
#[cfg_attr(not(windows), allow(dead_code))]
fn install_expression(appid: u32) -> String {
    format!(
        "{PAGE_GUARD} && (async () => {{
            const installs = globalThis.SteamClient?.Installs;
            const downloads = globalThis.SteamClient?.Downloads;
            if (['OpenInstallWizard', 'RegisterForShowInstallWizard', 'ContinueInstall'].some((name) => typeof installs?.[name] !== 'function')
                || typeof downloads?.RegisterForDownloadItems !== 'function') return {{ state: 'unsupported' }};
            let info, queue = [];
            const wizard = installs.RegisterForShowInstallWizard((value) => {{ info = value; }});
            const items = downloads.RegisterForDownloadItems((_, lists) => {{
                const device = (Array.isArray(lists) ? lists : []).find((list) => String(list?.remote_client_id) === '0');
                queue = Array.isArray(device?.item_data) ? device.item_data : [];
            }});
            const pause = (ms) => new Promise((done) => setTimeout(done, ms));
            const until = async (test, ms) => {{
                const end = Date.now() + ms;
                while (Date.now() < end) {{ if (test()) return true; await pause(150); }}
                return test();
            }};
            const mine = () => queue.find((entry) => entry?.appid === {appid});
            const running = (entry) => entry?.active === true && entry?.paused !== true;
            const ahead = () => {{
                const me = mine();
                if (!me || running(me)) return 0;
                const at = Number(me.queue_index);
                return queue.filter((entry) => entry?.appid !== {appid} && (running(entry)
                    || (entry?.active !== true && Number(entry?.queue_index) >= 0 && at >= 0 && Number(entry.queue_index) < at))).length;
            }};
            const folderOf = (value) => {{
                for (const key of ['iInstallFolder', 'nInstallFolder']) {{ const n = Number(value?.[key]); if (Number.isInteger(n) && n >= 0) return n; }}
                return -1;
            }};
            const defaultFolder = async () => {{
                try {{
                    const folders = await globalThis.SteamClient?.InstallFolder?.GetInstallFolders?.();
                    const list = Array.isArray(folders) ? folders : [];
                    const chosen = list.find((folder) => folder?.bIsDefaultFolder) ?? list[0];
                    const n = Number(chosen?.nFolderIndex);
                    return Number.isInteger(n) && n >= 0 ? n : 0;
                }} catch {{ return 0; }}
            }};
            const refresh = async () => {{
                if (typeof installs.GetInstallManagerInfo !== 'function') return;
                try {{ const now = await installs.GetInstallManagerInfo(); if (now && typeof now === 'object') info = now; }} catch {{}}
            }};
            // Core 2.2.0: no desktop or Start menu shortcut (his photo: both boxes ticked). Steam's own setter, whatever
            // this Steam calls it (SetCreateShortcuts today); the names found are reported for the log.
            const shortcutSetters = Object.keys(installs).filter((name) => /^set.*shortcut/i.test(name) && typeof installs[name] === 'function');
            const noShortcuts = async () => {{ for (const name of shortcutSetters) {{ try {{ await installs[name](false, false); }} catch {{}} }} }};
            const cancel = async () => {{ try {{ if (typeof installs.CancelInstall === 'function') await installs.CancelInstall(); }} catch {{}} }};
            try {{
                await installs.OpenInstallWizard([{appid}]);
                await noShortcuts();
                let presses = 0, pressed = 0, complete = false, step = -1;
                const hard = Date.now() + 45000;
                let end = Date.now() + 20000;
                while (Date.now() < end) {{
                    if (mine()) break;
                    await refresh();
                    step = Number(info?.eInstallState);
                    if ([3, 4, 6, 8, 11, 12, 13].includes(step)) return {{ state: 'needs_you', step, shortcuts: shortcutSetters }};
                    if (step === 15) {{ const detail = String(info?.errorDetail || ''); await cancel(); return {{ state: 'failed', step, detail }}; }}
                    if (step === 16) return {{ state: 'failed', step, detail: '' }};
                    if (step === 14) {{ complete = true; break; }}
                    if ([1, 2, 5, 9, 10].includes(step)) end = Math.max(end, Math.min(hard, Date.now() + 5000));
                    if (step === 7 && presses < 3 && Date.now() - pressed > 1500) {{
                        presses += 1; pressed = Date.now();
                        const folder = folderOf(info) >= 0 ? folderOf(info) : await defaultFolder();
                        if (typeof installs.SetInstallFolder === 'function') {{ try {{ await installs.SetInstallFolder(folder); }} catch {{}} }}
                        await noShortcuts();
                        await installs.ContinueInstall();
                        end = Math.max(end, Math.min(hard, Date.now() + 8000));
                    }}
                    await pause(150);
                }}
                if (!mine() && !complete) return {{ state: 'slow', step, presses, shortcuts: shortcutSetters }};
                // Steam lists the download a moment after Complete.
                await until(() => !!mine(), 6000);
                if (!mine()) return {{ state: 'started', listed: false, ahead: 0, step, shortcuts: shortcutSetters }};
                try {{ if (typeof downloads.SetQueueIndex === 'function') await downloads.SetQueueIndex({appid}, 0, '0'); }} catch {{}}
                if (!queue.some((entry) => entry?.appid !== {appid} && running(entry)) && typeof downloads.ResumeAppUpdate === 'function') {{
                    try {{ await downloads.ResumeAppUpdate({appid}, '0'); }} catch {{}}
                }}
                await until(() => running(mine()) || ahead() > 0, 4000);
                return {{ state: 'started', listed: true, ahead: ahead(), active: running(mine()), step, shortcuts: shortcutSetters }};
            }} finally {{
                try {{ wizard?.unregister?.(); items?.unregister?.(); }} catch {{}}
            }}
        }})()"
    )
}

/// Core 2.1.0: where the download stands in Steam's own Downloads list: listed, running, paused, and how many are
/// ahead of it. Reads only.
#[cfg_attr(not(windows), allow(dead_code))]
fn queue_expression(appid: u32) -> String {
    format!(
        "{PAGE_GUARD} && (async () => {{
            const downloads = globalThis.SteamClient?.Downloads;
            if (typeof downloads?.RegisterForDownloadItems !== 'function') return null;
            let queue;
            const items = downloads.RegisterForDownloadItems((_, lists) => {{
                const device = (Array.isArray(lists) ? lists : []).find((list) => String(list?.remote_client_id) === '0');
                queue = Array.isArray(device?.item_data) ? device.item_data : [];
            }});
            try {{
                const end = Date.now() + 2000;
                while (!queue && Date.now() < end) await new Promise((done) => setTimeout(done, 100));
                if (!queue) return null;
                const running = (entry) => entry?.active === true && entry?.paused !== true;
                const me = queue.find((entry) => entry?.appid === {appid});
                if (!me) return {{ listed: false, active: false, paused: false, ahead: 0 }};
                const at = Number(me.queue_index);
                const ahead = running(me) ? 0 : queue.filter((entry) => entry?.appid !== {appid} && (running(entry)
                    || (entry?.active !== true && Number(entry?.queue_index) >= 0 && at >= 0 && Number(entry.queue_index) < at))).length;
                return {{ listed: true, active: running(me), paused: me.paused === true, ahead }};
            }} finally {{
                try {{ items?.unregister?.(); }} catch {{}}
            }}
        }})()"
    )
}

/// Core 2.2.0: what a download that waits on the player waits for, so A on "Steam needs you" opens the right thing.
#[derive(Clone, Copy, PartialEq, Debug)]
#[cfg_attr(not(windows), allow(dead_code))]
enum Needs { SignIn, Wizard }
static NEEDS: std::sync::Mutex<Vec<(u32, Needs)>> = std::sync::Mutex::new(Vec::new());

#[cfg_attr(not(windows), allow(dead_code))]
fn set_needs(appid: u32, needs: Option<Needs>) {
    if let Ok(mut list) = NEEDS.lock() {
        list.retain(|(id, _)| *id != appid);
        if let Some(needs) = needs { list.push((appid, needs)); }
    }
}

fn needs_of(appid: u32) -> Option<Needs> {
    NEEDS.lock().ok().and_then(|list| list.iter().find(|(id, _)| *id == appid).map(|(_, needs)| *needs))
}

#[cfg(windows)]
fn manifest_started(appid: u32) -> bool {
    crate::library::steam::manifest_path(appid).as_deref().and_then(crate::library::steam::read_manifest)
        .is_some_and(|manifest| manifest.transfer_phase().is_some())
}

#[cfg(windows)]
fn manifest_installed(appid: u32) -> bool {
    crate::library::steam::manifest_path(appid).as_deref().and_then(crate::library::steam::read_manifest)
        .is_some_and(|manifest| manifest.installed())
}

/// Core 2.0.0: Steam is making room on the disk for the game (its manifest's preallocating bit).
#[cfg(windows)]
fn manifest_preallocating(appid: u32) -> bool {
    const PREALLOCATING: u32 = 524_288;
    crate::library::steam::manifest_path(appid).as_deref().and_then(crate::library::steam::read_manifest)
        .is_some_and(|manifest| manifest.flags & PREALLOCATING != 0)
}

/// Core 2.0.0: one step of a Steam download Core started, for the Library's row and the game page
/// (`core-steam-install`). 2.1.0: steam (Steam is starting), starting, disk, needs_you (2.2.0: Steam waits on the
/// player, hidden until A), queued (only when Steam's own queue has others ahead: `ahead`), running (Steam is on it: Core's words
/// give way to its progress), started (Aster's follower has it), and the endings off, unreachable (Steam didn't
/// answer), unsupported, failed and gave_up.
#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    pub id: String,
    pub phase: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ahead: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

fn say(app: &tauri::AppHandle, id: &str, phase: &'static str, ahead: Option<u32>, detail: Option<String>) {
    use tauri::Emitter;
    let _ = app.emit("core-steam-install", Step { id: id.to_owned(), phase, ahead, detail });
}

/// Core 2.1.0: one start per game at a time (a second press, or Retry while the first is still at work, does nothing).
static STARTING: std::sync::Mutex<Vec<u32>> = std::sync::Mutex::new(Vec::new());
/// Games whose place in Steam's queue Core is watching (one watcher each).
#[cfg_attr(not(windows), allow(dead_code))]
static WATCHED: std::sync::Mutex<Vec<u32>> = std::sync::Mutex::new(Vec::new());

struct Claim(u32, &'static std::sync::Mutex<Vec<u32>>);
impl Claim {
    fn take(appid: u32, list: &'static std::sync::Mutex<Vec<u32>>) -> Option<Self> {
        let mut held = list.lock().ok()?;
        if held.contains(&appid) { return None; }
        held.push(appid);
        Some(Self(appid, list))
    }
}
impl Drop for Claim {
    fn drop(&mut self) { if let Ok(mut held) = self.1.lock() { held.retain(|n| *n != self.0); } }
}

/// Core 2.0.0 ("Waiting for Steam is unacceptable", 1.4.0 tour): starts the download in its own task and returns at
/// once. The row stays in the Library and follows each step as Core's own words (`core-steam-install`).
pub fn begin(app: &tauri::AppHandle, id: &str, name: &str) -> &'static str {
    let Some(appid) = id.strip_prefix("steam:").and_then(|n| n.parse::<u32>().ok()).filter(|n| *n > 0) else { return "failed" };
    if !super::steam_tools::state().remote_control { return "off"; }
    let Some(claim) = Claim::take(appid, &STARTING) else { return "accepted" };
    let (app, id, name) = (app.clone(), id.to_owned(), name.to_owned());
    tauri::async_runtime::spawn(async move {
        let _claim = claim;
        say(&app, &id, "starting", None, None);
        let outcome = install_with(&app, &id, &name, true).await;
        // started, queued and needs_you report their own steps as they go; the rest end the row.
        if !matches!(outcome.state, "started" | "queued" | "needs_you") {
            say(&app, &id, outcome.state, None, outcome.detail.clone());
        }
    });
    "accepted"
}

/// Starts the download of a Steam game that isn't installed, out of sight. Never opens Steam's window
/// unless a step is the player's own.
#[cfg(windows)]
pub async fn install(app: &tauri::AppHandle, id: &str, name: &str) -> Outcome { install_with(app, id, name, false).await }

/// What Steam answered to one of Core's questions, within `limit`; None when it didn't (no connection, no answer).
#[cfg(windows)]
async fn ask(expression: &str, limit: std::time::Duration) -> Option<serde_json::Value> {
    let owner = crate::steam_update_client::owner_or_start().await.ok()?;
    let ask = async {
        let socket = crate::steam_update_client::connect(owner).await?;
        crate::steam_update_client::evaluate_value(socket, expression).await
    };
    tokio::time::timeout(limit, ask).await.ok().flatten()
}

/// Core 2.1.0: Steam's state of readiness. Some(true) ready, Some(false) waiting on the player (signed out), None not
/// yet (or no answer). Core 2.2.0: Some(false) only when Steam itself says it is signed out (ready_expression).
#[cfg(windows)]
async fn ready(appid: u32) -> Option<bool> {
    let answer = ask(&ready_expression(appid), std::time::Duration::from_secs(5)).await?;
    if answer["wizard"].as_bool() != Some(true) { return None; }
    match (answer["signed"].as_bool(), answer["known"].as_bool()) {
        (Some(false), _) => {
            crate::log::info(&format!("steam install steam:{appid}: Steam says it is signed out (login state {}, saved accounts {})",
                answer["login"].as_i64().unwrap_or(-1), answer["saved"].as_i64().unwrap_or(-1)));
            Some(false)
        }
        (Some(true), Some(true)) | (Some(true), None) => Some(true),
        // A Steam without these signals (no current user, no login state) that knows the game: as 2.1.0 did, ready.
        (None, Some(true)) if answer["login"].is_null() => Some(true),
        _ => None,
    }
}

/// Core 2.2.0: A on "Steam needs you". Steam comes forward only now, for this press: the windows Core kept out of
/// sight for this download, else Steam's own page for what it waits on (its sign-in, or the game's install).
/// Answers "shown", "opened" or "failed".
pub fn open_for_player(id: &str) -> &'static str {
    let Some(appid) = id.strip_prefix("steam:").and_then(|n| n.parse::<u32>().ok()).filter(|n| *n > 0) else { return "failed" };
    let shown = super::steam_silent::bring_back(appid);
    crate::log::info(&format!("steam install {id}: the player asked for Steam ({shown} window(s) brought back)"));
    if shown > 0 { return "shown"; }
    let target = match needs_of(appid) {
        Some(Needs::SignIn) | None => "steam://open/main".to_owned(),
        Some(Needs::Wizard) => format!("steam://install/{appid}"),
    };
    match crate::launcher::open_external(&target) {
        Ok(()) => "opened",
        Err(error) => { crate::log::warn(&format!("steam install {id}: couldn't open Steam: {error}")); "failed" }
    }
}

#[cfg(windows)]
async fn install_with(app: &tauri::AppHandle, id: &str, name: &str, steps: bool) -> Outcome {
    use std::time::{Duration, Instant};
    let step = |phase: &'static str, ahead: Option<u32>| if steps { say(app, id, phase, ahead, None) };
    let Some(appid) = id.strip_prefix("steam:").and_then(|n| n.parse::<u32>().ok()).filter(|n| *n > 0) else {
        return Outcome { state: "failed", detail: Some("Not a Steam game".into()) };
    };
    if !super::steam_tools::state().remote_control { return Outcome::of("off"); }
    set_needs(appid, None);
    // Already on its way (a press while Steam lists it, or Steam started it by itself): follow it.
    if manifest_started(appid) {
        return hand_over(app, id, appid, steps).await;
    }
    // Core 2.2.0: from here on Steam's windows for this game (and its sign-in) are kept out of sight the moment they
    // show (a window event, not a poll), until Core hands the download on or the player asks for Steam.
    let watch = super::steam_silent::watch_install(appid, name);
    // Steam closed: started in the background (-silent), as for updates ("Starting Steam…").
    let was_closed = !crate::steam_update_client::available();
    if was_closed { step("steam", None); }
    if crate::steam_update_client::owner_or_start().await.is_err() { return Outcome::of("unreachable"); }

    // Signed in and ready, not just running: the wizard opened earlier never completes. Starting is not signed out:
    // the row says "Starting Steam…" until Steam is ready, and "Steam needs you" only when Steam says it's signed out.
    let mut asked_player = false;
    let mut said_starting = was_closed;
    let started_wait = Instant::now();
    loop {
        match ready(appid).await {
            Some(true) => break,
            Some(false) => {
                if !asked_player {
                    asked_player = true;
                    set_needs(appid, Some(Needs::SignIn));
                    step("needs_you", None);
                    crate::log::info(&format!("steam install {id}: Steam needs its sign-in; waiting (Steam stays hidden until A)"));
                }
                if started_wait.elapsed() > Duration::from_secs(10 * 60) { return Outcome::of("unreachable"); }
            }
            None => {
                if !said_starting { said_starting = true; step("steam", None); }
                if !asked_player && started_wait.elapsed() > Duration::from_secs(45) {
                    crate::log::info(&format!("steam install {id}: Steam didn't say it was ready in 45 s; asking anyway"));
                    break;
                }
                if started_wait.elapsed() > Duration::from_secs(if asked_player { 10 * 60 } else { 5 * 60 }) { return Outcome::of("unreachable"); }
            }
        }
        tokio::time::sleep(Duration::from_millis(1500)).await;
    }
    set_needs(appid, None);
    if asked_player || said_starting { step("starting", None); }

    // First: one call that queues the download with no window at all. Kept only if Steam really starts it.
    if let Some(quiet) = ask(&queue_first_expression(appid), Duration::from_secs(15)).await {
        let state = quiet["state"].as_str().unwrap_or("unreachable");
        crate::log::info(&format!("steam install {id}: queue with no window: {state}"));
        if state == "started" {
            let ahead = quiet["ahead"].as_u64().map(|n| n as u32).filter(|n| *n > 0);
            if wait_for_record(appid, Duration::from_secs(20)).await {
                drop(watch);
                crate::log::info(&format!("steam install {id}: started with no Steam window"));
                if ahead.is_some() { step("queued", ahead); }
                return hand_over(app, id, appid, steps).await;
            }
            // Listed but Steam never made the game's record: taken back out, and on through the hidden wizard.
            let back = super::steam_dlc::dequeue(appid).await;
            crate::log::info(&format!("steam install {id}: queued but never started; taken back out ({back}), using the wizard"));
        }
    }

    // The wizard, out of sight; once more if Steam didn't answer or stalled.
    let mut answer = None;
    for attempt in 1..=2 {
        answer = ask(&install_expression(appid), Duration::from_secs(60)).await;
        let state = answer.as_ref().and_then(|value| value["state"].as_str()).unwrap_or("unreachable");
        let shortcuts = answer.as_ref().and_then(|value| value["shortcuts"].as_array())
            .map(|names| names.iter().filter_map(|name| name.as_str()).collect::<Vec<_>>().join(", ")).unwrap_or_default();
        crate::log::info(&format!("steam install {id}: wizard {state} (step {}, try {attempt}; shortcut switches: {})",
            answer.as_ref().and_then(|value| value["step"].as_i64()).unwrap_or(-1), if shortcuts.is_empty() { "none found" } else { &shortcuts }));
        if !matches!(state, "slow" | "unreachable") || manifest_started(appid) { break; }
        if attempt == 1 { tokio::time::sleep(Duration::from_secs(2)).await; }
    }
    let state = answer.as_ref().and_then(|value| value["state"].as_str()).unwrap_or("unreachable");
    let outcome = match state {
        _ if manifest_started(appid) => { drop(watch); hand_over(app, id, appid, steps).await }
        "started" => {
            drop(watch);
            let ahead = answer.as_ref().and_then(|value| value["ahead"].as_u64()).map(|n| n as u32).filter(|n| *n > 0);
            if ahead.is_some() { step("queued", ahead); }
            hand_over(app, id, appid, steps).await
        }
        // A step that is the player's (a licence, a CD key), or a wizard that stalled twice: Steam stays hidden, the
        // row says "Steam needs you · A to open Steam", and Core follows once Steam lists it. Never "queued".
        "needs_you" | "slow" => {
            // Steam's windows for it stay out of sight until the player presses A or Core stops following it.
            std::mem::forget(watch);
            set_needs(appid, Some(Needs::Wizard));
            step("needs_you", None);
            follow_when_listed(app.clone(), id.to_owned(), appid, Duration::from_secs(10 * 60), steps);
            Outcome::of("needs_you")
        }
        "failed" => {
            drop(watch);
            let detail = answer.as_ref().and_then(|value| value["detail"].as_str()).map(str::trim).filter(|text| !text.is_empty())
                .map(|text| text.chars().take(200).collect());
            Outcome { state: "failed", detail }
        }
        "unsupported" => { drop(watch); Outcome::of("unsupported") }
        // No answer twice: Steam didn't answer (the row says so, with Retry).
        _ => { drop(watch); Outcome::of("unreachable") }
    };
    crate::log::info(&format!("steam install {id}: {}", outcome.state));
    outcome
}

/// Core 2.2.0: whether Steam writes the game's record within `limit` (it has really taken the download).
#[cfg(windows)]
async fn wait_for_record(appid: u32, limit: std::time::Duration) -> bool {
    let end = std::time::Instant::now() + limit;
    while std::time::Instant::now() < end {
        if manifest_started(appid) || manifest_preallocating(appid) || manifest_installed(appid) { return true; }
        tokio::time::sleep(std::time::Duration::from_millis(250)).await;
    }
    false
}

/// Core 2.1.0: Steam took the download. Waits for its record (Steam writes it as it creates the app), hands the row to
/// Aster's follower, which reads Steam's Downloads page every 2 s, and watches Steam's queue for the row's place in
/// line.
#[cfg(windows)]
async fn hand_over(app: &tauri::AppHandle, id: &str, appid: u32, steps: bool) -> Outcome {
    use std::time::Duration;
    let mut disk = false;
    for _ in 0..120 {
        if manifest_started(appid) { break; }
        if steps && !disk && manifest_preallocating(appid) { disk = true; say(app, id, "disk", None, None); }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    if !manifest_started(appid) {
        // Listed but not written yet: followed as soon as it is.
        follow_when_listed(app.clone(), id.to_owned(), appid, Duration::from_secs(30 * 60), steps);
        return Outcome::of("started");
    }
    match crate::steam_install::start(app, id, false) {
        Ok(()) => {
            if steps { say(app, id, "started", None, None); }
            watch_queue(app.clone(), id.to_owned(), appid, steps);
        }
        Err(error) => crate::log::warn(&format!("steam install {id}: couldn't follow the download: {error}")),
    }
    Outcome::of("started")
}

/// Follows a download once Steam lists it (after the player's own step, or a slow write). 2.0.0: with `steps`, says
/// "disk" and "started" as they happen. 2.1.0: "gave_up" only when Steam never took it, and Steam's queue is read for
/// the row's place in line meanwhile.
#[cfg(windows)]
fn follow_when_listed(app: tauri::AppHandle, id: String, appid: u32, limit: std::time::Duration, steps: bool) {
    tauri::async_runtime::spawn(async move {
        let end = std::time::Instant::now() + limit;
        let mut disk = false;
        let mut said: Option<Option<u32>> = None;
        let mut checks = 0u32;
        while std::time::Instant::now() < end {
            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            if steps && !disk && manifest_preallocating(appid) { disk = true; say(&app, &id, "disk", None, None); }
            if manifest_started(appid) {
                super::steam_silent::release(appid);
                set_needs(appid, None);
                match crate::steam_install::start(&app, &id, false) {
                    Ok(()) => {
                        if steps { say(&app, &id, "started", None, None); }
                        watch_queue(app.clone(), id.clone(), appid, steps);
                    }
                    Err(error) => crate::log::warn(&format!("steam install {id}: couldn't follow the download: {error}")),
                }
                return;
            }
            if manifest_installed(appid) { super::steam_silent::release(appid); set_needs(appid, None); return; }
            // Every 6 s, where Steam's queue has it: "queued" only when Steam itself lists others ahead.
            checks += 1;
            if steps && checks % 3 == 0 {
                // Once Steam lists it, the row leaves "Answer in Steam": queued with its place, or Steam's own progress.
                if let Some(place) = ask(&queue_expression(appid), std::time::Duration::from_secs(4)).await.filter(|place| place["listed"].as_bool() == Some(true)) {
                    let ahead = place["ahead"].as_u64().map(|n| n as u32).filter(|n| *n > 0);
                    if said != Some(ahead) {
                        say(&app, &id, if ahead.is_some() { "queued" } else { "running" }, ahead, None);
                        said = Some(ahead);
                    }
                }
            }
        }
        super::steam_silent::release(appid);
        set_needs(appid, None);
        if steps { say(&app, &id, "gave_up", None, None); }
    });
}

/// Core 2.1.0: while Aster's follower shows the download, Core reads Steam's own queue every few seconds so the row
/// says "Queued in Steam · 2nd in line" only while Steam lists others ahead of it, and Steam's progress otherwise.
/// Stops once the game is installed, or Steam no longer lists it.
#[cfg(windows)]
fn watch_queue(app: tauri::AppHandle, id: String, appid: u32, steps: bool) {
    if !steps { return; }
    let Some(claim) = Claim::take(appid, &WATCHED) else { return };
    tauri::async_runtime::spawn(async move {
        let _claim = claim;
        let end = std::time::Instant::now() + std::time::Duration::from_secs(12 * 60 * 60);
        let mut said: Option<Option<u32>> = None;
        let mut missing = 0;
        while std::time::Instant::now() < end {
            tokio::time::sleep(std::time::Duration::from_secs(3)).await;
            if manifest_installed(appid) { break; }
            let Some(place) = ask(&queue_expression(appid), std::time::Duration::from_secs(4)).await else { continue };
            if place["listed"].as_bool() != Some(true) {
                missing += 1;
                if missing >= 5 && !manifest_started(appid) { break; }
                continue;
            }
            missing = 0;
            let ahead = place["ahead"].as_u64().map(|n| n as u32).filter(|n| *n > 0);
            // The first read always speaks, so a "queued" said before the hand-over is put right.
            if said != Some(ahead) {
                say(&app, &id, if ahead.is_some() { "queued" } else { "running" }, ahead, None);
                said = Some(ahead);
            }
        }
        if matches!(said, Some(Some(_))) { say(&app, &id, "running", None, None); }
    });
}

#[cfg(not(windows))]
pub async fn install(_app: &tauri::AppHandle, _id: &str, _name: &str) -> Outcome { Outcome::of("unreachable") }

#[cfg(not(windows))]
async fn install_with(_app: &tauri::AppHandle, _id: &str, _name: &str, _steps: bool) -> Outcome { Outcome::of("unreachable") }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_wizard_is_asked_only_on_steams_own_page_and_never_answers_the_players_steps() {
        for text in [install_expression(570), ready_expression(570), queue_expression(570), queue_first_expression(570)] {
            assert!(text.starts_with(PAGE_GUARD));
        }
        let text = install_expression(570);
        assert!(text.contains("OpenInstallWizard([570])"));
        assert!(text.contains("[3, 4, 6, 8, 11, 12, 13].includes(step)"));
        // Continue only on the folder step, at most three times.
        assert_eq!(text.matches("ContinueInstall()").count(), 1);
        assert!(text.contains("step === 7 && presses < 3"));
        assert!(text.contains("SetQueueIndex(570, 0, '0')"));
        // 2.2.0: no desktop or Start menu shortcut, and a failed wizard is closed, never shown.
        assert!(text.contains("installs[name](false, false)"));
        assert!(text.contains("CancelInstall()"));
    }

    #[test]
    fn a_starting_steam_is_not_signed_out() {
        let text = ready_expression(570);
        // Signed out only on Steam's own word: its login screen, or no saved account.
        assert!(text.contains("[1, 2, 3].includes(login) || saved === 0"));
        assert!(!text.contains("'m_CurrentUser' in app) signed = false"));
    }

    #[test]
    fn the_quiet_queue_counts_only_when_steam_lists_the_game() {
        let text = queue_first_expression(570);
        assert!(text.contains("QueueAppUpdate(570, '0')"));
        assert!(text.contains("state: 'declined'"));
        assert!(!text.contains("OpenInstallWizard"));
    }

    #[test]
    fn one_start_per_game() {
        let first = Claim::take(u32::MAX, &STARTING).unwrap();
        assert!(Claim::take(u32::MAX, &STARTING).is_none());
        drop(first);
        assert!(Claim::take(u32::MAX, &STARTING).is_some());
    }
}
