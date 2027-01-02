//! Core 4.1.0 (review of 4.0.1, item 3: "The Steam Controller doesn't work in most emulators"): one list of players for every
//! emulator, and everything a launch needs so that player 1 really is the controller in his hands.
//!
//! Every emulator's controller setup asks `guide::connected_pads()` who is there. During a launch's setup that question is
//! answered from here (`players`, for this thread only): Core's own stand-in Xbox pad first when the controller in his hands
//! plays through it, no pad that is hidden from the game, and the others after it. So each emulator names the stand-in the way
//! it names pads (by name, by SDL's id, by Xbox slot, or by its place), never "whichever comes first".
//!
//! Three things happen in this order, before the emulator's settings are written (`before`, from launcher.rs):
//! 1. Core Control takes the game's controllers and plugs the stand-in in (control/mod.rs `prepare`).
//! 2. Core waits until Windows lists it, four seconds at most; if it never comes, he is told and the game starts anyway.
//! 3. The list is kept for the settings, and the emulator gets SDL's own "leave these alone" settings in its environment, for
//!    that launch only: the empty Wii Remote slots of his DolphinBar, and the real Steam Controller when a stand-in plays for it.
//!    Dolphin gets none of it: it uses real Wii Remotes on purpose.

use crate::guide::ConnectedPad;
use std::cell::RefCell;
use std::path::Path;
#[cfg(windows)]
use std::time::{Duration, Instant};

/// Wii Remotes (and the DolphinBar's four slots, which Windows lists whether a remote is on or not).
const WII: [(u16, u16); 2] = [(0x057e, 0x0306), (0x057e, 0x0330)];
/// Every Steam Controller, and Steam's own stand-in Xbox pad for one.
const STEAM: [(u16, u16); 9] = [(0x28de, 0x1302), (0x28de, 0x1303), (0x28de, 0x1304), (0x28de, 0x1305),
    (0x28de, 0x1102), (0x28de, 0x1105), (0x28de, 0x1106), (0x28de, 0x1142), (0x28de, 0x11ff)];
/// How long a launch waits for Windows to list the stand-in.
#[cfg(windows)]
const STAND_IN_WAIT: Duration = Duration::from_secs(4);

thread_local! { static PLAYERS: RefCell<Option<Vec<ConnectedPad>>> = const { RefCell::new(None) }; }

/// The players of the launch being set up on this thread, player 1 first; None when none is.
pub(crate) fn players() -> Option<Vec<ConnectedPad>> { PLAYERS.with(|players| players.borrow().clone()) }
fn set_players(list: Option<Vec<ConnectedPad>>) { PLAYERS.with(|players| *players.borrow_mut() = list); }

thread_local! { static STEAM_LEADS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) }; }
/// Player 1 of the launch being set up is Core's stand-in for a Steam Controller (its motion can come along: steam_motion.rs).
pub(crate) fn steam_leads() -> bool { STEAM_LEADS.with(std::cell::Cell::get) }

/// The USB ids inside an SDL id (vendor at bytes 4 and 5, product at 8 and 9).
pub(crate) fn ids_of(pad: &ConnectedPad) -> (u16, u16) {
    pad.guid.map_or((0, 0), |guid| (u16::from_le_bytes([guid[4], guid[5]]), u16::from_le_bytes([guid[8], guid[9]])))
}

/// Pure: who plays, in order. `own`: Core's stand-in pads (SDL ids), in the order they were plugged in. `away`: this real pad
/// doesn't reach the emulator (a stand-in plays for it, or it is hidden). `hands`: the SDL id of the pad he used last. The
/// stand-in leads, unless the pad in his hands reaches the emulator itself: then that one is player 1 and the stand-in waits.
pub(crate) fn arranged(pads: Vec<ConnectedPad>, own: &[u32], away: impl Fn(&ConnectedPad) -> bool, hands: Option<[u8; 16]>) -> Vec<ConnectedPad> {
    let mut real: Vec<ConnectedPad> = Vec::new();
    let mut stand_ins: Vec<ConnectedPad> = Vec::new();
    for pad in pads {
        if own.contains(&pad.sdl_id) { stand_ins.push(pad); } else if !WII.contains(&ids_of(&pad)) && !away(&pad) { real.push(pad); }
    }
    stand_ins.sort_by_key(|pad| own.iter().position(|id| *id == pad.sdl_id));
    let held = hands.and_then(|hands| real.iter().position(|pad| pad.guid == Some(hands)));
    match held {
        Some(at) => { let lead = real.remove(at); std::iter::once(lead).chain(stand_ins).chain(real).collect() }
        None => stand_ins.into_iter().chain(real).collect(),
    }
}

