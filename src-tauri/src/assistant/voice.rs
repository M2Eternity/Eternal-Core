// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! The assistant's voice. The answers that never change are already recorded; a sentence with a name in it is said by
//! the voice model, loaded when the assistant is called and freed a minute later: the Italian one on the graphics card,
//! the others, much smaller, on the processor. With a game open the model never runs: the bubble shows the name and the voice says the sentence without it.
use super::sound::Language;
use super::speaker::Sound;
use sha1::{Digest, Sha1};
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

pub const RATE: usize = 24_000;
/// How long the voice model stays loaded after the last sentence.
const KEPT: Duration = Duration::from_secs(60);
/// Sentences with a name already said once, kept for the next time.
const MOST_SAID: usize = 300;

/// A whole number in Italian words.
fn italian(n: u64) -> String {
    const UNITS: [&str; 20] = ["zero", "uno", "due", "tre", "quattro", "cinque", "sei", "sette", "otto", "nove", "dieci", "undici", "dodici", "tredici", "quattordici", "quindici", "sedici", "diciassette", "diciotto", "diciannove"];
    const TENS: [&str; 10] = ["", "", "venti", "trenta", "quaranta", "cinquanta", "sessanta", "settanta", "ottanta", "novanta"];
    let rest = |n: u64| if n == 0 { String::new() } else { italian(n) };
    match n {
        0..=19 => UNITS[n as usize].into(),
        20..=99 => {
            let (ten, unit) = (TENS[(n / 10) as usize], n % 10);
            let ten = if unit == 1 || unit == 8 { &ten[..ten.len() - 1] } else { ten };
            match unit { 0 => ten.into(), 3 => format!("{ten}tré"), _ => format!("{ten}{}", UNITS[unit as usize]) }
        }
        100..=999 => format!("{}cento{}", if n / 100 == 1 { "" } else { UNITS[(n / 100) as usize] }, rest(n % 100)),
        1000..=999_999 => format!("{}{}", if n / 1000 == 1 { "mille".into() } else { format!("{}mila", italian(n / 1000)) }, rest(n % 1000)),
        _ => n.to_string(),
    }
}

/// A whole number in English words.
fn english(n: u64) -> String {
    const UNITS: [&str; 20] = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
    const TENS: [&str; 10] = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
    let and = |n: u64, sign: &str| if n == 0 { String::new() } else { format!("{sign}{}", english(n)) };
    match n {
        0..=19 => UNITS[n as usize].into(),
        20..=99 => format!("{}{}", TENS[(n / 10) as usize], and(n % 10, "-")),
        100..=999 => format!("{} hundred{}", UNITS[(n / 100) as usize], and(n % 100, " ")),
        1000..=999_999 => format!("{} thousand{}", english(n / 1000), and(n % 1000, " ")),
        _ => n.to_string(),
    }
}

/// «nineteen eighty-nine», «twenty twenty-six», «two thousand one».
fn english_year(n: u64) -> String {
    match (n / 100, n % 100) {
        (hundred, 0) if hundred % 10 != 0 => format!("{} hundred", english(hundred)),
        (20, 0..=9) => english(n),
        (hundred, rest @ 1..=9) => format!("{} oh {}", english(hundred), english(rest)),
        (hundred, rest) => format!("{} {}", english(hundred), english(rest)),
    }
}

/// «July 4»: the fourth.
fn english_day(n: u64) -> String {
    let words = english(n);
    let (head, last) = words.rsplit_once('-').map_or(("", words.as_str()), |(head, last)| (head, last));
    let last = match last {
        "one" => "first".into(), "two" => "second".into(), "three" => "third".into(), "five" => "fifth".into(), "eight" => "eighth".into(), "nine" => "ninth".into(), "twelve" => "twelfth".into(),
        last => last.strip_suffix('y').map_or_else(|| format!("{last}th"), |root| format!("{root}ieth")),
    };
    if head.is_empty() { last } else { format!("{head}-{last}") }
}

