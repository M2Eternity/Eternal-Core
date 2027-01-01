// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! How a DualSense carries sound over Bluetooth: the reports, the Opus packets inside them and what turns them into
//! samples. The layout is the one published by dsz (MaximumFreak, MIT) and DualSense Companion (vingt-2, MIT).
use std::ptr::{null, null_mut};

/// Ten milliseconds at 48 kHz.
pub(crate) const FRAME: usize = 480;
/// What Windows asks for as the length of an output report of this pad over Bluetooth.
pub(crate) const REPORT: usize = 547;
/// The sound of one speaker report: it plays 1024 samples in 21.333 ms.
pub(crate) const BLOCK: usize = 1024;
/// One Opus packet for the speaker: 10 ms at 160 kbit/s, always this long.
const PACKET: usize = 200;

/// The pad's own check: a CRC-32 with one byte in front, 0xA1 for what it sends and 0xA2 for what it receives.
pub(crate) fn crc(prefix: u8, bytes: &[u8]) -> u32 {
    let mut crc = !0u32;
    for byte in std::iter::once(&prefix).chain(bytes) {
        crc ^= u32::from(*byte);
        for _ in 0..8 { crc = if crc & 1 != 0 { (crc >> 1) ^ 0xedb8_8320 } else { crc >> 1 }; }
    }
    !crc
}

fn seal(report: &mut [u8; REPORT], length: usize) {
    let sum = crc(0xa2, &report[..length - 4]);
    report[length - 4..length].copy_from_slice(&sum.to_le_bytes());
}

/// Turns the microphone on or off. The other bit keeps the buttons coming: without it the pad would go silent.
pub(crate) fn microphone(on: bool, sequence: u8) -> [u8; REPORT] {
    let mut report = [0; REPORT];
    report[..5].copy_from_slice(&[0x32, (sequence & 15) << 4, 0x91, 0x01, if on { 3 } else { 2 }]);
    seal(&mut report, 142);
    report
}

/// Where the pad's sound goes and comes from. Lights, vibration and triggers are not named, so they stay as they are.
pub(crate) fn route(microphone: bool, speaker: bool) -> [u8; REPORT] {
    let mut report = [0; REPORT];
    (report[0], report[1], report[2]) = (0x31, 0x02, 0x80);
    let body = &mut report[2..];
    if speaker {
        body[0] |= 0x20;
        body[1] |= 0x80;
        (body[5], body[7], body[37]) = (0x64, 0x30, 2);
    }
    // Its level, and not muted. The pad picks its own microphone or the one of the headset in its jack.
    if microphone { body[0] |= 0x40; body[1] |= 0x02; body[6] = 0x40; }
    seal(&mut report, 78);
    report
}

/// A speaker report: two Opus packets, and a tap for the coils when there is one (two blocks of 32 stereo samples).
pub(crate) fn speaker(sound: &[[u8; PACKET]; 2], tap: Option<&[i8; 128]>, microphone: bool, sequence: u8, count: u8) -> [u8; REPORT] {
    let mut report = [0; REPORT];
    // The last of these is how much sound the pad keeps ready: a little more than a console's, against radio dropouts.
    report[..12].copy_from_slice(&[0x39, (sequence & 15) << 4, 0x91, 0x06, 0x7e | u8::from(microphone), 0x51, 0x1f, 0x62, 0x3c, count, 0xd5, PACKET as u8]);
    report[12..212].copy_from_slice(&sound[0]);
    report[212..412].copy_from_slice(&sound[1]);
    if let Some(tap) = tap {
        report[412..414].copy_from_slice(&[0xd2, 64]);
        for (slot, value) in report[414..542].iter_mut().zip(tap) { *slot = *value as u8; }
    }
    seal(&mut report, REPORT);
    report
}

/// The microphone's packet in a report from the pad: its number and the 10 ms of Opus. It has the same report number as
/// the buttons, and only this type tells them apart.
pub(crate) fn heard(report: &[u8]) -> Option<(u8, &[u8])> {
    let report = report.get(..78)?;
    if report[0] != 0x31 || report[1] & 15 != 2 { return None; }
    (crc(0xa1, &report[..74]).to_le_bytes() == report[74..78]).then(|| (report[2], &report[3..74]))
}

pub(crate) struct Decoder { opus: *mut unsafe_libopus::OpusDecoder, sound: [f32; FRAME * 2], last: Option<u8> }

// Only the thread that owns it touches it.
unsafe impl Send for Decoder {}