/// Pure: the place each of these pads has in an SDL list of its own (0 first), for emulators that count: SDL lists the pads it
/// reads itself first, then the Xbox slots in order, then the rest (SDL_windowsjoystick.c).
pub(crate) fn places(pads: &[ConnectedPad]) -> Vec<usize> {
    let rank = |pad: &ConnectedPad| match (pad.guid.map(|guid| guid[14]), pad.xinput_slot) {
        (_, Some(slot)) => (1, slot),
        (Some(b'h'), None) => (0, 0),
        _ => (2, 0),
    };
    let mut order: Vec<usize> = (0..pads.len()).collect();
    order.sort_by_key(|at| (rank(&pads[*at]), pads[*at].sdl_id));
    (0..pads.len()).map(|at| order.iter().position(|other| *other == at).unwrap_or(at)).collect()
}

/// For PCSX2 and DuckStation: the Xbox slot of each player that is Core's stand-in (None for any other pad, which keeps the
/// place Aster gives it).
pub(crate) fn xbox_slots() -> Vec<Option<u32>> { slots_of(&crate::guide::connected_pads(), &own_pads()) }
fn slots_of(pads: &[ConnectedPad], own: &[u32]) -> Vec<Option<u32>> {
    pads.iter().map(|pad| pad.xinput_slot.filter(|slot| *slot < 4 && own.contains(&pad.sdl_id))).collect()
}
/// Player 1's place in an SDL list, when it is Core's stand-in (Azahar counts every pad it sees).
pub(crate) fn first_place() -> Option<usize> {
    let pads = players()?;
    pads.first().filter(|pad| own_pads().contains(&pad.sdl_id))?;
    places(&pads).first().copied()
}
fn own_pads() -> Vec<u32> { super::control::own_pads() }

/// RetroArch's settings for this launch that name player 1 (1.18 and later; older ones ignore lines they don't know):
/// "preferred" keeps the seat for this model and gives it to another pad only when it isn't there.
pub(crate) fn retroarch_player_one() -> String {
    let own = own_pads();
    crate::guide::connected_pads().first().filter(|pad| own.contains(&pad.sdl_id)).map(retroarch_reservation).unwrap_or_default()
}
fn retroarch_reservation(pad: &ConnectedPad) -> String {
    let (vendor, product) = ids_of(pad);
    if vendor == 0 { return String::new(); }
    let name = pad.sdl_name.as_deref().unwrap_or("Xbox controller").replace('"', "");
    format!("input_player1_reserved_device = \"{vendor:04x}:{product:04x} {name}\"\ninput_player1_device_reservation_type = \"1\"\n")
}

// ——— The emulator's environment ———

/// Pure: the settings every SDL reads from the environment before anything the program sets. SDL 2 and SDL 3 share these
/// names; `theirs` gives what the PC already has for a name, which stays in front. `steam`: a stand-in plays for the real
/// Steam Controller, so the emulator must not count it too.
pub(crate) fn environment(program: &str, steam: bool, theirs: impl Fn(&str) -> Option<String>) -> Vec<(&'static str, String)> {
    if matches!(program.to_ascii_lowercase().as_str(), "dolphin.exe" | "dolphin") { return Vec::new(); }
    let list = WII.iter().chain(STEAM.iter().filter(|_| steam)).map(|(vendor, product)| format!("0x{vendor:04x}/0x{product:04x}")).collect::<Vec<_>>().join(",");
    let mut out = Vec::new();
    // The first is read by every SDL 2 and 3 for gamepads (and by later ones for joysticks too), the second keeps them out of
    // the joystick count, the third stops SDL's own drivers from opening them at all.
    for name in ["SDL_GAMECONTROLLER_IGNORE_DEVICES", "SDL_JOYSTICK_BLACKLIST_DEVICES", "SDL_HIDAPI_IGNORE_DEVICES"] {
        out.push((name, match theirs(name).filter(|value| !value.trim().is_empty()) { Some(value) => format!("{value},{list}"), None => list.clone() }));
    }
    for (name, wanted) in [("SDL_JOYSTICK_HIDAPI_WII", true), ("SDL_JOYSTICK_HIDAPI_STEAM", steam)] {
        if wanted && theirs(name).is_none() { out.push((name, "0".into())); }
    }
    out
}

// ——— A launch ———

/// One emulated launch's players, from before its settings are written until the emulator has started.
pub(crate) struct Launch {
    #[cfg(windows)]
    id: String,
    #[cfg(windows)]
    at: Instant,
    steam: bool,
    #[cfg(windows)]
    _waiting: std::sync::Arc<()>,
}

