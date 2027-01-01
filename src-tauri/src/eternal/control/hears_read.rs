//! Core 4.1.0 (board M41Test): reading which of Core's stand-in's buttons an emulator's own settings file gives each console
//! button. Pure text in, pairs out (no crate imports, so it's tried on its own). Only files whose shape Core knows: PCSX2 and
//! DuckStation (`[Pad1]`), and Dolphin (`[GCPad1]`). Nothing is ever written here.

/// The lines of one section, as (key, value).
fn section<'a>(text: &'a str, name: &str) -> Vec<(&'a str, &'a str)> {
    let mut inside = false;
    let mut out = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if line.starts_with('[') { inside = line.trim_matches(|c| c == '[' || c == ']') == name; continue; }
        if let Some((key, value)) = line.split_once('=').filter(|_| inside) { out.push((key.trim(), value.trim())); }
    }
    out
}

/// The stand-in's control an input's name stands for ("FaceSouth", "A", "Button S", "+LeftTrigger"); None: something else.
pub fn control_of(input: &str) -> Option<&'static str> {
    Some(match input.trim().trim_matches('`').trim_start_matches(['+', '-']) {
        "FaceSouth" | "A" | "Button S" | "Button A" => "a",
        "FaceEast" | "B" | "Button E" | "Button B" => "b",
        "FaceWest" | "X" | "Button W" | "Button X" => "x",
        "FaceNorth" | "Y" | "Button N" | "Button Y" => "y",
        "DPadUp" | "Pad N" => "up", "DPadDown" | "Pad S" => "down", "DPadLeft" | "Pad W" => "left", "DPadRight" | "Pad E" => "right",
        "LeftShoulder" | "Shoulder L" => "lb", "RightShoulder" | "Shoulder R" => "rb",
        "LeftTrigger" | "Trigger L" => "lt", "RightTrigger" | "Trigger R" => "rt",
        "Back" | "View" => "view", "Start" | "Menu" => "menu", "LeftStick" | "Thumb L" => "l3", "RightStick" | "Thumb R" => "r3",
        _ => return None,
    })
}

/// What a settings file says for player 1.
#[derive(Debug, Default, PartialEq)]
pub struct Said {
    /// Console button → the stand-in's control.
    pub map: Vec<(&'static str, &'static str)>,
    /// What it listens to instead of a controller ("the keyboard").
    pub other: Option<&'static str>,
}

const PLAYSTATION: [(&str, &str); 14] = [("Up", "up"), ("Down", "down"), ("Left", "left"), ("Right", "right"), ("Cross", "cross"), ("Circle", "circle"),
    ("Square", "square"), ("Triangle", "triangle"), ("L1", "l1"), ("R1", "r1"), ("L2", "l2"), ("R2", "r2"), ("Select", "select"), ("Start", "start")];
const GAMECUBE: [(&str, &str); 12] = [("D-Pad/Up", "up"), ("D-Pad/Down", "down"), ("D-Pad/Left", "left"), ("D-Pad/Right", "right"), ("Buttons/A", "a"),
    ("Buttons/B", "b"), ("Buttons/X", "x"), ("Buttons/Y", "y"), ("Buttons/Z", "z"), ("Triggers/L", "l"), ("Triggers/R", "r"), ("Buttons/Start", "start")];

/// PCSX2 and DuckStation: `Cross = XInput-0/A` (or `SDL-0/FaceSouth`). None: nothing set for player 1 there yet.
pub fn playstation(text: &str) -> Option<Said> {
    let lines = section(text, "Pad1");
    let bound: Vec<_> = PLAYSTATION.iter().filter_map(|(key, id)| lines.iter().find(|(name, _)| name == key).map(|(_, value)| (*id, *value))).collect();
    if bound.is_empty() { return None; }
    let map: Vec<_> = bound.iter().filter_map(|(id, value)| value.split_once('/').and_then(|(_, input)| control_of(input)).map(|control| (*id, control))).collect();
    let keyboard = bound.iter().all(|(_, value)| value.starts_with("Keyboard"));
    Some(Said { map, other: keyboard.then_some("the keyboard") })
}

/// Dolphin: `Device = SDL/0/...` and ``Buttons/A = `Button S` ``. None: nothing set for the first GameCube controller yet.
pub fn gamecube(text: &str) -> Option<Said> {
    let lines = section(text, "GCPad1");
    let device = lines.iter().find(|(key, _)| *key == "Device")?.1;
    let map = GAMECUBE.iter().filter_map(|(key, id)| lines.iter().find(|(name, _)| name == key).and_then(|(_, value)| control_of(value)).map(|control| (*id, control))).collect();
    Some(Said { map, other: device.contains("Keyboard").then_some("the keyboard") })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_playstation_pad_is_read_by_xbox_slot_and_by_count() {
        let text = "[UI]\nCross = 1\n[Pad1]\nType = DualShock2\nUp = XInput-0/DPadUp\nCross = XInput-0/A\nCircle = XInput-0/B\nL2 = XInput-0/+LeftTrigger\n[Pad2]\nCross = Keyboard/K\n";
        let said = playstation(text).unwrap();
        assert_eq!(said, Said { map: vec![("up", "up"), ("cross", "a"), ("circle", "b"), ("l2", "lt")], other: None });
        assert_eq!(playstation("[Pad1]\nCross = SDL-0/FaceEast\n").unwrap().map, [("cross", "b")]);
        assert_eq!(playstation("[Pad1]\nType = None\n"), None);
    }

    #[test]
    fn a_map_on_the_keyboard_says_so() {
        assert_eq!(playstation("[Pad1]\nUp = Keyboard/Up\nCross = Keyboard/K\n").unwrap().other, Some("the keyboard"));
        assert_eq!(gamecube("[GCPad1]\nDevice = DInput/0/Keyboard Mouse\nButtons/A = X\n").unwrap().other, Some("the keyboard"));
    }

    #[test]
    fn a_gamecube_pad_is_read_from_dolphins_own_file() {
        let text = "[GCPad1]\nDevice = SDL/0/Xbox One S Controller\nButtons/A = `Button S`\nButtons/Z = `Shoulder R`\nButtons/Start = Start\nTriggers/L = `Trigger L`\nD-Pad/Up = `Pad N`\n[GCPad2]\nButtons/A = `Button N`\n";
        assert_eq!(gamecube(text).unwrap().map, [("up", "up"), ("a", "a"), ("z", "rb"), ("l", "lt"), ("start", "menu")]);
        assert_eq!(gamecube("[GCPad2]\nDevice = SDL/0/x\n"), None);
    }
}
