//! Core 4.1.0 (board M41Sees, "The game sees the right controller"): what a game sees when he holds a controller, and his
//! choice for it. docs/eternal/core-4.1.0/inputs.md has the command's shape at its top, for the page.
//!
//! - **An emulated game on automatic** (`scope`): where the real controller brings more than Core's own Xbox pad (motion in a
//!   Switch game, a GameCube pad's own triggers), the emulator gets the real one, as long as it is player 1 and he set no Core
//!   layout for that game. Every other controller of his plays through Core there, and only those are hidden. A pad that already
//!   reads as an Xbox pad stays as it is: every emulator knows it, and Core's would only take its slot.
//! - **His choice**: "Automatic", or "Xbox controller only" (Core's own pad, for every controller, in an emulated game too).
//! - **DualSense and Switch shapes** wait for a driver trial on his PC: `PAD_SHAPES_READY`.
//! - **Games with anti-cheat**: Core adds nothing and offers nothing.

use super::{GameRef, LivePad};
use serde::Serialize;
use std::collections::BTreeMap;
use std::sync::Mutex;

/// The driver trial hasn't been run: no DualSense or Switch shape of Core's own is offered anywhere. Everything that would
/// need one sits behind this.
pub const PAD_SHAPES_READY: bool = false;

/// Why a game with anti-cheat gets no controller of Core's.
pub const ANTI_CHEAT: &str = "It has anti-cheat, so Core adds no controller of its own";

/// How a pad is known here: its kind (kinds.json), its USB vendor, and whether it already reads as an Xbox pad.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Hand { pub kind: &'static str, pub vendor: u16, pub product: u16, pub xbox: bool }

impl Hand {
    pub fn of(pad: &LivePad) -> Hand {
        // SDL's driver is the 15th byte of its id: "x" is an Xbox slot, "g" GameInput, "r" Raw Input, "w" Windows' own.
        let driver = pad.key.get(28..30);
        let xbox = pad.kind == "xbox" || pad.vendor == 0x045e || matches!(driver, Some("78" | "67" | "72" | "77"));
        Hand { kind: pad.kind, vendor: pad.vendor, product: pad.product, xbox }
    }
    fn motion(&self) -> bool { self.kind == "dualsense" || (self.vendor == 0x057e && !self.xbox) }
}

/// Pure: what the real controller brings on this console that Core's own Xbox pad can't. Empty: nothing.
pub fn gains(platform: &str, hand: &Hand) -> Vec<&'static str> {
    match platform {
        "switch" | "wiiu" | "ps3" | "3ds" | "wii" if hand.motion() => vec!["motion"],
        "vita" | "psvita" | "ps4" if hand.kind == "dualsense" => vec!["motion", "touchpad"],
        "gc" | "gamecube" if hand.kind == "gamecube" => vec!["shape", "triggers"],
        "n64" if hand.kind == "n64" => vec!["shape"],
        _ => Vec::new(),
    }
}

/// Which controllers a game's session takes through Core.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub enum Scope {
    /// Every one of them.
    #[default]
    All,
    /// An emulated game on automatic: every one but this real one (by its USB ids) and the pads that read as Xbox pads already.
    /// `xbox` (after Core 4.1.0): those too, so that a controller moved to the monitor leaves the game. An emulator that has
    /// the real one open goes on hearing it whatever Core hides then (his 4.1.0 log of 1 Jan: an Xbox controller in RetroArch).
    Emulated { real: Option<(u16, u16)>, xbox: bool },
}

impl Scope {
    /// Whether this pad plays through Core (and is hidden) in such a session.
    pub fn takes(&self, pad: &LivePad) -> bool {
        match self {
            Scope::All => true,
            Scope::Emulated { real, xbox } => pad.kind != "guitar" && (*xbox || !Hand::of(pad).xbox) && *real != Some((pad.vendor, pad.product)),
        }
    }
}

/// Pure: the scope of a session. `all`: a PC game, or his own Core Control or Xbox only choice. `layout`: he set a Core layout
/// for this game and this kind of controller, which only works through Core. `xbox`: Xbox pads play through Core too (`locks`).
pub fn scope(all: bool, platform: &str, hand: Option<Hand>, layout: bool, xbox: bool) -> Scope {
    if all { return Scope::All; }
    Scope::Emulated { real: hand.filter(|hand| !layout && !gains(platform, hand).is_empty()).map(|hand| (hand.vendor, hand.product)), xbox }
}

/// Pure (after Core 4.1.0): whether Xbox pads play an emulated game through Core: with the monitor there, so that Home twice
/// takes them off the game. Not in the emulators that always read the first Xbox slot, which the real one may keep.
pub fn locks(monitor: bool, emulator: Option<&str>) -> bool { monitor && emulator.is_some_and(|preset| !matches!(preset, "xenia" | "ppsspp" | "mesen")) }