impl Launch {
    /// The environment for the emulator's program.
    pub(crate) fn environment(&self, program: &Path) -> Vec<(&'static str, String)> {
        let name = program.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
        environment(&name, self.steam, |name| std::env::var(name).ok())
    }
}

impl Drop for Launch {
    fn drop(&mut self) {
        set_players(None);
        STEAM_LEADS.with(|leads| leads.set(false));
        // Nothing to end once the launch has made the session its own (control/mod.rs `prepare` takes it over).
        #[cfg(windows)]
        super::control::finish(&self.id, self.at, true);
    }
}

/// Before an emulated game's settings are written (launcher.rs). None for every other game.
#[cfg(windows)]
pub(crate) fn before(game: &crate::model::Game) -> Option<Launch> {
    let game = &super::control::with_console(game); // after Core 4.1.0: the remembered library leaves the console out
    if game.emulation_platform.is_none() || game.is_app() { return None; }
    let at = Instant::now();
    let waiting = std::sync::Arc::new(());
    let taken = super::control::prepare_early(game, at, std::sync::Arc::downgrade(&waiting));
    let mut launch = Launch { id: game.id.clone(), at, steam: taken, _waiting: waiting };
    if !taken { return Some(launch); }
    let own = || super::control::own_pads();
    let listed = || { let own = own(); !own.is_empty() && crate::guide::connected_pads().iter().any(|pad| own.contains(&pad.sdl_id)) };
    let (wanted, plugged) = super::control::stand_in();
    let seen = wanted && plugged && crate::guide::expect_pad_within(listed, STAND_IN_WAIT);
    launch.steam = seen || !wanted; // never hide the real one with nothing in its place
    let list = if wanted && !seen {
        crate::log::warn(&format!("[core:emu] {}: Windows didn't list Core's stand-in controller within {} s; the game starts anyway", game.id, STAND_IN_WAIT.as_secs()));
        super::control::tell_missing(&game.name);
        super::steam_controller::pads_for_emulators()
    } else {
        arranged(crate::guide::connected_pads(), &own(), super::control::kept_from_emulator, super::control::hands_guid())
    };
    crate::log::info(&format!("[core:emu] {}: players {} (ready in {} ms)", game.id, said(&list, &own()), at.elapsed().as_millis()));
    // The Steam Controller's own motion, from Core's one reader through Aster's small server on this PC, for the emulators that
    // ask one (Cemu, Dolphin, Eden, Azahar). Without readings they are set up without it, as before.
    let leads = seen && list.first().is_some_and(|pad| own().contains(&pad.sdl_id)) && super::control::steam_motion_wanted();
    if leads && crate::steam_motion::start() { crate::steam_motion::wait(); STEAM_LEADS.with(|leads| leads.set(true)); }
    set_players(Some(list));
    Some(launch)
}

/// Core 4.1.0 (review): a map he made in the emulator names the very controller in his hands (`named`, by SDL's name), and Core keeps
/// that one from it: then it gets the real one after all, and Core's stand-in goes. Nothing else changes.
pub(crate) fn gets_his_own(named: &dyn Fn(&str) -> bool) {
    #[cfg(windows)]
    {
        let Some(list) = players() else { return };
        let own = own_pads();
        set_players(None); // the pads themselves, for a moment
        let all: Vec<ConnectedPad> = crate::guide::connected_pads().into_iter().filter(|pad| !own.contains(&pad.sdl_id)).collect();
        let hands = super::control::hands_guid();
        let his = all.iter().find(|pad| !pad.steam_controller && hands.is_some() && pad.guid == hands && super::control::kept_from_emulator(pad)
            && pad.sdl_name.as_deref().is_some_and(named)).map(ids_of);
        if !his.is_some_and(super::control::give_real) { set_players(Some(list)); return; }
        STEAM_LEADS.with(|leads| leads.set(false));
        let list = arranged(all, &[], super::control::kept_from_emulator, hands);
        crate::log::info(&format!("[core:emu] he set this controller up in the emulator himself, so it gets the real one: players {}", said(&list, &[])));
        set_players(Some(list));
    }
    #[cfg(not(windows))]
    let _ = named;
}

