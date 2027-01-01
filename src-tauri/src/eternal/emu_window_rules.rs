//! Core 4.1.0 (tour items 5 and 43): what an emulator's window should look like, and when Core asks it again. Pure: no
//! Windows calls here (emu_windows.rs reads the windows and presses the keys).
//!
//! An emulator with a full screen of its own hides its title bar and its menu only in that full screen. Core used to ask once,
//! then only checked the window's size, and took the frame off a window that came back: the menu stayed, and two of Core's
//! checks undid each other for a whole game (Breath of the Wild, 31 Dec). Now one rule owns these windows.

use std::time::Duration;

/// The emulator's own full-screen key.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Toggle { F11, AltEnter }

/// How an emulator goes full screen by itself.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Own {
    /// None: it has no key for it here (melonDS on one screen), so Core only looks.
    pub toggle: Option<Toggle>,
    /// It reads the key from its window's own messages, so the key can go to that window alone, whatever is in front.
    pub posts: bool,
}

/// The emulators whose window belongs to this rule, by preset and program. The others keep Core's own fit: MAME is started in
/// a window on purpose, RetroArch and the rest were never seen with a bar.
pub fn own(preset: &str, program: &str) -> Option<Own> {
    let program = program.to_ascii_lowercase();
    let named = |names: &[&str]| names.iter().any(|name| program.starts_with(name));
    let (toggle, posts) = match preset {
        "xenia" if named(&["xenia"]) => (Some(Toggle::F11), true),
        "cemu" if named(&["cemu"]) => (Some(Toggle::F11), true),
        "azahar" if named(&["azahar"]) => (Some(Toggle::F11), false),
        "melonds" if named(&["melonds"]) => (None, false),
        "duckstation" if named(&["duckstation"]) => (Some(Toggle::F11), false),
        "ppsspp" if named(&["ppsspp"]) => (Some(Toggle::F11), false),
        "pcsx2" if named(&["pcsx2"]) => (Some(Toggle::AltEnter), false),
        "dolphin" if named(&["dolphin"]) => (Some(Toggle::AltEnter), false),
        "rpcs3" if named(&["rpcs3"]) => (Some(Toggle::AltEnter), false),
        _ => return None,
    };
    Some(Own { toggle, posts })
}

/// Whether the launch asks for a window on purpose (an option of his own): then the window is left to him.
pub fn windowed(args: &[String]) -> bool {
    args.iter().take_while(|arg| arg.as_str() != "--").any(|arg| {
        let arg = arg.to_ascii_lowercase();
        arg == "-nofullscreen" || arg == "--windowed"
            || arg.split_once('=').is_some_and(|(name, value)| (name.ends_with("fullscreen") || name == "-f")
                && !name.contains("borderless") && matches!(value, "false" | "0" | "no" | "off"))
    })
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Area { pub left: i32, pub top: i32, pub right: i32, pub bottom: i32 }
impl Area {
    pub fn of(x: i32, y: i32, width: u32, height: u32) -> Area { Area { left: x, top: y, right: x + width as i32, bottom: y + height as i32 } }
    /// The middle of `other` is on this screen.
    pub fn holds(&self, other: &Area) -> bool {
        let (x, y) = ((other.left + other.right) / 2, (other.top + other.bottom) / 2);
        x >= self.left && x < self.right && y >= self.top && y < self.bottom
    }
    /// `inner` covers this screen, give or take a rounding.
    fn covered_by(&self, inner: &Area) -> bool {
        const SLACK: i32 = 6;
        inner.left <= self.left + SLACK && inner.top <= self.top + SLACK && inner.right >= self.right - SLACK && inner.bottom >= self.bottom - SLACK
    }
}

/// A window as Windows reports it.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Shape { pub window: Area, pub client: Area, pub caption: bool, pub menu: bool }

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Look {
    /// The picture covers its screen, with no title bar and no menu.
    Full,
    Title,
    Menu,
    /// No bar, and the picture doesn't reach the screen's edges.
    Gap,
    /// On the other screen.
    Elsewhere,
}

impl Look {
    pub fn words(self) -> &'static str {
        match self {
            Look::Full => "full screen, no bar", Look::Title => "a title bar shows", Look::Menu => "a menu shows",
            Look::Gap => "the picture doesn't reach the edges", Look::Elsewhere => "it's on the other screen",
        }
    }
}

/// What a window looks like on the screen it belongs to. The size alone never passes: a window as large as the screen with its
/// bar showing is not full screen.
pub fn look(shape: &Shape, screen: &Area) -> Look {
    if !screen.holds(&shape.window) { Look::Elsewhere }
    else if shape.caption { Look::Title }
    else if shape.menu { Look::Menu }
    else if !screen.covered_by(&shape.client) { Look::Gap }
    else { Look::Full }
}

/// How long the key is held: melonDS looks at its keys once per picture, and at 30 pictures a second one takes 33 ms.
pub const HOLD: Duration = Duration::from_millis(100);