/// The number that starts here in an English sentence, in words, and how many characters it takes.
fn read_english_number(letters: &[char], before: &str) -> (String, usize) {
    const MONTHS: [&str; 12] = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    let digits = |from: usize| letters.get(from..).unwrap_or_default().iter().take_while(|c| c.is_ascii_digit()).count();
    let value = |from: usize, len: usize| letters[from..from + len].iter().collect::<String>().parse::<u64>().unwrap_or(u64::MAX);
    let mut whole = digits(0);
    let mut n = value(0, whole);
    let after = |at: usize| (letters.get(at).copied(), digits(at + 1));
    // «15:45», «3:00 PM».
    if let (Some(':'), 2) = after(whole) {
        let minutes = value(whole + 1, 2);
        let half = matches!(letters.get(whole + 3..whole + 6), Some([' ', 'A' | 'P', 'M']));
        let minutes = match minutes { 0 if half => String::new(), 0 if n > 12 => " hundred".into(), 0 => " o'clock".into(), 1..=9 => format!(" oh {}", english(minutes)), _ => format!(" {}", english(minutes)) };
        return (format!("{}{minutes}", english(n)), whole + 3);
    }
    while let (Some(','), 3) = after(whole) { n = n.saturating_mul(1000).saturating_add(value(whole + 1, 3)); whole += 4; }
    if let (Some('.' | ','), part @ 1..) = after(whole) {
        let part_words: Vec<String> = letters[whole + 1..whole + 1 + part].iter().map(|c| english(u64::from(*c as u8 - b'0'))).collect();
        return (format!("{} point {}", english(n), part_words.join(" ")), whole + 1 + part);
    }
    let month = before.trim_end().rsplit(' ').next().unwrap_or_default();
    let said = if (1..=31).contains(&n) && MONTHS.contains(&month) { english_day(n) } else if whole == 4 && (1100..2100).contains(&n) { english_year(n) } else { english(n) };
    (said, whole)
}

/// One piece in place of another, only where it is a whole word.
fn instead(text: &str, from: &str, to: &str) -> String {
    let (mut out, mut left) = (String::with_capacity(text.len()), text);
    while let Some(at) = left.find(from) {
        let end = at + from.len();
        let whole = !left[..at].chars().next_back().is_some_and(char::is_alphanumeric) && !left[end..].chars().next().is_some_and(char::is_alphanumeric);
        out += &left[..at];
        out += if whole { to } else { from };
        left = &left[end..];
    }
    out + left
}

/// What the voice must read: numbers and initials in words, names as they are written. The recordings are found by it,
/// so a change here needs every recording made again.
pub fn read_aloud(text: &str, language: Language) -> String {
    let mut out = String::with_capacity(text.len() + 16);
    // The two numbers to call for help are read one figure at a time.
    let help = (language == Language::English).then(|| text.replace("116 123", "one one six, one two three").replace("988", "nine eight eight"));
    let own = super::tongue::of(language);
    let help = own.map(|own| own.say.iter().fold(text.to_owned(), |text, (from, to)| instead(&text, from, to))).or(help);
    let letters: Vec<char> = help.as_deref().unwrap_or(text).chars().collect();
    let mut at = 0;
    while at < letters.len() {
        let c = letters[at];
        let run = |from: usize, of: fn(char) -> bool| letters[from..].iter().take_while(|c| of(**c)).count();
        if language == Language::Italian && c.is_ascii_digit() {
            let number = |from: usize, len: usize| letters[from..from + len].iter().collect::<String>().parse().map_or_else(|_| letters[from..from + len].iter().collect(), italian);
            let whole = run(at, |c| c.is_ascii_digit());
            out += &number(at, whole);
            at += whole;
            if letters.get(at) == Some(&',') {
                let part = run(at + 1, |c| c.is_ascii_digit());
                if part > 0 { out += " virgola "; out += &number(at + 1, part); at += 1 + part; }
            }
        } else if c.is_ascii_digit() {
            let (said, len) = if own.is_some() { super::numbers::read(&letters[at..], &out, language) } else { read_english_number(&letters[at..], &out) };
            out += &said;
            at += len;
            // «4K»: the letter by itself.
            if letters.get(at).is_some_and(char::is_ascii_alphabetic) { out.push(' '); }
        } else if c.is_ascii_alphanumeric() || c == '_' {
            let len = run(at, |c| c.is_ascii_alphanumeric() || c == '_');
            let word: String = letters[at..at + len].iter().collect();
            let said = match (language, word.as_str()) {
                (Language::Italian, "FPS") => "effe pi esse", (Language::Italian, "HDR") => "acca di erre", (Language::Italian, "PC") => "pi ci",
                (Language::Italian, "GPU") => "gi pi u", (Language::Italian, "TV") => "ti vu", (Language::Italian, "RAM") => "ram", (Language::Italian, "IA") => "i a",
                _ => "",
            };
            if !said.is_empty() { out += said; at += len; }
            else if word.contains(|c: char| c.is_ascii_digit()) {
                // «PS2»: up to its first digit, then the number.
                let head = word.chars().take_while(|c| !c.is_ascii_digit()).count();
                out.extend(&letters[at..at + head]);
                if language != Language::Italian { out.push(' '); }
                at += head;
            } else { out += &word; at += len; }
        } else if matches!(c, '-' | '−') && letters.get(at + 1).is_some_and(char::is_ascii_digit) && !at.checked_sub(1).is_some_and(|before| letters[before].is_alphanumeric()) {
            out += match language { Language::Italian => "meno ", Language::French => "moins ", Language::Spanish | Language::Portuguese => "menos ", _ => "minus " };
            at += 1;
        } else {
            match c { '«' | '»' | '“' | '”' => {} '…' => out += "...", '’' => out.push('\''), c => out.push(c) }
            at += 1;
        }
    }
    out
}