/// Pure (review): the scope of a game started while others wait suspended: everything they take is hidden already, so it plays
/// through Core here too. The same scope as theirs, or nobody waiting: its own.
pub fn beside<'a>(own: Scope, others: impl Iterator<Item = &'a Scope>) -> Scope {
    others.fold(own, |own, other| if own == *other { own } else if own == Scope::All || *other == Scope::All { Scope::All } else {
        let xbox = [&own, other].iter().any(|scope| matches!(scope, Scope::Emulated { xbox: true, .. }));
        Scope::Emulated { real: None, xbox }
    })
}

// ——— His choice, kept per game ———

static CHOICES: Mutex<Option<BTreeMap<String, String>>> = Mutex::new(None);
fn path() -> Option<std::path::PathBuf> { super::store::root().map(|root| root.join("shown-as.json")) }

fn with_choices<T>(run: impl FnOnce(&mut BTreeMap<String, String>) -> T) -> T {
    let mut slot = CHOICES.lock().unwrap_or_else(|error| error.into_inner());
    run(slot.get_or_insert_with(|| path().and_then(|path| std::fs::read_to_string(path).ok())
        .and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default()))
}

/// Whether he set this game to "Xbox controller only".
pub fn xbox_only(game: &str) -> bool { with_choices(|choices| choices.get(game).is_some_and(|choice| choice == "xbox")) }

fn offered() -> Vec<&'static str> { if PAD_SHAPES_READY { vec!["auto", "dualsense", "switch", "xbox"] } else { vec!["auto", "xbox"] } }

fn choose(game: &str, choice: &str) -> Result<(), String> {
    if !offered().contains(&choice) { return Err("That choice isn't there".into()); }
    with_choices(|choices| {
        let mut next = choices.clone();
        if choice == "auto" { next.remove(game); } else { next.insert(game.to_owned(), choice.to_owned()); }
        let path = path().ok_or("No place for Core Control's files")?;
        if let Some(folder) = path.parent() { std::fs::create_dir_all(folder).map_err(|error| error.to_string())?; }
        let temporary = path.with_extension("json.tmp");
        std::fs::write(&temporary, serde_json::to_string_pretty(&next).map_err(|error| error.to_string())?).map_err(|error| error.to_string())?;
        std::fs::rename(&temporary, &path).map_err(|error| error.to_string())?;
        *choices = next;
        Ok(())
    })
}

// ——— The page's question ———

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Shape { pub kind: String, pub label: String }

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ShownAs {
    /// The controller he holds (None: none connected).
    pub in_hands: Option<Shape>,
    /// What the game gets ("xbox" for Core's own pad).
    pub in_game: Option<Shape>,
    pub choices: Vec<&'static str>,
    pub choice: String,
    /// Why there is nothing to choose, or why the game gets what it gets; a plain sentence, or none.
    pub reason: Option<String>,
    /// What the real controller brings here: "motion", "touchpad", "shape", "triggers".
    pub gains: Vec<&'static str>,
}

/// Pure: the page's answer. `mode`: what Core Control does with the game ("core", "steam", "direct") and its reason.
pub fn shown(hand: Option<(Hand, &str)>, platform: Option<&str>, mode: &str, mode_reason: Option<&str>, xbox_only: bool, layout: bool, locks: bool) -> ShownAs {
    let label = |hand: &Option<(Hand, &str)>| hand.map(|(hand, label)| Shape { kind: hand.kind.into(), label: label.into() });
    let in_hands = label(&hand);
    if mode_reason == Some(ANTI_CHEAT) {
        return ShownAs { in_game: in_hands.clone(), in_hands, choices: Vec::new(), choice: "auto".into(),
            reason: Some(format!("{ANTI_CHEAT}. The game reads yours directly, as Windows does.")), gains: Vec::new() };
    }
    let choice = if xbox_only { "xbox" } else { "auto" };
    if mode != "core" {
        return ShownAs { in_game: in_hands.clone(), in_hands, choices: if mode_reason.is_none() { offered() } else { Vec::new() },
            choice: choice.into(), reason: mode_reason.map(str::to_owned), gains: Vec::new() };
    }
    let scope = scope(platform.is_none() || xbox_only, platform.unwrap_or_default(), hand.map(|(hand, _)| hand), layout, locks);
    let real = match (&scope, hand) {
        (Scope::Emulated { real, xbox }, Some((hand, _))) => hand.xbox && !xbox || *real == Some((hand.vendor, hand.product)),
        _ => false,
    };
    let gains = match (real, platform, hand) {
        (true, Some(platform), Some((hand, _))) => gains(platform, &hand),
        // Core's Xbox pad, with the Steam Controller's own motion beside it (steam_motion.rs).
        (false, Some("switch" | "wiiu" | "3ds" | "wii"), Some((hand, _))) if matches!(hand.kind, "steam" | "steam2026") => vec!["motion"],
        _ => Vec::new(),
    };
    let reason = if layout && platform.is_some() && !xbox_only && hand.is_some_and(|(hand, _)| !self::gains(platform.unwrap_or_default(), &hand).is_empty()) {
        Some("Your own layout for this game plays through Core".to_owned())
    } else if locks && !real && platform.is_some() && !xbox_only && hand.is_some_and(|(hand, _)| hand.xbox) {
        Some("Through Core, so it leaves the game when you move it to the monitor".to_owned())
    } else { None };
    ShownAs { in_game: if real { in_hands.clone() } else { Some(Shape { kind: "xbox".into(), label: "Xbox controller".into() }) },
        in_hands, choices: offered(), choice: choice.into(), reason, gains }
}