/// The players for the log: "1 Xbox One S Controller (Core's, slot 0), 2 DualSense".
#[cfg(any(windows, test))]
fn said(list: &[ConnectedPad], own: &[u32]) -> String {
    if list.is_empty() { return "none".into(); }
    list.iter().enumerate().map(|(at, pad)| {
        let name = pad.sdl_name.as_deref().unwrap_or("a controller");
        let slot = pad.xinput_slot.map(|slot| format!("slot {slot}"));
        let core = own.contains(&pad.sdl_id).then(|| "Core's".to_owned());
        let extra = core.into_iter().chain(slot).collect::<Vec<_>>().join(", ");
        if extra.is_empty() { format!("{} {name}", at + 1) } else { format!("{} {name} ({extra})", at + 1) }
    }).collect::<Vec<_>>().join(", ")
}

// ——— PCSX2 and DuckStation: the stand-in by its Xbox slot ———
//
// Aster writes "SDL-0/Cross" for the first pad: a count, which the DolphinBar's slots can take. Core keeps Aster's code and its
// care for a map he made himself, and turns only Aster's own lines for the stand-in into "XInput-<slot>" afterwards; before
// Aster looks at the file next time, lines that are still exactly what Core wrote are turned back.

const PADS: [&str; 2] = ["Pad1", "Pad2"];
const FACES: [(&str, &str); 4] = [("FaceSouth", "A"), ("FaceEast", "B"), ("FaceWest", "X"), ("FaceNorth", "Y")];
type Standard<'a> = &'a dyn Fn(&str) -> Vec<(String, String)>;

/// The map for one Xbox slot, in the names both programs give an Xbox pad's buttons.
fn slot_lines(standard: Standard, slot: u32) -> Vec<(String, String)> {
    standard(&format!("XInput-{slot}")).into_iter().map(|(key, value)| {
        let value = value.split_once('/').map_or(value.clone(), |(device, input)|
            format!("{device}/{}", FACES.iter().find(|(face, _)| *face == input).map_or(input, |(_, letter)| letter)));
        (key, value)
    }).collect()
}

/// Every line of `[pad]` that binds `from`'s device, exactly the whole map: turned into `to`. None when it isn't the map.
fn retarget(text: &str, pad: &str, from: &[(String, String)], to: &[(String, String)]) -> Option<String> {
    let device = from.first()?.1.split_once('/')?.0;
    let entry = |line: &str| line.split_once('=').map(|(key, value)| (key.trim().to_owned(), value.trim().to_owned()));
    let (mut inside, mut found) = (false, Vec::new());
    for (at, line) in text.lines().enumerate() {
        if line.trim_start().starts_with('[') { inside = line.trim() == format!("[{pad}]"); continue; }
        if let Some(bound) = entry(line).filter(|(_, value)| inside && value.contains(&format!("{device}/"))) { found.push((at, bound)); }
    }
    let (mut ours, mut theirs): (Vec<_>, Vec<_>) = (from.to_vec(), found.iter().map(|(_, bound)| bound.clone()).collect());
    ours.sort();
    theirs.sort();
    if ours != theirs { return None; }
    Some(text.split_inclusive('\n').enumerate().map(|(at, line)| match found.iter().find(|(found, _)| *found == at) {
        Some((_, (key, value))) => to.iter().find(|(other, _)| other == key).map_or(line.to_owned(), |(_, next)| line.replacen(value, next, 1)),
        None => line.to_owned(),
    }).collect())
}

/// Pure: Aster's map for each player that is Core's stand-in, moved to its Xbox slot. The notes say what is Core's now.
fn on_xbox_slots(text: &str, slots: &[Option<u32>], standard: Standard) -> (String, [Option<String>; 2]) {
    let (mut text, mut notes) = (text.to_owned(), [None, None]);
    for (at, pad) in PADS.iter().enumerate() {
        for (player, slot) in slots.iter().enumerate() {
            let Some(slot) = slot else { continue };
            if let Some(next) = retarget(&text, pad, &standard(&format!("SDL-{player}")), &slot_lines(standard, *slot)) {
                text = next;
                notes[at] = Some(format!("{slot}"));
                break;
            }
        }
    }
    (text, notes)
}

/// Pure: what Core wrote last time, as Aster wrote it (player 1 on Pad1, 2 on Pad2), when nobody changed it since.
fn back_from_xbox_slots(text: &str, notes: [Option<String>; 2], standard: Standard) -> String {
    let mut text = text.to_owned();
    for (at, note) in notes.iter().enumerate() {
        let Some(slot) = note.as_deref().and_then(|slot| slot.parse().ok()) else { continue };
        if let Some(next) = retarget(&text, PADS[at], &slot_lines(standard, slot), &standard(&format!("SDL-{at}"))) { text = next; }
    }
    text
}