pub fn key(text: &str, language: Language) -> String {
    let mut name = format!("{:x}", Sha1::digest(read_aloud(text, language).as_bytes()));
    name.truncate(16);
    name
}

/// A zip that is never compressed: recordings and sounds, each in Ogg Vorbis.
pub struct Recordings(zip::ZipArchive<std::fs::File>);

impl Recordings {
    pub fn open(path: &Path) -> Result<Self, String> {
        Ok(Self(zip::ZipArchive::new(std::fs::File::open(path).map_err(|error| error.to_string())?).map_err(|error| error.to_string())?))
    }

    pub fn get(&mut self, name: &str) -> Option<Sound> {
        let mut bytes = Vec::new();
        self.0.by_name(&format!("{name}.ogg")).ok()?.read_to_end(&mut bytes).ok()?;
        ogg(bytes)
    }
}

fn ogg(bytes: Vec<u8>) -> Option<Sound> {
    use symphonia_core::{audio::SampleBuffer, codecs::{Decoder, DecoderOptions}, formats::{FormatOptions, FormatReader}, io::MediaSourceStream};
    let source = MediaSourceStream::new(Box::new(std::io::Cursor::new(bytes)), Default::default());
    let mut reader = symphonia_format_ogg::OggReader::try_new(source, &FormatOptions::default()).ok()?;
    let params = reader.default_track()?.codec_params.clone();
    let mut decoder = symphonia_codec_vorbis::VorbisDecoder::try_new(&params, &DecoderOptions::default()).ok()?;
    let (mut samples, mut channels) = (Vec::new(), 1);
    while let Ok(packet) = reader.next_packet() {
        let Ok(part) = decoder.decode(&packet) else { continue };
        channels = part.spec().channels.count();
        let mut plain = SampleBuffer::<f32>::new(part.capacity() as u64, *part.spec());
        plain.copy_interleaved_ref(part);
        samples.extend_from_slice(plain.samples());
    }
    if let Some(frames) = params.n_frames { samples.truncate(frames as usize * channels); }
    (!samples.is_empty()).then(|| Sound { samples: Arc::new(samples), channels })
}