/// What this game sees, for the page (asking keeps the list of controllers fresh, as the widget's does).
#[tauri::command]
pub async fn control_shown_as(game: GameRef) -> Option<ShownAs> {
    tauri::async_runtime::spawn_blocking(move || {
        let mode = super::effective_mode(&game);
        let pads = super::listed_now();
        let hands = super::in_his_hands(&pads, &game.id);
        let hand = hands.map(|pad| (Hand::of(pad), crate::eternal::pads::identify(pad.vendor, pad.product, &pad.name).label));
        let layout = hands.is_some_and(|pad| super::store::own_layout(&game.id, pad.kind));
        let platform = game.emulation_platform.as_deref().map(str::to_ascii_lowercase);
        let locks = platform.is_some() && locks(crate::eternal::two_screens::present(), super::emulator_preset(&game.source_id).as_deref());
        shown(hand, platform.as_deref(), &mode.mode, mode.reason.as_deref(), xbox_only(&game.id), layout, locks)
    }).await.ok()
}

/// His choice for this game: "auto" or "xbox". It counts from the game's next start.
#[tauri::command]
pub async fn control_shown_as_set(game: GameRef, choice: String) -> Result<Option<ShownAs>, String> {
    choose(&game.id, &choice)?;
    crate::log::info(&format!("[core] control: {} is shown {} from its next start", game.id, if choice == "xbox" { "an Xbox controller only" } else { "the best one (automatic)" }));
    Ok(control_shown_as(game).await)
}

#[cfg(test)]
mod tests {
    use super::*;

    const DUALSENSE: Hand = Hand { kind: "dualsense", vendor: 0x054c, product: 0x0ce6, xbox: false };
    const STEAM: Hand = Hand { kind: "steam2026", vendor: 0x28de, product: 0x1304, xbox: false };
    const XBOX: Hand = Hand { kind: "xbox", vendor: 0x045e, product: 0x0b13, xbox: true };
    const GAMECUBE: Hand = Hand { kind: "gamecube", vendor: 0x2dc8, product: 0x1234, xbox: false };

    #[test]
    fn the_real_one_goes_in_only_where_it_brings_more() {
        assert_eq!(gains("switch", &DUALSENSE), ["motion"]);
        assert_eq!(gains("gc", &GAMECUBE), ["shape", "triggers"]);
        for (platform, hand) in [("ps2", DUALSENSE), ("switch", STEAM), ("switch", GAMECUBE), ("gc", DUALSENSE), ("n64", GAMECUBE), ("switch", XBOX)] {
            assert!(gains(platform, &hand).is_empty(), "{platform} {hand:?}");
        }
        assert_eq!(scope(false, "switch", Some(DUALSENSE), false, false), Scope::Emulated { real: Some((0x054c, 0x0ce6)), xbox: false });
        // His own layout for the game, his "Xbox controller only", or nothing to gain: through Core.
        assert_eq!(scope(false, "switch", Some(DUALSENSE), true, false), Scope::Emulated { real: None, xbox: false });
        assert_eq!(scope(true, "switch", Some(DUALSENSE), false, false), Scope::All);
        assert_eq!(scope(false, "ps2", Some(DUALSENSE), false, false), Scope::Emulated { real: None, xbox: false });
        assert_eq!(scope(false, "switch", None, false, false), Scope::Emulated { real: None, xbox: false });
    }

    #[test]
    fn a_game_beside_a_waiting_one_gets_what_really_reaches_it() {
        let (real, none) = (Scope::Emulated { real: Some((0x054c, 0x0ce6)), xbox: false }, Scope::Emulated { real: None, xbox: false });
        // A PS2 game waits with the DualSense hidden; the Switch game after it can't have the real one.
        assert_eq!(beside(real.clone(), [&none].into_iter()), none);
        assert_eq!(beside(none.clone(), [&Scope::All].into_iter()), Scope::All);
        assert_eq!(beside(real.clone(), [&real].into_iter()), real);
        assert_eq!(beside(real.clone(), std::iter::empty()), real);
    }

