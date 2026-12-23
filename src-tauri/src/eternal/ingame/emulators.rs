//! Core 3.0.0: which key or command each emulator takes for the right stick's four shortcuts (save, load, fast-forward,
//! rewind). Pure tables, tested below; ingame/mod.rs sends them.
//!
//! Where Core's own shortcut scheme is written into the emulator (emulator_hotkeys.rs: F2 save, F4 load, F9 fast-forward,
//! F3 rewind, the selected slot), those keys are used, since the scheme may have replaced the emulator's own. Where it
//! isn't (the scheme is off, or the emulator hasn't been opened since), the emulator's own default keys are used, but only
//! the ones Core is sure of; anything else is "not set" and the dial says so instead of pressing a guess. RetroArch goes
//! through its local command port when it answers (the scheme turns it on), else its default keys.

/// The four actions on the right stick.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum EmuAction { Save, Load, FastForward, Rewind }

impl EmuAction {
    pub fn from_id(id: &str) -> Option<Self> {
        Some(match id {
            "emu.save" => Self::Save,
            "emu.load" => Self::Load,
            "emu.ffToggle" => Self::FastForward,
            "emu.rewind" => Self::Rewind,
            _ => return None,
        })
    }
    pub fn id(self) -> &'static str {
        match self { Self::Save => "emu.save", Self::Load => "emu.load", Self::FastForward => "emu.ffToggle", Self::Rewind => "emu.rewind" }
    }
}

/// How one action reaches the emulator.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Way {
    /// A key tapped once (a toggle or a one-off: save, load, a fast-forward toggle).
    Tap { vk: u16, shift: bool },
    /// A key held down for as long as the stick is (rewind), or, for a toggle, from on until off (PPSSPP's fast-forward).
    Hold { vk: u16 },
    /// A key tapped again every `every_ms` while the stick is held (PPSSPP's rewind steps back one snapshot a press).
    Repeat { vk: u16, every_ms: u64 },
    /// RetroArch's command port; `repeat` sends it every 50 ms while held (REWIND), otherwise once.
    Retro { command: &'static str, repeat: bool },
    /// The emulator can't do it at all (no rewind on PlayStation 2).
    Cannot,
    /// It can, but Core doesn't know its key here (the scheme isn't written and the default isn't certain).
    NotSet,
}

/// One emulator Core knows by its program's name.
#[derive(Clone, Copy, Debug)]
pub struct Emulator {
    /// The start of its program's file name, lower case.
    pub program: &'static str,
    pub name: &'static str,
    /// What it plays, for "PlayStation 2 can't".
    pub console: &'static str,
    /// Core writes its shortcut scheme into this one (emulator_hotkeys.rs coverage).
    pub scheme: bool,
    /// It has save states at all.
    pub states: bool,
    pub rewind: bool,
}

const fn emu(program: &'static str, name: &'static str, console: &'static str, scheme: bool, states: bool, rewind: bool) -> Emulator {
    Emulator { program, name, console, scheme, states, rewind }
}