/// Sixteen-bit mono at the rate of this voice: what the engine answers with and what is kept. Only the sound: the engine
/// writes a label after it, and played as sound it is a burst of noise.
fn wav(bytes: &[u8]) -> Option<Vec<f32>> {
    let at = bytes.windows(4).position(|four| four == b"data")? + 8;
    let size = u32::from_le_bytes(bytes.get(at - 4..at)?.try_into().ok()?) as usize;
    let (channels, rate) = (u16::from_le_bytes(bytes.get(22..24)?.try_into().ok()?), u32::from_le_bytes(bytes.get(24..28)?.try_into().ok()?));
    if channels != 1 || rate as usize != RATE { return None; }
    // An answer sent while it is being said does not know its own length yet.
    Some(bytes.get(at..at.saturating_add(size).min(bytes.len()))?.chunks_exact(2).map(|b| f32::from(i16::from_le_bytes([b[0], b[1]])) / 32768.0).collect())
}

pub(super) fn to_wav(samples: &[f32], rate: usize) -> Vec<u8> {
    let (rate, size) = (rate as u32, samples.len() as u32 * 2);
    let mut out = Vec::with_capacity(44 + samples.len() * 2);
    out.extend(b"RIFF"); out.extend((36 + size).to_le_bytes()); out.extend(b"WAVEfmt "); out.extend(16u32.to_le_bytes());
    out.extend(1u16.to_le_bytes()); out.extend(1u16.to_le_bytes()); out.extend(rate.to_le_bytes()); out.extend((rate * 2).to_le_bytes());
    out.extend(2u16.to_le_bytes()); out.extend(16u16.to_le_bytes()); out.extend(b"data"); out.extend(size.to_le_bytes());
    for value in samples { out.extend(((value.clamp(-1.0, 1.0) * 32767.0).round() as i16).to_le_bytes()); }
    out
}

/// Silence cut at both ends, always equally loud.
fn clean(samples: &[f32]) -> Option<Vec<f32>> {
    const QUIET: f32 = 0.012;
    let step = RATE / 100;
    let loud: Vec<bool> = samples.chunks_exact(step).map(|part| (part.iter().map(|v| v * v).sum::<f32>() / step as f32).sqrt() > QUIET).collect();
    let (first, last) = (loud.iter().position(|loud| *loud)?, loud.iter().rposition(|loud| *loud)?);
    let part = &samples[(first * step).saturating_sub(RATE / 25)..((last + 1) * step + RATE * 12 / 100).min(samples.len())];
    let top = part.iter().fold(0.0f32, |top, v| top.max(v.abs()));
    let (sum, count) = part.iter().filter(|v| v.abs() > QUIET).fold((0.0, 0), |(sum, count), v| (sum + v * v, count + 1));
    let gain = (0.93 / top).min(0.13 / (sum / count.max(1) as f32).sqrt());
    let (len, fade) = (part.len(), RATE as f32 * 0.01);
    Some(part.iter().enumerate().map(|(i, v)| v * gain * ((i + 1) as f32 / fade).min((len - i) as f32 / fade).min(1.0)).collect())
}

/// Seconds a voice may stay on one sound before it is a dragged vowel.
const DRAGGED: f32 = 0.5;

/// How strong each frequency is in a moment of the voice.
fn spectrum(samples: &[f32]) -> [f32; 128] {
    const N: usize = 512;
    let mut line: Vec<(f32, f32)> = (0..N).map(|i| {
        let from = (i.reverse_bits() >> (usize::BITS - 9)) as usize;
        (samples[from] * (0.5 - 0.5 * (std::f32::consts::TAU * from as f32 / N as f32).cos()), 0.0)
    }).collect();
    let mut size = 2;
    while size <= N {
        for start in (0..N).step_by(size) {
            for k in 0..size / 2 {
                let (sin, cos) = (-std::f32::consts::TAU * k as f32 / size as f32).sin_cos();
                let ((ar, ai), (br, bi)) = (line[start + k], line[start + k + size / 2]);
                let (r, i) = (br * cos - bi * sin, br * sin + bi * cos);
                line[start + k] = (ar + r, ai + i);
                line[start + k + size / 2] = (ar - r, ai - i);
            }
        }
        size *= 2;
    }
    std::array::from_fn(|i| line[i].0 * line[i].0 + line[i].1 * line[i].1)
}