/// The pause after each time Core asked. It grows, and the count ends it.
const PAUSES: [u64; 7] = [2, 4, 10, 25, 60, 120, 240];
/// Asked this often with no lasting result: Core stops and says so in the log.
pub const MOST: usize = PAUSES.len();
/// Only a long quiet stretch in full screen gives a window its asks back (it used to be 4 seconds, so it never ended).
const SETTLED: Duration = Duration::from_secs(300);
/// A bar must have been there this long before a key is pressed: a window on its way to full screen has one for a moment.
const STEADY: Duration = Duration::from_millis(700);

/// One window's asks. Times are since the watch began.
#[derive(Clone, Debug, Default)]
pub struct Asks { asked: usize, last: Option<Duration>, wrong_since: Option<Duration>, full_since: Option<Duration>, been_full: bool, gave_up: bool }

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Step { Nothing, Ask(usize), GiveUp }

impl Asks {
    /// One look. `grace`: how long the emulator gets to go full screen by itself at the start (a key pressed before its own
    /// start option has worked would undo it). `ready`: the emulator is in front, and nothing of Core's is over it.
    pub fn step(&mut self, now: Duration, look: Look, ready: bool, grace: Duration) -> Step {
        if look == Look::Full {
            let since = *self.full_since.get_or_insert(now);
            self.wrong_since = None;
            self.been_full = true;
            if now.saturating_sub(since) >= SETTLED { self.asked = 0; self.last = None; self.gave_up = false; }
            return Step::Nothing;
        }
        self.full_since = None;
        let since = *self.wrong_since.get_or_insert(now);
        let wait = if self.been_full { STEADY } else { grace.max(STEADY) };
        if !ready || self.gave_up || now.saturating_sub(since) < wait { return Step::Nothing; }
        if self.asked > 0 {
            let pause = Duration::from_secs(PAUSES[self.asked.min(MOST) - 1]);
            if self.last.is_some_and(|last| now.saturating_sub(last) < pause) { return Step::Nothing; }
            if self.asked >= MOST { self.gave_up = true; return Step::GiveUp; }
        }
        self.asked += 1;
        self.last = Some(now);
        Step::Ask(self.asked)
    }
    /// Core asked outside the watch (the placing at the start).
    pub fn placed(&mut self, full: bool) { self.been_full = full; }
}

/// Which of an emulator's windows is the one for the monitor, from its title and whether another window owns it. Known the
/// moment it opens, before Core has placed anything.
pub fn second_by_name(emulator: &str, owned: bool, title: &str) -> bool {
    match emulator {
        "melonds" => owned && title.contains("melonDS"),
        "azahar" => !owned && title.contains("Secondary"),
        "cemu" => title.contains("GamePad View"),
        _ => false,
    }
}

/// Whether one key that turns every window of the emulator at once (melonDS) helps now: only when none of them is full screen,
/// or it would take the good one out.
pub fn together(looks: &[Look]) -> bool { !looks.is_empty() && looks.iter().all(|look| *look != Look::Full) }

#[cfg(test)]
mod tests {
    use super::*;

    const TV: Area = Area { left: 0, top: 0, right: 3840, bottom: 2160 };
    const DESK: Area = Area { left: 960, top: 2160, right: 2880, bottom: 3240 };
    fn s(ms: u64) -> Duration { Duration::from_millis(ms) }

    #[test]
    fn a_window_as_big_as_the_screen_with_its_bar_is_not_full_screen() {
        let full = Shape { window: TV, client: TV, caption: false, menu: false };
        assert_eq!(look(&full, &TV), Look::Full);
        assert_eq!(look(&Shape { caption: true, client: Area { top: 60, ..TV }, ..full }, &TV), Look::Title);
        // Xenia and Cemu, frame taken off by Core: same size as the TV, the menu still there.
        assert_eq!(look(&Shape { menu: true, client: Area { top: 40, ..TV }, ..full }, &TV), Look::Menu);
        assert_eq!(look(&Shape { client: Area { top: 40, ..TV }, ..full }, &TV), Look::Gap);
        // One pixel taller than the screen (Eden) is fine.
        assert_eq!(look(&Shape { client: Area { bottom: 2161, ..TV }, ..full }, &TV), Look::Full);
    }

    #[test]
    fn the_second_window_on_the_tv_is_in_the_wrong_place_even_full_screen() {
        let on_tv = Shape { window: TV, client: TV, caption: false, menu: false };
        assert_eq!(look(&on_tv, &DESK), Look::Elsewhere);
        assert_eq!(look(&Shape { window: DESK, client: DESK, ..on_tv }, &DESK), Look::Full);
    }

    #[test]
    fn the_start_option_gets_its_time_before_any_key() {
        let mut asks = Asks::default();
        assert_eq!(asks.step(s(0), Look::Title, true, s(5000)), Step::Nothing);
        assert_eq!(asks.step(s(4000), Look::Title, true, s(5000)), Step::Nothing);
        assert_eq!(asks.step(s(4500), Look::Full, true, s(5000)), Step::Nothing);
        // Escape later: seen quickly, but not in the first moment.
        assert_eq!(asks.step(s(60_000), Look::Menu, true, s(5000)), Step::Nothing);
        assert_eq!(asks.step(s(60_500), Look::Menu, true, s(5000)), Step::Nothing);
        assert_eq!(asks.step(s(60_800), Look::Menu, true, s(5000)), Step::Ask(1));
    }