/// Before Aster's own look at the file.
pub(crate) fn from_slots(emulator: &str, text: &str, standard: Standard) -> String {
    back_from_xbox_slots(text, [1, 2].map(|pad| wrote(&format!("{emulator}.pad{pad}"))), standard)
}
/// After it. Whether the program's Xbox source is needed is for the caller to write.
pub(crate) fn to_slots(emulator: &str, text: &str, standard: Standard) -> (String, bool) {
    let (text, notes) = on_xbox_slots(text, &xbox_slots(), standard);
    let any = notes.iter().any(Option::is_some);
    for (at, note) in notes.iter().enumerate() {
        if let Some(slot) = note {
            crate::log::info(&format!("[core:emu] {emulator}: player {} is Core's stand-in, by its Xbox slot {slot}", at + 1));
            note_wrote(&format!("{emulator}.pad{}", at + 1), slot);
        }
    }
    (text, any)
}

// ——— melonDS: its joystick map, which starts empty ———

/// melonDS's buttons, in its settings' names.
const MELON: [&str; 12] = ["A", "B", "Select", "Start", "Right", "Left", "Up", "Down", "R", "L", "X", "Y"];

/// Pure: the numbers melonDS keeps for this pad (EmuInstanceInput.cpp: a button's number; 0x100 + a hat's direction; 0x10000 and
/// up add a stick), placed like a DS: right A, bottom B, top X, left Y. The left stick moves too. An Xbox slot has the D-pad on
/// a hat and its own button order; a pad SDL reads itself has SDL's gamepad order with the D-pad on buttons 11 to 14.
fn melon_map(pad: &ConnectedPad) -> [i64; 12] {
    let axis = |number: i64, negative: bool| 0x10000 | (number << 24) | (i64::from(negative) << 20);
    let (select, start, right, left, up, down, r, l) = if pad.guid.is_some_and(|guid| guid[14] == b'h') && pad.xinput_slot.is_none() {
        (4, 6, 14, 13, 11, 12, 10, 9)
    } else { (6, 7, 0x102, 0x108, 0x101, 0x104, 5, 4) };
    [1, 0, select, start, right | axis(0, false), left | axis(0, true), up | axis(1, true), down | axis(1, false), r, l, 3, 2]
}

/// Pure: melonDS's settings with this launch's player 1 in them. `place`: its number in melonDS's list. `last`: what Core wrote
/// there before (None: never). A map he made in melonDS stays, his choice of controller with it; None: nothing to change.
fn melon_text(text: &str, pad: &ConnectedPad, place: usize, last: Option<&str>) -> Option<(String, String)> {
    let mut document = text.parse::<toml_edit::DocumentMut>().ok()?;
    let instance = document.entry("Instance0").or_insert(toml_edit::Item::Table(toml_edit::Table::new())).as_table_mut()?;
    let id = instance.get("JoystickID").and_then(toml_edit::Item::as_integer);
    let stick = instance.entry("Joystick").or_insert(toml_edit::Item::Table(toml_edit::Table::new())).as_table_mut()?;
    let now: Vec<i64> = MELON.iter().map(|key| stick.get(key).and_then(toml_edit::Item::as_integer).unwrap_or(-1)).collect();
    let written = |map: &[i64], place: i64| format!("{place}:{}", map.iter().map(i64::to_string).collect::<Vec<_>>().join(","));
    let empty = now.iter().all(|value| *value == -1);
    if !empty && last != Some(written(&now, id.unwrap_or(0)).as_str()) { return None; }
    let map = melon_map(pad);
    let note = written(&map, place as i64);
    if now == map && id.unwrap_or(0) == place as i64 { return None; }
    for (key, value) in MELON.iter().zip(map) { stick.insert(key, toml_edit::value(value)); }
    instance.insert("JoystickID", toml_edit::value(place as i64));
    Some((document.to_string(), note))
}

/// melonDS's settings before it starts: player 1's buttons, when nobody set any.
pub(crate) fn melonds(binary: &Path) {
    const ERROR: &str = "Could not update melonDS's controller settings";
    let pads = crate::guide::connected_pads();
    let Some(first) = pads.first() else { return };
    let Some(file) = crate::emulator_bios::melon_settings(binary) else {
        crate::log::info("[core:emu] melonDS: its settings file isn't there yet or isn't the new kind; its controller is left as it is");
        return;
    };
    let place = places(&pads)[0];
    let result = crate::emulator_bios::read_firmware_config(&file, ERROR).and_then(|original| {
        let Some((next, note)) = melon_text(original.as_deref().unwrap_or_default(), first, place, wrote("melonds").as_deref()) else { return Ok(false) };
        crate::emulator_bios::write_emulator_config(&file, original.as_deref(), &next, ERROR)?;
        note_wrote("melonds", &note);
        Ok(true)
    });
    match result {
        Ok(true) => crate::log::info(&format!("[core:emu] melonDS: player 1 set to {} (number {place})", first.sdl_name.as_deref().unwrap_or("a controller"))),
        Ok(false) => crate::log::info("[core:emu] melonDS: its controller stays as it is"),
        Err(error) => crate::log::warn(&format!("[core:emu] melonDS: {error}")),
    }
}