/// The longest time, in seconds, the mouth does not move.
fn held(samples: &[f32]) -> f32 {
    const BANDS: usize = 18;
    let edge = |i: usize| (700.0 * (10f32.powf((150.0 + 2150.0 * i as f32 / BANDS as f32) / 2595.0) - 1.0) * 512.0 / RATE as f32) as usize;
    let moments: Vec<(f32, [f32; BANDS])> = (0..samples.len().saturating_sub(512)).step_by(RATE / 100).map(|at| {
        let power = spectrum(&samples[at..at + 512]);
        let mut bands: [f32; BANDS] = std::array::from_fn(|i| (power[edge(i)..=edge(i + 1).min(127)].iter().sum::<f32>() + 1e-9).ln());
        let mean = bands.iter().sum::<f32>() / BANDS as f32;
        bands.iter_mut().for_each(|band| *band -= mean);
        (samples[at..at + 512].iter().map(|v| v * v).sum(), bands)
    }).collect();
    let top = moments.iter().fold(0.0f32, |top, moment| top.max(moment.0));
    let far = |a: &[f32; BANDS], b: &[f32; BANDS]| (a.iter().zip(b).map(|(a, b)| (a - b) * (a - b)).sum::<f32>() / BANDS as f32).sqrt();
    let mut longest = 0;
    for from in 0..moments.len() {
        if moments[from].0 < top * 0.01 { continue; }
        let (mut mean, mut count, mut missed, mut to) = (moments[from].1, 1.0f32, 0, from + 1);
        while to < moments.len() && moments[to].0 > top * 0.004 {
            if far(&moments[to].1, &mean) > 1.15 { missed += 1; if missed > 3 { break; } }
            else { missed = 0; count = (count + 1.0).min(25.0); for (mean, now) in mean.iter_mut().zip(&moments[to].1) { *mean += (now - *mean) / count; } }
            to += 1;
        }
        longest = longest.max((to - from).saturating_sub(missed));
    }
    longest as f32 / 100.0
}

/// Closed with the process that opened it, so an engine never outlives Aster.
fn tied(child: &Child) -> Option<OwnedHandle> {
    use windows_sys::Win32::System::JobObjects::*;
    unsafe {
        let raw = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if raw.is_null() { return None; }
        let job = OwnedHandle::from_raw_handle(raw);
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        (SetInformationJobObject(raw, JobObjectExtendedLimitInformation, (&raw const limits).cast(), size_of_val(&limits) as u32) != 0
            && AssignProcessToJobObject(raw, child.as_raw_handle()) != 0).then_some(job)
    }
}

/// A program of the assistant's own that answers questions on this PC alone.
pub(super) struct Engine { child: Child, _job: OwnedHandle, door: Door }

#[derive(Clone, Copy)]
pub(super) struct Door(u16);

impl Drop for Engine {
    fn drop(&mut self) { let _ = self.child.kill(); let _ = self.child.wait(); }
}

impl Engine {
    fn start(folder: &Path, language: Language) -> Result<Self, String> {
        if language != Language::Italian { return Self::start_light(folder, language); }
        Self::open("the voice", &folder.join("voice-engine").join("crispasr.exe"), |command, port| {
            command.args(["--server", "--host", "127.0.0.1", "--port"]).arg(port.to_string()).args(["--no-warmup", "--backend", "qwen3-tts-customvoice", "-m"])
                .arg(folder.join("voice").join("voice.gguf")).arg("--codec-model").arg(folder.join("voice").join("sound.gguf"))
                .args(["--voice", "ryan", "-tl", "it", "--seed", "7", "-t", "4"]);
        }, &|| false)
    }