impl Decoder {
    pub(crate) fn new() -> Option<Self> {
        let mut error = 0;
        let opus = unsafe { unsafe_libopus::opus_decoder_create(48_000, 2, &mut error) };
        (!opus.is_null() && error == 0).then_some(Self { opus, sound: [0.0; FRAME * 2], last: None })
    }

    fn frame(&mut self, packet: Option<&[u8]>) -> Option<[f32; FRAME]> {
        let (data, length) = packet.map_or((null(), 0), |packet| (packet.as_ptr(), packet.len() as i32));
        let got = unsafe { unsafe_libopus::opus_decode_float(self.opus, data, length, self.sound.as_mut_ptr(), FRAME as i32, 0) };
        (got == FRAME as i32).then(|| std::array::from_fn(|at| (self.sound[at * 2] + self.sound[at * 2 + 1]) / 2.0))
    }

    /// The sound of one packet, with the few lost before it filled in.
    pub(crate) fn hear(&mut self, number: u8, packet: &[u8], mut sound: impl FnMut(&[f32; FRAME])) {
        let missing = self.last.map_or(0, |last| number.wrapping_sub(last).wrapping_sub(1));
        if missing == u8::MAX { return; } // The same one again.
        self.last = Some(number);
        if missing < 5 { for _ in 0..missing { if let Some(frame) = self.frame(None) { sound(&frame); } } }
        if let Some(frame) = self.frame(Some(packet)) { sound(&frame); }
    }
}

impl Drop for Decoder {
    fn drop(&mut self) { unsafe { unsafe_libopus::opus_decoder_destroy(self.opus) } }
}

pub(crate) struct Encoder { opus: *mut unsafe_libopus::OpusEncoder, last: [f32; 3] }

unsafe impl Send for Encoder {}

impl Encoder {
    pub(crate) fn new() -> Option<Self> {
        use unsafe_libopus::{opus_encoder_ctl, OPUS_APPLICATION_RESTRICTED_LOWDELAY, OPUS_SET_BITRATE_REQUEST, OPUS_SET_COMPLEXITY_REQUEST, OPUS_SET_VBR_REQUEST};
        let mut error = 0;
        let opus = unsafe { unsafe_libopus::opus_encoder_create(48_000, 2, OPUS_APPLICATION_RESTRICTED_LOWDELAY, &mut error) };
        if opus == null_mut() || error != 0 { return None; }
        let encoder = Self { opus, last: [0.0; 3] };
        let set = unsafe {
            [opus_encoder_ctl!(opus, OPUS_SET_BITRATE_REQUEST, 160_000), opus_encoder_ctl!(opus, OPUS_SET_VBR_REQUEST, 0), opus_encoder_ctl!(opus, OPUS_SET_COMPLEXITY_REQUEST, 5)]
        };
        set.iter().all(|answer| *answer == 0).then_some(encoder)
    }

    /// The pad plays 480 samples in the time of 512, so every 16 become 15.
    pub(crate) fn block(&mut self, sound: &[f32; BLOCK]) -> Option<[[u8; PACKET]; 2]> {
        let at = |index: usize| if index < 3 { self.last[index] } else { sound[index - 3] };
        let mut stereo = [0.0f32; FRAME * 4];
        for (index, pair) in stereo.chunks_exact_mut(2).enumerate() {
            let (whole, part) = (index * 16 / 15, (index * 16 % 15) as f32 / 15.0);
            let (a, b, c, d) = (at(whole), at(whole + 1), at(whole + 2), at(whole + 3));
            let value = b + 0.5 * part * (c - a + part * (2.0 * a - 5.0 * b + 4.0 * c - d + part * (3.0 * (b - c) + d - a)));
            pair.fill(value.clamp(-1.0, 1.0));
        }
        self.last.copy_from_slice(&sound[BLOCK - 3..]);
        let mut packets = [[0; PACKET]; 2];
        for (packet, frame) in packets.iter_mut().zip(stereo.chunks_exact(FRAME * 2)) {
            let written = unsafe { unsafe_libopus::opus_encode_float(self.opus, frame.as_ptr(), FRAME as i32, packet.as_mut_ptr(), PACKET as i32) };
            if written != PACKET as i32 { return None; }
        }
        Some(packets)
    }
}

impl Drop for Encoder {
    fn drop(&mut self) { unsafe { unsafe_libopus::opus_encoder_destroy(self.opus) } }
}

