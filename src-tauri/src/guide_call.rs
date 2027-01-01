// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
// The answers of a call over one game window. Home, or the shortcut of the Control Center, opens them;
// only then may a fresh button press become a response to that call.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) struct Target { pub id: u64, pub window: isize }

#[derive(Debug, PartialEq, Eq)]
pub(super) struct Answer { pub id: u64, pub accept: bool }

#[derive(Default)]
pub(super) struct Buttons {
    pub accept: bool,
    pub decline: bool,
    pub modified: bool,
}

#[derive(Default)]
pub(super) struct CallInput {
    target: Option<Target>,
    neutral: bool,
}

impl CallInput {
    pub(super) fn sample(&mut self, target: Option<Target>, buttons: Buttons, devices_changed: bool) -> Option<Answer> {
        let ready = self.target == target && self.neutral && !buttons.modified && !devices_changed;
        self.target = target;
        // A chord must be released in full. Releasing just one of its keys
        // cannot become a fresh press of the other one.
        self.neutral = target.is_some() && !(buttons.modified || buttons.accept || buttons.decline);
        let id = target?.id;
        (ready && buttons.accept != buttons.decline).then_some(Answer { id, accept: buttons.accept })
    }
}

#[cfg(test)]
mod call_tests {
    use super::*;

    const OPTIONS: Option<Target> = Some(Target { id: 8, window: 20 });
    fn a() -> Buttons { Buttons { accept: true, ..Default::default() } }
    fn b() -> Buttons { Buttons { decline: true, ..Default::default() } }

    #[test]
    fn opening_never_answers_a_button_held_in_the_game() {
        for (button, accept) in [(a as fn() -> Buttons, true), (b, false)] {
            let mut input = CallInput::default();
            input.sample(None, Buttons::default(), false);
            assert_eq!(input.sample(OPTIONS, button(), false), None);
            assert_eq!(input.sample(OPTIONS, button(), false), None);
            assert_eq!(input.sample(OPTIONS, Buttons::default(), false), None);
            assert_eq!(input.sample(OPTIONS, button(), false), Some(Answer { id: 8, accept }));
            assert_eq!(input.sample(OPTIONS, button(), false), None);
        }
    }

    #[test]
    fn focus_window_call_and_new_pad_each_require_neutral() {
        for next in [None, Some(Target { id: 8, window: 21 }), Some(Target { id: 9, window: 20 }), OPTIONS] {
            let mut input = CallInput::default();
            input.sample(OPTIONS, Buttons::default(), false);
            assert_eq!(input.sample(next, a(), next == OPTIONS), None);
            assert_eq!(input.sample(next, a(), false), None);
            assert_eq!(input.sample(OPTIONS, a(), false), None);
        }
    }

    #[test]
    fn conflicting_buttons_and_shortcuts_are_consumed_until_both_release() {
        for chord in [Buttons { decline: true, ..a() }, Buttons { modified: true, ..a() }] {
            let mut input = CallInput::default();
            input.sample(OPTIONS, Buttons::default(), false);
            assert_eq!(input.sample(OPTIONS, chord, false), None);
            assert_eq!(input.sample(OPTIONS, a(), false), None);
            assert_eq!(input.sample(OPTIONS, Buttons::default(), false), None);
            assert_eq!(input.sample(OPTIONS, b(), false), Some(Answer { id: 8, accept: false }));
        }
    }
}