    fn start_light(folder: &Path, language: Language) -> Result<Self, String> {
        let (speaker, about) = match language {
            Language::French => ("estelle", include_str!("fr/voice.yaml")), Language::German => ("juergen", include_str!("de/voice.yaml")),
            Language::Spanish => ("lola", include_str!("es/voice.yaml")), Language::Portuguese => ("rafael", include_str!("pt/voice.yaml")),
            _ => ("michael", include_str!("en/voice.yaml")),
        };
        let own = folder.join(format!("voice-{}", language.id()));
        // In quotes, where only a quote has to be written twice.
        let place = |name: &str| format!("'{}'", own.join(name).to_string_lossy().replace('\'', "''"));
        let (kept, about) = (folder.join("said"), about.replace("{model}", &place("model.safetensors")).replace("{words}", &place("tokenizer.json")));
        let described = kept.join(format!("voice-{}.yaml", language.id()));
        std::fs::create_dir_all(&kept).and_then(|()| std::fs::write(&described, about)).map_err(|error| error.to_string())?;
        Self::open("the voice", &folder.join("voice-en-engine").join("pocket-tts.exe"), |command, port| {
            command.args(["serve", "--host", "127.0.0.1", "--port"]).arg(port.to_string()).arg("--config").arg(&described)
                .arg("--default-voice").arg(own.join(format!("{speaker}.safetensors"))).arg("--quantize")
                // Everything it needs is here: it never looks for it on the web.
                .env("RAYON_NUM_THREADS", "4").env("HF_HUB_OFFLINE", "1").env("HF_ENDPOINT", "http://127.0.0.1:9");
        }, &|| false)
    }

    pub(super) fn door(&self) -> Door { self.door }

    /// `stopped`: nobody waits for it any more.
    pub(super) fn open(what: &str, program: &Path, with: impl FnOnce(&mut Command, u16), stopped: &dyn Fn() -> bool) -> Result<Self, String> {
        // Only this PC can reach it, on a door nobody else is using.
        let port = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).and_then(|door| door.local_addr()).map_err(|error| error.to_string())?.port();
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const BELOW_NORMAL: u32 = 0x4000;
        let mut command = Command::new(program);
        with(&mut command, port);
        command.current_dir(program.parent().unwrap_or(program)).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW | BELOW_NORMAL);
        let mut child = command.spawn().map_err(|error| error.to_string())?;
        let Some(job) = tied(&child) else { let _ = child.kill(); return Err(format!("{what} could not be tied to Aster")); };
        let mut engine = Self { child, _job: job, door: Door(port) };
        let begun = Instant::now();
        while engine.door.ask("GET /health", "", Duration::from_secs(1)).is_err() {
            if let Ok(Some(status)) = engine.child.try_wait() { return Err(format!("{what} stopped: {status}")); }
            if stopped() || begun.elapsed() > Duration::from_secs(40) { return Err(format!("{what} did not start")); }
            std::thread::sleep(Duration::from_millis(25));
        }
        Ok(engine)
    }

    fn say(&self, text: &str, language: Language, seed: u32) -> Result<Vec<f32>, String> {
        let (words, longest) = (read_aloud(text, language), Duration::from_secs(30));
        let sound = match language {
            Language::Italian => self.door.ask("POST /v1/audio/speech", &serde_json::json!({ "input": words, "response_format": "wav", "language": "it", "voice": "ryan", "seed": seed }).to_string(), longest),
            _ => {
                const EDGE: &str = "aster-4f1c7a";
                let body = format!("--{EDGE}\r\nContent-Disposition: form-data; name=\"text\"\r\n\r\n{words}\r\n--{EDGE}--\r\n");
                self.door.send("POST /tts", &format!("multipart/form-data; boundary={EDGE}"), body.as_bytes(), longest)
            }
        }?;
        wav(&sound).as_deref().and_then(clean).ok_or_else(|| "the voice said nothing".into())
    }
}

impl Door {
    pub(super) fn ask(&self, what: &str, body: &str, longest: Duration) -> Result<Vec<u8>, String> { self.send(what, "application/json", body.as_bytes(), longest) }

    pub(super) fn send(&self, what: &str, kind: &str, body: &[u8], longest: Duration) -> Result<Vec<u8>, String> {
        let text = |error: std::io::Error| error.to_string();
        let mut line = TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, self.0)), Duration::from_millis(500)).map_err(text)?;
        line.set_read_timeout(Some(longest)).map_err(text)?;
        write!(line, "{what} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\nContent-Type: {kind}\r\nContent-Length: {}\r\n\r\n", self.0, body.len()).and_then(|()| line.write_all(body)).map_err(text)?;
        let mut all = Vec::new();
        line.take(64 << 20).read_to_end(&mut all).map_err(text)?;
        let end = all.windows(4).position(|four| four == b"\r\n\r\n").ok_or("no answer")?;
        let head = String::from_utf8_lossy(&all[..end]).to_ascii_lowercase();
        if head.split(' ').nth(1) != Some("200") { return Err(head.lines().next().unwrap_or_default().to_owned()); }
        let answer = all.split_off(end + 4);
        if head.contains("transfer-encoding: chunked") { return pieces(&answer).ok_or_else(|| "the answer was cut short".into()); }
        Ok(answer)
    }
}

