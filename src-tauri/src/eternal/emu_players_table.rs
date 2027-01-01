//! Core 4.1.0 (review of 4.0.1, item 3, "The test, once per emulator"): his own list (the DolphinBar's four Wii slots first,
//! then the real Steam Controller, then Core's stand-in) goes through each emulator's own setup, and player 1 is the stand-in.
//! Part of emulators.rs, so it reaches the setup code as it is. The list arriving late is in emu_players.rs's own tests; the
//! emulators with no setup of their own (MAME, mGBA, Vita3K, shadPS4, Mupen64Plus, PPSSPP and the rest) rest on the
//! environment tested there.

use super::*;
use crate::eternal::emu_players::tests::{his_list, his_players, with_players};

/// The stand-in as SDL writes its id, and the real pads' ids, which must never appear.
const STAND_IN: &str = "030000005e040000ea02000000007800";
const REAL: [&str; 2] = ["de280000", "7e050000"];

fn clean(text: &str) { for id in REAL { assert!(!text.contains(id), "{id} in {text}"); } }

#[test]
fn every_emulators_player_one_is_the_stand_in() {
    assert_eq!(his_list(false).len(), 6);
    with_players(his_players(), || {
        let pads = crate::guide::connected_pads();
        let names: Vec<_> = crate::eternal::steam_controller::pads_for_emulators().into_iter().filter_map(|pad| pad.sdl_name).collect();
        let guids = crate::guide::connected_pad_guids();
        assert_eq!(names, ["Xbox One S Controller"]);

        // Flycast: port A is its place in the list.
        let flycast = flycast_pad_config(&crate::eternal::emu_players::places(&pads), &Overrides::default());
        assert_eq!(flycast, ["-config", "input:maple_sdl_joystick_0=0", "-config", "input:device1=0"]);

        // xemu: port 1 by its id.
        let mut document = toml_edit::DocumentMut::new();
        assert!(xemu_video::pad_ports(&mut document, &guids, &Overrides::default()).unwrap());
        let text = document.to_string();
        assert!(text.contains(&format!("port1 = \"{STAND_IN}\"")) && !text.contains("port2 "), "{text}");
        clean(&text);

        // Cemu: its Xbox slot.
        assert_eq!(emulator_motion::cemu_pads(false), [emulator_motion::CemuPad::XInput(0)]);

        // RPCS3 and Dolphin: by name, the first of that name.
        assert_eq!(crate::rpcs3_pads::device_names(names.iter().map(String::as_str)), ["Xbox One S Controller 1"]);
        let rpcs3 = crate::rpcs3_pads::configure("", &["Xbox One S Controller 1".to_owned()]).expect("a new profile");
        assert!(rpcs3.contains("Xbox One S Controller 1"));
        let dolphin = crate::dolphin_pads::names_to_devices(names.iter().map(String::as_str));
        assert_eq!(dolphin, ["SDL/0/Xbox One S Controller"]);
        let gamecube = crate::dolphin_pads::pads("", &dolphin, [true; 4]).0.expect("port 1 is set");
        assert!(gamecube.contains("Device = SDL/0/Xbox One S Controller"), "{gamecube}");

        // Eden: by its id.
        let eden = crate::eden_setup::pads_for("[Controls]\n", &guids, false).expect("player 1 is set");
        assert!(eden.lines().any(|line| line.starts_with("player_0_button_a=") && line.contains(STAND_IN)), "{eden}");
        clean(&eden);

        // Azahar: every pad it sees, and the stand-in is the only one it is left to see.
        assert_eq!(emulator_motion::azahar_pad_guid(false).as_deref(), Some("0"));
    });
}