    #[test]
    fn only_the_other_pads_are_taken_through_core() {
        let pad = |hand: Hand, key: &str| LivePad { key: key.into(), id: 1, player: 1, kind: hand.kind, name: String::new(), vendor: hand.vendor,
            product: hand.product, buttons: 0, axes: [0; 6], motion: Default::default() };
        let (dualsense, steam, xbox) = (pad(DUALSENSE, "050000004c050000e60c000000006800"), pad(STEAM, "03000000de2800000413000000006800"),
            pad(XBOX, "030000005e040000130b000000007801"));
        let with_motion = scope(false, "switch", Some(DUALSENSE), false, false);
        assert!(!with_motion.takes(&dualsense) && with_motion.takes(&steam) && !with_motion.takes(&xbox));
        let plain = scope(false, "ps2", Some(DUALSENSE), false, false);
        assert!(plain.takes(&dualsense) && plain.takes(&steam) && !plain.takes(&xbox), "an Xbox pad needs no stand-in");
        assert!(Scope::All.takes(&xbox));
        // An arcade stick that comes in on an Xbox slot is one too.
        let mut arcade = pad(Hand { kind: "arcade", ..XBOX }, "030000005e040000ff02000000007801");
        arcade.kind = "arcade";
        assert!(!plain.takes(&arcade));
        // With the monitor there, Xbox pads go through Core too; the one with motion still goes in as it is.
        let locked = scope(false, "switch", Some(DUALSENSE), false, true);
        assert!(locked.takes(&xbox) && locked.takes(&arcade) && !locked.takes(&dualsense));
        assert_eq!(beside(plain, [&locked].into_iter()), Scope::Emulated { real: None, xbox: true });
    }

    #[test]
    fn xbox_pads_go_through_core_only_beside_the_monitor() {
        assert!(locks(true, Some("retroarch")) && locks(true, Some("cemu")));
        assert!(!locks(false, Some("retroarch")), "no monitor: as before");
        for first_slot in ["xenia", "ppsspp", "mesen"] { assert!(!locks(true, Some(first_slot))); }
        assert!(!locks(true, None));
        let page = shown(Some((XBOX, "Xbox Series X Controller")), Some("nes"), "core", None, false, false, true);
        assert!(page.in_game.unwrap().label == "Xbox controller" && page.reason.unwrap().contains("the monitor"));
    }

    #[test]
    fn the_page_says_what_the_game_gets() {
        let real = shown(Some((DUALSENSE, "DualSense")), Some("switch"), "core", None, false, false, false);
        assert_eq!((real.in_game.as_ref().unwrap().kind.as_str(), real.gains.clone()), ("dualsense", vec!["motion"]));
        let own = shown(Some((DUALSENSE, "DualSense")), Some("ps2"), "core", None, false, false, false);
        assert_eq!(own.in_game.as_ref().unwrap().kind, "xbox");
        assert!(own.gains.is_empty() && own.reason.is_none());
        let his = shown(Some((DUALSENSE, "DualSense")), Some("switch"), "core", None, true, false, false);
        assert_eq!((his.choice.as_str(), his.in_game.unwrap().kind.as_str()), ("xbox", "xbox"));
        let layout = shown(Some((DUALSENSE, "DualSense")), Some("switch"), "core", None, false, true, false);
        assert_eq!((layout.in_game.unwrap().kind.as_str(), layout.reason.is_some()), ("xbox", true));
        let steam = shown(Some((STEAM, "Steam Controller")), Some("switch"), "core", None, false, false, false);
        assert_eq!((steam.in_game.unwrap().kind.as_str(), steam.gains), ("xbox", vec!["motion"]));
        let pc = shown(Some((DUALSENSE, "DualSense")), None, "core", None, false, false, false);
        assert_eq!(pc.in_game.unwrap().kind, "xbox");
        assert!(shown(None, None, "core", None, false, false, false).in_hands.is_none());
    }

    #[test]
    fn nothing_to_choose_with_anti_cheat_and_no_untried_shapes_anywhere() {
        let guarded = shown(Some((DUALSENSE, "DualSense")), None, "direct", Some(ANTI_CHEAT), false, false, false);
        assert!(guarded.choices.is_empty() && guarded.reason.unwrap().contains("anti-cheat"));
        assert_eq!(guarded.in_game.unwrap().kind, "dualsense");
        assert!(!PAD_SHAPES_READY);
        assert_eq!(offered(), ["auto", "xbox"]);
        assert!(choose("game", "dualsense").is_err());
    }
}