/// An answer sent in pieces, each with its length in front, put together. None when the last one never came.
fn pieces(mut left: &[u8]) -> Option<Vec<u8>> {
    let mut all = Vec::with_capacity(left.len());
    loop {
        let end = left.windows(2).position(|two| two == b"\r\n")?;
        let size = usize::from_str_radix(std::str::from_utf8(&left[..end]).ok()?.split(';').next()?.trim(), 16).ok()?;
        left = &left[end + 2..];
        if size == 0 { return Some(all); }
        all.extend_from_slice(left.get(..size)?);
        left = left.get(size + 2..)?;
    }
}

pub struct Voice { language: Language, folder: PathBuf, said: PathBuf, recorded: Option<Recordings>, engine: Option<Engine>, used: Instant }

impl Voice {
    /// `folder`: the assistant's downloads. `said`: where the sentences with a name are kept.
    pub fn new(language: Language, folder: &Path, recordings: &Path) -> Self {
        Self { language, folder: folder.to_owned(), said: folder.join("said"), recorded: Recordings::open(recordings).ok(), engine: None, used: Instant::now() }
    }

    fn known(&mut self, text: &str) -> Option<Sound> {
        let key = key(text, self.language);
        if let Some(sound) = self.recorded.as_mut().and_then(|all| all.get(&key)) { return Some(sound); }
        let samples = wav(&std::fs::read(self.said.join(format!("{}-{key}.wav", self.language.id()))).ok()?)?;
        Some(Sound { samples: Arc::new(samples), channels: 1 })
    }

    /// Without the model: a recording, a sentence already said, or the same sentence without the name.
    pub fn ready(&mut self, text: &str, plain: Option<&str>, live: bool) -> Option<Sound> {
        self.known(text).or_else(|| if live { None } else { plain.and_then(|plain| self.known(plain)) })
    }

    pub fn warm(&mut self) -> Result<(), String> {
        self.used = Instant::now();
        if self.engine.is_none() { self.engine = Some(Engine::start(&self.folder, self.language)?); }
        Ok(())
    }

    /// Said now by the model. `keep`: nothing private in it, so it is ready the next time.
    pub fn live(&mut self, text: &str, keep: bool) -> Result<Sound, String> {
        self.warm()?;
        let mut best: Option<(f32, Vec<f32>)> = None;
        // Now and then the Italian voice drags a vowel: the same sentence said another way does not.
        for seed in [7, 11, 23] {
            let samples = match self.engine.as_ref().ok_or("no voice")?.say(text, self.language, seed) {
                Ok(samples) => samples,
                Err(error) => { self.engine = None; return Err(error); }
            };
            let dragged = if self.language == Language::Italian { held(&samples) } else { 0.0 };
            if best.as_ref().is_none_or(|(least, _)| dragged < *least) { best = Some((dragged, samples)); }
            if best.as_ref().is_some_and(|(least, _)| *least <= DRAGGED) { break; }
        }
        self.used = Instant::now();
        let (dragged, samples) = best.ok_or("no voice")?;
        if keep && dragged <= DRAGGED { self.remember(text, &samples); }
        Ok(Sound { samples: Arc::new(samples), channels: 1 })
    }

    fn remember(&self, text: &str, samples: &[f32]) {
        let _ = std::fs::create_dir_all(&self.said);
        let mut old: Vec<_> = std::fs::read_dir(&self.said).into_iter().flatten().flatten().filter_map(|entry| Some((entry.metadata().ok()?.modified().ok()?, entry.path()))).collect();
        if old.len() >= MOST_SAID {
            old.sort();
            for (_, path) in &old[..old.len() + 1 - MOST_SAID] { let _ = std::fs::remove_file(path); }
        }
        let _ = std::fs::write(self.said.join(format!("{}-{}.wav", self.language.id(), key(text, self.language))), to_wav(samples, RATE));
    }