/// From 48 kHz to the 16 kHz the assistant listens at.
pub(crate) struct Third { taps: [f32; 47], kept: Vec<f32> }

impl Third {
    pub(crate) fn new() -> Self {
        // A windowed sinc cut at 7 kHz: what is above would come back as noise over the voice.
        let mut taps: [f32; 47] = std::array::from_fn(|index| {
            let (x, cut) = (index as f32 - 23.0, 7_000.0 / 48_000.0);
            let wave = if x == 0.0 { 2.0 * cut } else { (std::f32::consts::TAU * cut * x).sin() / (std::f32::consts::PI * x) };
            wave * (0.54 + 0.46 * (std::f32::consts::PI * x / 23.0).cos())
        });
        let sum: f32 = taps.iter().sum();
        taps.iter_mut().for_each(|tap| *tap /= sum);
        Self { taps, kept: vec![0.0; 46] }
    }

    pub(crate) fn hear(&mut self, sound: &[f32], out: &mut Vec<f32>) {
        self.kept.extend_from_slice(sound);
        let mut from = 0;
        while from + 47 <= self.kept.len() {
            out.push(self.kept[from..from + 47].iter().zip(&self.taps).map(|(a, b)| a * b).sum());
            from += 3;
        }
        self.kept.drain(..from);
    }
}

/// The friends' voices come out of the same pad that listens: while they speak the microphone goes down, unless
/// somebody is talking over them, so that they don't hear themselves.
pub(crate) struct Guard { share: f32, gain: f32 }

impl Guard {
    pub(crate) fn new() -> Self { Self { share: 0.6, gain: 1.0 } }