/// Every emulator Core recognises in front. Order matters only where one name starts another.
pub const EMULATORS: &[Emulator] = &[
    emu("retroarch", "RetroArch", "this core", true, true, true),
    emu("duckstation", "DuckStation", "PlayStation", true, true, true),
    emu("pcsx2", "PCSX2", "PlayStation 2", true, true, false),
    emu("ppsspp", "PPSSPP", "PSP", true, true, true),
    emu("dolphin", "Dolphin", "GameCube and Wii", true, true, false),
    emu("mgba", "mGBA", "Game Boy Advance", false, true, true),
    emu("rpcs3", "RPCS3", "PlayStation 3", false, true, false),
    emu("xemu", "xemu", "Xbox", false, true, false),
    emu("azahar", "Azahar", "3DS", false, true, false),
    emu("citra", "Citra", "3DS", false, true, false),
    emu("lime3ds", "Lime3DS", "3DS", false, true, false),
    emu("melonds", "melonDS", "DS", false, true, false),
    emu("ryujinx", "Ryujinx", "Switch", false, false, false),
    emu("eden", "Eden", "Switch", false, false, false),
    emu("citron", "Citron", "Switch", false, false, false),
    emu("yuzu", "yuzu", "Switch", false, false, false),
    emu("flycast", "Flycast", "Dreamcast", false, true, false),
    emu("redream", "Redream", "Dreamcast", false, true, false),
    emu("mame", "MAME", "arcade", false, true, false),
    emu("snes9x", "Snes9x", "Super Nintendo", false, true, true),
    emu("mesen", "Mesen", "NES", false, true, true),
    emu("bsnes", "bsnes", "Super Nintendo", false, true, true),
    emu("cemu", "Cemu", "Wii U", false, false, false),
    emu("xenia", "Xenia", "Xbox 360", false, false, false),
    emu("vita3k", "Vita3K", "PS Vita", false, false, false),
    emu("shadps4", "shadPS4", "PlayStation 4", false, false, false),
];

/// The emulator whose program this is (a path or a file name).
pub fn emulator_of(exe: &str) -> Option<&'static Emulator> {
    let file = exe.rsplit(['\\', '/']).next().unwrap_or(exe).to_ascii_lowercase();
    EMULATORS.iter().find(|emulator| file.starts_with(emulator.program))
}

// Virtual keys.
const F1: u16 = 0x70;
const fn f(n: u16) -> u16 { F1 + n - 1 }
const TAB: u16 = 0x09;
const SPACE: u16 = 0x20;
const KEY_R: u16 = 0x52;

/// Where Core's scheme is written (emulator_hotkeys.rs KEYS): the same keys in every emulator it covers.
fn scheme_way(emulator: &Emulator, action: EmuAction) -> Way {
    match action {
        EmuAction::Save => Way::Tap { vk: f(2), shift: false },
        EmuAction::Load => Way::Tap { vk: f(4), shift: false },
        // DuckStation's ToggleFastForward, PCSX2's ToggleTurbo and Dolphin's speed limit are toggles; PPSSPP's
        // Fast-forward only runs while its key is down.
        EmuAction::FastForward if emulator.program == "ppsspp" => Way::Hold { vk: f(9) },
        EmuAction::FastForward => Way::Tap { vk: f(9), shift: false },
        EmuAction::Rewind if !emulator.rewind => Way::Cannot,
        // PPSSPP's Rewind goes back one snapshot a press (one a second by default).
        EmuAction::Rewind if emulator.program == "ppsspp" => Way::Repeat { vk: f(3), every_ms: 900 },
        EmuAction::Rewind => Way::Hold { vk: f(3) },
    }
}

/// The emulator's own default keys, only where Core is sure of them (the same defaults emu_save.rs relies on).
fn default_way(emulator: &Emulator, action: EmuAction) -> Way {
    use EmuAction::*;
    if !emulator.states && matches!(action, Save | Load) { return Way::Cannot; }
    if action == Rewind && !emulator.rewind { return Way::Cannot; }
    match (emulator.program, action) {
        // RetroArch's defaults: F2 save, F4 load, Space fast-forward on/off, R rewind while held.
        ("retroarch", Save) => Way::Tap { vk: f(2), shift: false },
        ("retroarch", Load) => Way::Tap { vk: f(4), shift: false },
        ("retroarch", FastForward) => Way::Tap { vk: SPACE, shift: false },
        ("retroarch", Rewind) => Way::Hold { vk: KEY_R },
        // DuckStation: F2 save and F1 load the selected slot.
        ("duckstation", Save) => Way::Tap { vk: f(2), shift: false },
        ("duckstation", Load) => Way::Tap { vk: f(1), shift: false },
        // PCSX2: F1 save, F3 load the current slot, Tab turbo on/off.
        ("pcsx2", Save) => Way::Tap { vk: f(1), shift: false },
        ("pcsx2", Load) => Way::Tap { vk: f(3), shift: false },
        ("pcsx2", FastForward) => Way::Tap { vk: TAB, shift: false },
        // PPSSPP: F2 save, F4 load.
        ("ppsspp", Save) => Way::Tap { vk: f(2), shift: false },
        ("ppsspp", Load) => Way::Tap { vk: f(4), shift: false },
        // Dolphin and mGBA: every slot has its own key; slot 8 (Shift+F8 saves, F8 loads), as save-before-close uses.
        ("dolphin" | "mgba", Save) => Way::Tap { vk: f(8), shift: true },
        ("dolphin" | "mgba", Load) => Way::Tap { vk: f(8), shift: false },
        // Dolphin's Tab turns the speed limit off and on.
        ("dolphin", FastForward) => Way::Tap { vk: TAB, shift: false },
        _ => Way::NotSet,
    }
}