    #[test]
    fn nothing_is_pressed_while_another_window_is_in_front() {
        let mut asks = Asks::default();
        for at in 0..100 { assert_eq!(asks.step(s(at * 1000), Look::Menu, false, s(0)), Step::Nothing); }
        assert_eq!(asks.step(s(100_000), Look::Menu, true, s(0)), Step::Ask(1));
    }

    #[test]
    fn the_asks_grow_apart_and_end_and_a_few_quiet_seconds_dont_start_them_again() {
        // The 31 Dec game: the bar back every few seconds for hours. 45 changes in 90 seconds then; now a handful in all.
        let mut asks = Asks::default();
        let (mut asked, mut gave_up) = (Vec::new(), 0);
        for at in (0..7_200_000u64).step_by(500) {
            // Full screen for 4.5 s after every ask, then the bar again.
            let full = asked.last().is_some_and(|last| at - last < 4_500);
            match asks.step(s(at), if full { Look::Full } else { Look::Menu }, true, s(0)) {
                Step::Ask(_) => asked.push(at), Step::GiveUp => gave_up += 1, Step::Nothing => {}
            }
        }
        assert_eq!((asked.len(), gave_up), (MOST, 1));
        let pauses: Vec<u64> = asked.windows(2).map(|two| two[1] - two[0]).collect();
        assert!(pauses[2..].windows(2).all(|two| two[1] > two[0]), "{pauses:?}");
    }

    #[test]
    fn a_long_quiet_stretch_gives_the_asks_back() {
        let mut asks = Asks { asked: MOST, last: Some(s(0)), gave_up: true, ..Default::default() };
        assert_eq!(asks.step(s(1000), Look::Full, true, s(0)), Step::Nothing);
        assert_eq!(asks.step(s(302_000), Look::Full, true, s(0)), Step::Nothing);
        asks.step(s(303_000), Look::Title, true, s(0));
        assert_eq!(asks.step(s(304_000), Look::Title, true, s(0)), Step::Ask(1));
    }

    #[test]
    fn only_emulators_with_a_full_screen_of_their_own_are_taken_over() {
        for (preset, program) in [("xenia", "xenia_canary.exe"), ("cemu", "Cemu.exe"), ("cemu", "Cemu-Aster-FrameReady-2.6.exe"),
            ("azahar", "azahar.exe"), ("duckstation", "duckstation-qt-x64-ReleaseLTCG.exe"), ("pcsx2", "pcsx2-qt.exe"),
            ("ppsspp", "PPSSPPWindows64.exe"), ("dolphin", "Dolphin.exe"), ("rpcs3", "rpcs3.exe")] {
            assert!(own(preset, program).is_some_and(|own| own.toggle.is_some()), "{preset}");
        }
        assert_eq!(own("melonds", "melonDS.exe"), Some(Own { toggle: None, posts: false }));
        assert!(own("mame", "mame.exe").is_none(), "MAME runs in a window Core makes full screen");
        assert!(own("retroarch", "retroarch.exe").is_none());
        assert!(own("cemu", "other.exe").is_none());
    }

    #[test]
    fn a_window_he_asked_for_stays_his() {
        let args = |list: &[&str]| list.iter().map(|arg| arg.to_string()).collect::<Vec<_>>();
        assert!(windowed(&args(&["--fullscreen=false", "game"])));
        assert!(windowed(&args(&["-nofullscreen"])));
        assert!(windowed(&args(&["--config", "Dolphin.Display.Fullscreen=False"])));
        assert!(!windowed(&args(&["--fullscreen=true"])));
        assert!(!windowed(&args(&["--config", "Graphics.Settings.BorderlessFullscreen=False"])));
        assert!(!windowed(&args(&["-batch", "--", "--windowed"])));
    }

    #[test]
    fn the_second_window_is_known_the_moment_it_opens() {
        assert!(second_by_name("azahar", false, "Azahar 2127.1 | Dragon Ball Fusions | Secondary Window"));
        assert!(!second_by_name("azahar", false, "Azahar 2127.1 | Dragon Ball Fusions"));
        assert!(second_by_name("cemu", false, "GamePad View - FPS: 30.00"));
        assert!(second_by_name("melonds", true, "[p1] [w2] melonDS 1.1"));
        assert!(!second_by_name("melonds", true, "Emu settings"));
        assert!(!second_by_name("melonds", false, "melonDS 1.1"));
    }

    #[test]
    fn one_key_for_both_windows_is_only_pressed_when_neither_is_full_screen() {
        assert!(together(&[Look::Title, Look::Title]));
        assert!(!together(&[Look::Full, Look::Title]), "it would take the good one out");
        assert!(!together(&[]));
    }
}