    /// `played` is the loudest the speaker has been in the last moments.
    pub(crate) fn hear(&mut self, sound: &mut [f32], played: f32) {
        let level = (sound.iter().map(|v| v * v).sum::<f32>() / sound.len().max(1) as f32).sqrt();
        let open = played < 0.004 || level > (self.share * played * 2.5).max(0.02);
        if played >= 0.01 {
            // How much of the speaker comes back is learnt from the quieter moments, where nobody is talking over it.
            let share = level / played;
            self.share += (share.min(2.0) - self.share) * if share < self.share { 0.05 } else if open { 0.0 } else { 0.01 };
        }
        let wanted = if open { 1.0 } else { 0.03 };
        let step = (wanted - self.gain) / sound.len().max(1) as f32;
        for value in sound { self.gain += step; *value *= self.gain; }
        self.gain = wanted;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(pitch: f32, from: usize, level: f32) -> impl Fn(usize) -> f32 {
        move |index| (std::f32::consts::TAU * pitch * (from + index) as f32 / 48_000.0).sin() * level
    }
    fn loud(sound: &[f32]) -> f32 { (sound.iter().map(|v| v * v).sum::<f32>() / sound.len() as f32).sqrt() }

    #[test]
    fn the_reports_have_the_layout_the_pad_takes() {
        let on = microphone(true, 5);
        assert_eq!(on[..5], [0x32, 0x50, 0x91, 0x01, 0x03]);
        assert_eq!(on[138..142], crc(0xa2, &on[..138]).to_le_bytes());
        assert_eq!(microphone(false, 5)[4], 0x02, "the buttons keep coming");
        // The check value of the standard CRC-32 over the pad's prefix alone.
        assert_eq!(crc(0xa2, &[]), 0xeada_2d49);
        let both = route(true, true);
        assert_eq!(both[..4], [0x31, 0x02, 0xe0, 0x82]);
        assert_eq!((both[2 + 5], both[2 + 6], both[2 + 7], both[2 + 9], both[2 + 37]), (0x64, 0x40, 0x30, 0, 2));
        assert_eq!(route(true, false)[2] & 0x0f, 0, "neither vibration nor triggers");
        let report = speaker(&[[7; PACKET], [9; PACKET]], None, true, 1, 4);
        assert_eq!(report[..12], [0x39, 0x10, 0x91, 0x06, 0x7f, 0x51, 0x1f, 0x62, 0x3c, 4, 0xd5, 0xc8]);
        assert!(report[412..543].iter().all(|byte| *byte == 0));
        assert_eq!(speaker(&[[7; PACKET], [9; PACKET]], Some(&[-1; 128]), false, 1, 4)[412..415], [0xd2, 0x40, 0xff]);
    }

    #[test]
    fn a_voice_is_told_from_the_buttons_and_read() {
        let mut error = 0;
        let mut decoder = Decoder::new().unwrap();
        let mut all = Vec::new();
        unsafe {
            let opus = unsafe_libopus::opus_encoder_create(48_000, 2, unsafe_libopus::OPUS_APPLICATION_RESTRICTED_LOWDELAY, &mut error);
            unsafe_libopus::opus_encoder_ctl!(opus, unsafe_libopus::OPUS_SET_VBR_REQUEST, 0);
            for number in 0..60u8 {
                let sound: Vec<f32> = (0..FRAME).map(tone(440.0, number as usize * FRAME, 0.4)).flat_map(|v| [v, v]).collect();
                let mut report = [0u8; 78];
                (report[0], report[1], report[2]) = (0x31, 0x02, number.wrapping_add(230));
                assert_eq!(unsafe_libopus::opus_encode_float(opus, sound.as_ptr(), FRAME as i32, report[3..].as_mut_ptr(), 71), 71);
                let sum = crc(0xa1, &report[..74]);
                report[74..].copy_from_slice(&sum.to_le_bytes());
                // Two are lost on the way, across the number's turn and later.
                if matches!(number, 26 | 41) { continue; }
                let (count, packet) = heard(&report).unwrap();
                decoder.hear(count, packet, |frame| all.extend_from_slice(frame));
                decoder.hear(count, packet, |_| panic!("the same packet twice"));
                let mut buttons = report;
                buttons[1] = 1;
                assert!(heard(&buttons).is_none());
                report[20] ^= 1;
                assert!(heard(&report).is_none(), "spoiled by the radio");
            }
            unsafe_libopus::opus_encoder_destroy(opus);
        }
        assert_eq!(all.len(), 60 * FRAME);
        assert!((loud(&all[FRAME * 5..]) - 0.283).abs() < 0.03, "{}", loud(&all[FRAME * 5..]));
    }

    #[test]
    fn a_friend_s_voice_becomes_packets_of_one_length_at_the_pad_s_pace() {
        let (mut encoder, mut decoder) = (Encoder::new().unwrap(), Decoder::new().unwrap());
        let mut all = Vec::new();
        for block in 0..30 {
            let wave = tone(440.0, block * BLOCK, 0.5);
            for (at, packet) in encoder.block(&std::array::from_fn(wave)).unwrap().iter().enumerate() {
                assert_eq!(packet[0], 0xf4, "10 ms, stereo, full band");
                decoder.hear((block * 2 + at) as u8, packet, |frame| all.extend_from_slice(frame));
            }
        }
        // 15 samples for every 16: played slower by the pad, it is 440 Hz again.
        let turns = all[4800..].windows(2).filter(|pair| pair[0] < 0.0 && pair[1] >= 0.0).count() as f32;
        let pitch = turns * 45_000.0 / (all.len() - 4800) as f32;
        assert!((pitch - 440.0).abs() < 3.0, "{pitch}");
        assert!((loud(&all[4800..]) - 0.354).abs() < 0.03);
    }

    #[test]
    fn a_third_of_the_samples_keeps_the_voice_and_drops_what_would_fold_back() {
        for (pitch, kept) in [(1_000.0, true), (3_500.0, true), (12_000.0, false)] {
            let (mut third, mut out) = (Third::new(), Vec::new());
            for piece in 0..20 { third.hear(&(0..FRAME).map(tone(pitch, piece * FRAME, 0.5)).collect::<Vec<_>>(), &mut out); }
            assert_eq!(out.len(), 20 * FRAME / 3);
            let level = loud(&out[200..]);
            assert!(if kept { (level - 0.354).abs() < 0.02 } else { level < 0.01 }, "{pitch}: {level}");
        }
    }

    #[test]
    fn friends_do_not_hear_themselves_and_who_talks_over_them_is_heard() {
        let mut guard = Guard::new();
        let piece = |level: f32| (0..FRAME).map(tone(300.0, 0, level)).collect::<Vec<f32>>();
        let mut hear = |level: f32, played: f32, times: usize| { let mut last = vec![]; for _ in 0..times { last = piece(level); guard.hear(&mut last, played); } loud(&last) };
        assert!(hear(0.2, 0.0, 5) > 0.1, "nobody else is speaking");
        assert!(hear(0.05, 0.2, 100) < 0.005, "only the speaker comes back");
        assert!(hear(0.5, 0.2, 5) > 0.3, "talking over them");
        assert!(hear(0.05, 0.2, 5) < 0.005);
        assert!(hear(0.2, 0.0, 3) > 0.1);
    }
}