/// How `action` reaches `emulator`. `scheme_written`: Core's scheme is on and written into this emulator's settings.
/// `retro_port`: RetroArch's command port answered.
pub fn way(emulator: &Emulator, action: EmuAction, scheme_written: bool, retro_port: bool) -> Way {
    if emulator.program == "retroarch" {
        if action == EmuAction::Rewind && !emulator.rewind { return Way::Cannot; }
        if retro_port {
            return match action {
                EmuAction::Save => Way::Retro { command: "SAVE_STATE", repeat: false },
                EmuAction::Load => Way::Retro { command: "LOAD_STATE", repeat: false },
                EmuAction::FastForward => Way::Retro { command: "FAST_FORWARD", repeat: false },
                EmuAction::Rewind => Way::Retro { command: "REWIND", repeat: true },
            };
        }
        return default_way(emulator, action);
    }
    if !emulator.states && matches!(action, EmuAction::Save | EmuAction::Load) { return Way::Cannot; }
    if emulator.scheme && scheme_written { scheme_way(emulator, action) } else { default_way(emulator, action) }
}

/// What the dial says about an action that can't run: "cannot" (the console has none) or "not-set" (Core doesn't know the
/// key here). None when it runs.
pub fn unavailable(way: Way, emulator: &Emulator, action: EmuAction) -> Option<&'static str> {
    match way {
        Way::Cannot if !emulator.states => Some("no-states"),
        Way::Cannot if action == EmuAction::Rewind => Some("no-rewind"),
        Way::Cannot => Some("cannot"),
        Way::NotSet => Some("not-set"),
        _ => None,
    }
}