    /// Freed at once: a game is starting, or the assistant was switched off.
    pub fn rest(&mut self) { self.engine = None; }

    /// Freed when nobody has needed it for a while. True while it is loaded.
    pub fn idle(&mut self) -> bool {
        if self.engine.is_some() && self.used.elapsed() > KEPT { self.engine = None; }
        self.engine.is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_and_initials_are_read_in_words() {
        let read = |text| read_aloud(text, Language::Italian);
        assert_eq!(read("Volume al 23 per cento."), "Volume al ventitré per cento.");
        assert_eq!(read("Fa 3,14."), "Fa tre virgola quattordici.");
        assert_eq!(read("1981, 2026, 121, 88"), "millenovecentoottantuno, duemilaventisei, centoventuno, ottantotto");
        assert_eq!(read("Spengo il PC… «Va bene»"), "Spengo il pi ci... Va bene");
        let read = |text| read_aloud(text, Language::English);
        assert_eq!(read("Volume at 23 percent, 100, 1,250."), "Volume at twenty-three percent, one hundred, one thousand two hundred fifty.");
        assert_eq!(read("1981, 1905, 2001, 2026, 1900, 2077"), "nineteen eighty-one, nineteen oh five, two thousand one, twenty twenty-six, nineteen hundred, twenty seventy-seven");
        assert_eq!(read("It's 3:45 PM, 3:00 PM, 15:05, 15:00"), "It's three forty-five PM, three PM, fifteen oh five, fifteen hundred");
        assert_eq!(read("Call 988, or 116 123. In 4K on PS5."), "Call nine eight eight, or one one six, one two three. In four K on PS five.");
        assert_eq!(read("On July 4, 1776. Today is Tuesday, December 29. June 21, May 30, 1.5"), "On July fourth, seventeen seventy-six. Today is Tuesday, December twenty-ninth. June twenty-first, May thirtieth, one point five");
    }

    #[test]
    fn a_dragged_vowel_is_told_from_a_sentence() {
        let hum = |at: usize, note: f32| (1..12).map(|n| (at as f32 / RATE as f32 * std::f32::consts::TAU * note * n as f32).sin() / n as f32).sum::<f32>() * 0.2;
        let still: Vec<f32> = (0..RATE).map(|at| hum(at, 130.0)).collect();
        assert!(held(&still) > 0.8);
        // Every tenth of a second another sound.
        let moving: Vec<f32> = (0..RATE).map(|at| hum(at, 130.0) * if at / (RATE / 10) % 2 == 0 { 1.0 } else { 0.0 } + hum(at, 900.0) * if at / (RATE / 10) % 2 == 1 { 1.0 } else { 0.0 }).collect();
        assert!(held(&moving) < DRAGGED);
    }

    #[test]
    fn an_answer_in_pieces_is_put_together() {
        assert_eq!(pieces(b"4\r\nAste\r\n1;x=y\r\nr\r\n0\r\n\r\n").as_deref(), Some(&b"Aster"[..]));
        assert_eq!(pieces(b"4\r\nAste\r\n5\r\nr"), None);
    }

    #[test]
    fn a_kept_sentence_comes_back_as_it_was() {
        let samples: Vec<f32> = (0..RATE).map(|i| (i as f32 * 0.05).sin() * 0.4).collect();
        let back = wav(&to_wav(&samples, RATE)).unwrap();
        assert_eq!(back.len(), samples.len());
        assert!(back.iter().zip(&samples).all(|(a, b)| (a - b).abs() < 0.001));
        assert!(clean(&vec![0.0; RATE]).is_none());
        let labelled = [to_wav(&samples, RATE), b"LIST\x04\x00\x00\x00\xff\x7f\xff\x7f".to_vec()].concat();
        assert_eq!(wav(&labelled).unwrap(), back);
    }
}