// ——— What Core last wrote, so a later choice of his is told apart from it ———

fn notes_path() -> Option<std::path::PathBuf> { super::control::store::root().map(|root| root.join("emulator-pads.json")) }
fn notes() -> std::collections::BTreeMap<String, String> {
    notes_path().and_then(|path| std::fs::read_to_string(path).ok()).and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default()
}
pub(crate) fn wrote(key: &str) -> Option<String> { notes().remove(key) }
pub(crate) fn note_wrote(key: &str, value: &str) {
    let Some(path) = notes_path() else { return };
    let mut all = notes();
    if all.insert(key.to_owned(), value.to_owned()).as_deref() == Some(value) { return; }
    let Ok(text) = serde_json::to_string_pretty(&all) else { return };
    if let Some(folder) = path.parent() { let _ = std::fs::create_dir_all(folder); }
    let temporary = path.with_extension("json.tmp");
    if std::fs::write(&temporary, text).is_ok() { let _ = std::fs::rename(&temporary, &path); }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    fn guid(bus: u8, vendor: u16, product: u16, driver: u8) -> Option<[u8; 16]> {
        let ([v0, v1], [p0, p1]) = (vendor.to_le_bytes(), product.to_le_bytes());
        Some([bus, 0, 0, 0, v0, v1, 0, 0, p0, p1, 0, 0, 0, 0, driver, 0])
    }
    fn pad(sdl_id: u32, name: &str, guid: Option<[u8; 16]>, slot: Option<u32>) -> ConnectedPad {
        ConnectedPad { sdl_id, guid, sdl_name: Some(name.into()), sdl_player: None, xinput_slot: slot, playstation: false,
            steam_controller: guid.is_some_and(|guid| guid[4..6] == [0xde, 0x28]) }
    }
    const STAND_IN: u32 = 90;

    /// His TV at the 4.0.1 tour: the DolphinBar's four empty slots, the real Steam Controller on its puck, and then Core's
    /// stand-in. `late`: a moment before the stand-in is listed.
    pub(crate) fn his_list(late: bool) -> Vec<ConnectedPad> {
        let mut pads: Vec<_> = (1..=4).map(|slot| pad(slot, "Nintendo RVL-CNT-01", guid(5, 0x057e, 0x0306, 0), None)).collect();
        pads.push(pad(7, "Steam Controller", guid(3, 0x28de, 0x1304, b'h'), None));
        if !late { pads.push(pad(STAND_IN, "Xbox One S Controller", guid(3, 0x045e, 0x02ea, b'x'), Some(0))); }
        pads
    }
    pub(crate) fn his_players() -> Vec<ConnectedPad> { arranged(his_list(false), &[STAND_IN], |pad| pad.steam_controller, guid(3, 0x28de, 0x1304, b'h')) }
    /// Runs with these players as this thread's launch.
    pub(crate) fn with_players<T>(list: Vec<ConnectedPad>, run: impl FnOnce() -> T) -> T {
        set_players(Some(list));
        let out = run();
        set_players(None);
        out
    }

    #[test]
    fn the_stand_in_is_player_one_and_neither_a_wii_slot_nor_the_real_pad_is_a_player() {
        let players = his_players();
        assert_eq!(players.iter().map(|pad| pad.sdl_id).collect::<Vec<_>>(), [STAND_IN]);
        // Every emulator's setup sees exactly that list, and only while the launch is set up.
        assert_eq!(with_players(players, || crate::guide::connected_pads().len()), 1);
        assert!(super::players().is_none());
    }

    #[test]
    fn a_stand_in_that_comes_late_is_waited_for_and_then_leads() {
        // Before it is listed the real pad must not be taken for it: nobody is a player yet, so the launch waits.
        let early = arranged(his_list(true), &[], |pad| pad.steam_controller, None);
        assert!(early.is_empty());
        assert_eq!(his_players()[0].sdl_id, STAND_IN);
    }

    #[test]
    fn the_pad_in_his_hands_leads_and_the_rest_follow() {
        let dualsense = pad(3, "DualSense Wireless Controller", guid(5, 0x054c, 0x0ce6, b'h'), None);
        let xbox = pad(4, "Xbox Series X Controller", guid(3, 0x045e, 0x0b13, b'x'), Some(1));
        let mut all = his_list(false);
        all.extend([dualsense.clone(), xbox.clone()]);
        let ids = |list: Vec<ConnectedPad>| list.iter().map(|pad| pad.sdl_id).collect::<Vec<_>>();
        // The DualSense in hand reaches a Switch game itself: player 1, the stand-in after it.
        assert_eq!(ids(arranged(all.clone(), &[STAND_IN], |pad| pad.steam_controller, dualsense.guid)), [3, STAND_IN, 4]);
        // The Steam Controller in hand: its stand-in first.
        assert_eq!(ids(arranged(all.clone(), &[STAND_IN], |pad| pad.steam_controller, guid(3, 0x28de, 0x1304, b'h'))), [STAND_IN, 3, 4]);
        // A hidden DualSense isn't a player twice.
        assert_eq!(ids(arranged(all, &[STAND_IN], |pad| pad.steam_controller || pad.sdl_id == 3, dualsense.guid)), [STAND_IN, 4]);
    }

    #[test]
    fn emulators_that_count_get_its_place_in_sdls_own_order() {
        let stand_in = his_players().remove(0);
        let xbox = pad(4, "Xbox Series X Controller", guid(3, 0x045e, 0x0b13, b'x'), Some(1));
        let dualsense = pad(3, "DualSense", guid(5, 0x054c, 0x0ce6, b'h'), None);
        assert_eq!(places(&[stand_in.clone()]), [0]);
        assert_eq!(places(&[stand_in.clone(), xbox.clone()]), [0, 1]);
        assert_eq!(places(&[stand_in, dualsense, xbox]), [1, 0, 2]);
    }

    #[test]
    fn ps1_and_ps2_get_its_xbox_slot() {
        let xbox = pad(4, "Xbox Series X Controller", guid(3, 0x045e, 0x0b13, b'x'), Some(1));
        let mut list = his_players();
        list.push(xbox);
        assert_eq!(slots_of(&list, &[STAND_IN]), [Some(0), None]);
        assert_eq!(slots_of(&list, &[]), [None, None], "his own pads stay named as before");
        // The same map on the stand-in's slot, in PCSX2's and DuckStation's file form, and back.
        let standard = |device: &str| vec![("Cross".to_owned(), format!("{device}/FaceSouth")), ("L2".to_owned(), format!("{device}/+LeftTrigger"))];
        let sdl = "[Pad1]\nType = X\nCross = Keyboard/K\nCross = SDL-0/FaceSouth\nL2 = SDL-0/+LeftTrigger\n\n[Pad2]\nCross = SDL-1/FaceSouth\nL2 = SDL-1/+LeftTrigger\n";
        let (slot, notes) = on_xbox_slots(sdl, &[Some(2), None], &standard);
        assert!(slot.contains("Cross = Keyboard/K\nCross = XInput-2/A\nL2 = XInput-2/+LeftTrigger\n"), "{slot}");
        assert!(slot.contains("[Pad2]\nCross = SDL-1/FaceSouth\n"));
        let note = notes[0].clone().expect("Pad1 is Core's");
        assert!(notes[1].is_none());
        assert_eq!(back_from_xbox_slots(&slot, [Some(note.clone()), None], &standard), sdl);
        // A button he changed there since, or a map he made on that slot himself: left exactly as it is.
        let his = slot.replace("XInput-2/A", "XInput-2/B");
        assert_eq!(back_from_xbox_slots(&his, [Some(note), None], &standard), his);
        assert_eq!(back_from_xbox_slots(&slot, [None, None], &standard), slot);
        assert_eq!(on_xbox_slots(&his, &[Some(0), None], &standard).0, his);
        let own = "[Pad1]\nCross = SDL-0/FaceEast\nL2 = SDL-0/+LeftTrigger\n";
        assert_eq!(on_xbox_slots(own, &[Some(0), None], &standard).0, own);
    }

    #[test]
    fn retroarch_keeps_player_ones_seat_for_it() {
        assert_eq!(retroarch_reservation(&his_players()[0]),
            "input_player1_reserved_device = \"045e:02ea Xbox One S Controller\"\ninput_player1_device_reservation_type = \"1\"\n");
    }

    #[test]
    fn every_emulator_but_dolphin_leaves_the_wii_slots_and_the_real_pad_alone() {
        for program in ["retroarch.exe", "melonDS.exe", "azahar.exe", "pcsx2-qt.exe", "duckstation-qt-x64-ReleaseLTCG.exe", "flycast.exe",
            "mame.exe", "mGBA.exe", "xemu.exe", "Vita3K.exe", "shadPS4.exe", "mupen64plus-ui-console.exe", "PPSSPPWindows64.exe",
            "eden.exe", "xenia_canary.exe", "Cemu.exe", "rpcs3.exe", "xbased.exe", "mednafen.exe", "Mesen.exe", "snes9x-x64.exe"] {
            let env = environment(program, true, |_| None);
            for name in ["SDL_GAMECONTROLLER_IGNORE_DEVICES", "SDL_JOYSTICK_BLACKLIST_DEVICES", "SDL_HIDAPI_IGNORE_DEVICES"] {
                let list = &env.iter().find(|(key, _)| *key == name).unwrap_or_else(|| panic!("{program} {name}")).1;
                for pad in ["0x057e/0x0306", "0x28de/0x1304", "0x28de/0x11ff"] { assert!(list.split(',').any(|entry| entry == pad), "{program} {name} {pad}"); }
                assert!(!list.contains("0x045e"), "{program}: never the stand-in");
            }
            assert!(env.contains(&("SDL_JOYSTICK_HIDAPI_WII", "0".into())));
        }
        assert!(environment("Dolphin.exe", true, |_| None).is_empty());
        // With no stand-in the real Steam Controller stays, the empty Wii slots still don't.
        let plain = environment("flycast.exe", false, |_| None);
        assert!(plain[0].1.contains("0x057e/0x0306") && !plain[0].1.contains("0x28de"));
        // What the PC already hides stays hidden, and a driver he set stays as he set it.
        let kept = environment("flycast.exe", true, |name| (name != "SDL_JOYSTICK_HIDAPI_STEAM").then(|| "0x1234/0x5678".to_owned()));
        assert!(kept[0].1.starts_with("0x1234/0x5678,0x057e/0x0306"));
        assert!(!kept.iter().any(|(name, _)| *name == "SDL_JOYSTICK_HIDAPI_WII"));
    }

    #[test]
    fn melonds_gets_its_buttons_once_and_his_own_map_stays() {
        let first = his_players().remove(0);
        let (text, note) = melon_text("[Instance0]\nJoystickID = 2\n\n[Instance0.Keyboard]\nA = 76\n", &first, 0, None).expect("an empty map is filled");
        let document = text.parse::<toml_edit::DocumentMut>().unwrap();
        let stick = |key: &str| document["Instance0"]["Joystick"][key].as_integer().unwrap();
        assert_eq!((stick("A"), stick("B"), stick("X"), stick("Y")), (1, 0, 3, 2));
        assert_eq!((stick("Select"), stick("Start"), stick("L"), stick("R")), (6, 7, 4, 5));
        assert_eq!((stick("Up"), stick("Down")), (0x0111_0101, 0x0101_0104), "the D-pad and the left stick");
        assert_eq!((stick("Left"), stick("Right")), (0x0011_0108, 0x0001_0102));
        assert_eq!(document["Instance0"]["JoystickID"].as_integer(), Some(0));
        assert_eq!(document["Instance0"]["Keyboard"]["A"].as_integer(), Some(76));
        // Core's own map: nothing to do, and another pad as player 1 changes it.
        assert!(melon_text(&text, &first, 0, Some(&note)).is_none());
        let dualsense = pad(3, "DualSense", guid(5, 0x054c, 0x0ce6, b'h'), None);
        let (next, _) = melon_text(&text, &dualsense, 0, Some(&note)).expect("Core wrote it, so it follows");
        assert_eq!(next.parse::<toml_edit::DocumentMut>().unwrap()["Instance0"]["Joystick"]["Start"].as_integer(), Some(6));
        // His map, or Core's that he changed since: left alone.
        assert!(melon_text(&text.replace("Start = 7", "Start = 9"), &dualsense, 0, Some(&note)).is_none());
        assert!(melon_text(&text, &dualsense, 0, None).is_none());
        // A file with only defaults written out counts as empty.
        assert!(melon_text("[Instance0.Joystick]\nA = -1\nB = -1\n", &first, 0, None).is_some());
    }

    #[test]
    fn the_log_says_who_plays() {
        assert_eq!(said(&his_players(), &[STAND_IN]), "1 Xbox One S Controller (Core's, slot 0)");
        assert_eq!(said(&[], &[]), "none");
    }
}