/// For the log: the key or command, in words ("F2", "Shift+F8", "SAVE_STATE").
pub fn describe(way: Way) -> String {
    let key = |vk: u16| match vk {
        0x70..=0x87 => format!("F{}", vk - F1 + 1),
        TAB => "Tab".into(),
        SPACE => "Space".into(),
        0x41..=0x5A => char::from(vk as u8).to_string(),
        other => format!("key 0x{other:02X}"),
    };
    match way {
        Way::Tap { vk, shift } => format!("{}{}", if shift { "Shift+" } else { "" }, key(vk)),
        Way::Hold { vk } => format!("{} held", key(vk)),
        Way::Repeat { vk, every_ms } => format!("{} every {every_ms} ms", key(vk)),
        Way::Retro { command, .. } => format!("RetroArch command {command}"),
        Way::Cannot => "none (it can't)".into(),
        Way::NotSet => "none (key not set)".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn by(program: &str) -> &'static Emulator { EMULATORS.iter().find(|e| e.program == program).unwrap() }

    #[test]
    fn knows_emulators_by_their_programs() {
        assert_eq!(emulator_of(r"C:\Emu\duckstation-qt-x64-ReleaseLTCG.exe").map(|e| e.name), Some("DuckStation"));
        assert_eq!(emulator_of("pcsx2-qt.exe").map(|e| e.name), Some("PCSX2"));
        assert_eq!(emulator_of("PPSSPPWindows64.exe").map(|e| e.name), Some("PPSSPP"));
        assert_eq!(emulator_of("Dolphin.exe").map(|e| e.name), Some("Dolphin"));
        assert_eq!(emulator_of("Cemu.exe").map(|e| e.name), Some("Cemu"));
        assert!(emulator_of("eldenring.exe").is_none());
        assert!(emulator_of("Cyberpunk2077.exe").is_none());
    }

    #[test]
    fn the_scheme_keys_win_where_written() {
        for program in ["duckstation", "pcsx2", "ppsspp", "dolphin"] {
            let e = by(program);
            assert_eq!(way(e, EmuAction::Save, true, false), Way::Tap { vk: 0x71, shift: false }, "{program} save");
            assert_eq!(way(e, EmuAction::Load, true, false), Way::Tap { vk: 0x73, shift: false }, "{program} load");
        }
        assert_eq!(way(by("duckstation"), EmuAction::FastForward, true, false), Way::Tap { vk: 0x78, shift: false });
        assert_eq!(way(by("ppsspp"), EmuAction::FastForward, true, false), Way::Hold { vk: 0x78 });
        assert_eq!(way(by("duckstation"), EmuAction::Rewind, true, false), Way::Hold { vk: 0x72 });
        assert!(matches!(way(by("ppsspp"), EmuAction::Rewind, true, false), Way::Repeat { vk: 0x72, .. }));
    }

    #[test]
    fn defaults_where_the_scheme_is_not_written() {
        assert_eq!(way(by("pcsx2"), EmuAction::Save, false, false), Way::Tap { vk: 0x70, shift: false });
        assert_eq!(way(by("pcsx2"), EmuAction::Load, false, false), Way::Tap { vk: 0x72, shift: false });
        assert_eq!(way(by("duckstation"), EmuAction::Load, false, false), Way::Tap { vk: 0x70, shift: false });
        assert_eq!(way(by("dolphin"), EmuAction::Save, false, false), Way::Tap { vk: 0x77, shift: true });
        assert_eq!(way(by("mgba"), EmuAction::Load, false, false), Way::Tap { vk: 0x77, shift: false });
        // Not certain of DuckStation's own fast-forward key: not set, never guessed.
        assert_eq!(way(by("duckstation"), EmuAction::FastForward, false, false), Way::NotSet);
    }

    #[test]
    fn what_cannot_be_done_says_why() {
        let ps2 = by("pcsx2");
        let rewind = way(ps2, EmuAction::Rewind, true, false);
        assert_eq!(rewind, Way::Cannot);
        assert_eq!(unavailable(rewind, ps2, EmuAction::Rewind), Some("no-rewind"));
        let cemu = by("cemu");
        let save = way(cemu, EmuAction::Save, false, false);
        assert_eq!(unavailable(save, cemu, EmuAction::Save), Some("no-states"));
        let duck = by("duckstation");
        assert_eq!(unavailable(way(duck, EmuAction::Save, true, false), duck, EmuAction::Save), None);
        assert_eq!(unavailable(way(by("rpcs3"), EmuAction::Save, false, false), by("rpcs3"), EmuAction::Save), Some("not-set"));
    }

    #[test]
    fn retroarch_uses_its_port_when_it_answers() {
        let ra = by("retroarch");
        assert_eq!(way(ra, EmuAction::Save, true, true), Way::Retro { command: "SAVE_STATE", repeat: false });
        assert_eq!(way(ra, EmuAction::Rewind, true, true), Way::Retro { command: "REWIND", repeat: true });
        assert_eq!(way(ra, EmuAction::Save, true, false), Way::Tap { vk: 0x71, shift: false });
        assert_eq!(describe(way(ra, EmuAction::FastForward, false, false)), "Space");
    }

    #[test]
    fn ids_round_trip() {
        for id in ["emu.save", "emu.load", "emu.ffToggle", "emu.rewind"] {
            assert_eq!(EmuAction::from_id(id).map(EmuAction::id), Some(id));
        }
        assert!(EmuAction::from_id("pc.fps").is_none());
    }
}
