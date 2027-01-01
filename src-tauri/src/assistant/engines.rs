// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! The recognisers, loaded from the folder they were downloaded to and freed as soon as nobody is speaking:
//! parakeet.cpp (every language), sherpa-onnx with an Italian-only model, and sherpa-onnx's keyword spotter.
use super::sound::Language;
use std::ffi::{c_char, c_void, CStr, CString};
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::ptr::{null, null_mut};
use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_DEFAULT_DIRS, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR};

pub const RATE: usize = 16_000;
type Handle = *mut c_void;

struct Library(windows_sys::Win32::Foundation::HMODULE);

impl Library {
    /// Never unloaded: the engines keep threads of their own.
    fn open(path: &Path) -> Result<Self, String> {
        let wide: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
        // The engine's own folder first, for the libraries it needs.
        let module = unsafe { LoadLibraryExW(wide.as_ptr(), null_mut(), LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_DEFAULT_DIRS) };
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        if module.is_null() { return Err(format!("{name}: {}", std::io::Error::last_os_error())); }
        Ok(Self(module))
    }

    /// # Safety
    /// `T` must be the type of the function with that name.
    unsafe fn function<T: Copy>(&self, name: &CStr) -> Result<T, String> {
        const { assert!(size_of::<T>() == size_of::<usize>()) };
        let at = GetProcAddress(self.0, name.as_ptr().cast()).ok_or_else(|| format!("{} is missing", name.to_string_lossy()))?;
        Ok(std::mem::transmute_copy(&at))
    }
}

fn text_path(path: &Path) -> Result<CString, String> {
    CString::new(path.to_str().ok_or("unreadable path")?).map_err(|error| error.to_string())
}

/// A little silence around the words: without it the first and the last are lost.
fn padded(samples: &[f32]) -> Vec<f32> {
    let mut all = vec![0.0; 6400];
    all.extend_from_slice(samples);
    all.resize(all.len() + 6400, 0.0);
    all
}

fn split(text: &str) -> Vec<String> {
    text.split_whitespace().filter(|word| word.chars().any(char::is_alphanumeric)).map(str::to_owned).collect()
}

#[repr(C)]
#[derive(Clone, Copy)]
struct ContextParams { use_gpu: bool, gpu_device: i32 }

#[repr(C)]
#[derive(Clone, Copy)]
struct FullParams { strategy: i32, n_threads: i32, offset_ms: i32, duration_ms: i32, no_context: bool, audio_ctx: i32, calls: [*mut c_void; 10] }

unsafe extern "C" fn quiet(_: i32, _: *const c_char, _: *mut c_void) {}

/// The first ear: twenty-five languages, on the processor only.
pub struct Ear {
    init: unsafe extern "C" fn(*const c_char, ContextParams) -> Handle,
    free: unsafe extern "C" fn(Handle),
    full: unsafe extern "C" fn(Handle, FullParams, *const f32, i32) -> i32,
    segments: unsafe extern "C" fn(Handle) -> i32,
    text: unsafe extern "C" fn(Handle, i32) -> *const c_char,
    params: FullParams,
    model: CString,
    context: Handle,
}

impl Ear {
    pub fn new(engine: &Path, model: &Path, threads: i32) -> Result<Self, String> {
        unsafe {
            let ggml = Library::open(&engine.join("ggml.dll"))?;
            let load: unsafe extern "C" fn(*const c_char) = ggml.function(c"ggml_backend_load_all_from_path")?;
            load(text_path(engine)?.as_ptr());
            let lib = Library::open(&engine.join("parakeet.dll"))?;
            let log: unsafe extern "C" fn(unsafe extern "C" fn(i32, *const c_char, *mut c_void), *mut c_void) = lib.function(c"parakeet_log_set")?;
            log(quiet, null_mut());
            let defaults: unsafe extern "C" fn(i32) -> *const FullParams = lib.function(c"parakeet_full_default_params_by_ref")?;
            let mut params = *defaults(0).as_ref().ok_or("no settings from the recogniser")?;
            params.n_threads = threads;
            params.no_context = true;
            Ok(Self {
                init: lib.function(c"parakeet_init_from_file_with_params")?, free: lib.function(c"parakeet_free")?,
                full: lib.function(c"parakeet_full")?, segments: lib.function(c"parakeet_full_n_segments")?,
                text: lib.function(c"parakeet_full_get_segment_text")?, params, model: text_path(model)?, context: null_mut(),
            })
        }
    }

    pub fn wake(&mut self) -> Result<(), String> {
        if self.context.is_null() { self.context = unsafe { (self.init)(self.model.as_ptr(), ContextParams { use_gpu: false, gpu_device: 0 }) }; }
        if self.context.is_null() { Err("the recogniser's model was not read".into()) } else { Ok(()) }
    }

    pub fn rest(&mut self) {
        if !self.context.is_null() { unsafe { (self.free)(self.context) }; self.context = null_mut(); }
    }

    pub fn words(&mut self, samples: &[f32]) -> Vec<String> {
        if self.wake().is_err() { return vec![]; }
        let all = padded(samples);
        unsafe {
            if (self.full)(self.context, self.params, all.as_ptr(), all.len() as i32) != 0 { return vec![]; }
            let mut text = String::new();
            for segment in 0..(self.segments)(self.context) {
                let at = (self.text)(self.context, segment);
                if !at.is_null() { text.push_str(&CStr::from_ptr(at).to_string_lossy()); text.push(' '); }
            }
            split(&text)
        }
    }
}

const SHERPA: &CStr = c"1.13.8";

/// The structures below follow this version's header, so no other one is used.
unsafe fn sherpa(engine: &Path) -> Result<Library, String> {
    let lib = Library::open(&engine.join("sherpa-onnx-c-api.dll"))?;
    let version: unsafe extern "C" fn() -> *const c_char = lib.function(c"SherpaOnnxGetVersionStr")?;
    let found = version();
    if found.is_null() || CStr::from_ptr(found) != SHERPA { return Err("unexpected version of the recogniser".into()); }
    Ok(lib)
}

/// The beginning of the recogniser's settings; everything after it stays at zero, which means «as usual».
#[repr(C)]
struct ItalianSettings {
    feature: [i32; 2], other: [*const c_char; 4], nemo_ctc: *const c_char, whisper_tdnn: [u64; 7],
    tokens: *const c_char, threads: i32, debug: i32, rest: [u64; 500],
}

#[repr(C)]
struct Heard { text: *const c_char }

/// The second ear knows only Italian: it is asked when the first hears nothing that makes sense.
pub struct Italian {
    create: unsafe extern "C" fn(*const ItalianSettings) -> Handle,
    destroy: unsafe extern "C" fn(Handle),
    stream: unsafe extern "C" fn(Handle) -> Handle,
    end: unsafe extern "C" fn(Handle),
    accept: unsafe extern "C" fn(Handle, i32, *const f32, i32),
    decode: unsafe extern "C" fn(Handle, Handle),
    result: unsafe extern "C" fn(Handle) -> *const Heard,
    forget: unsafe extern "C" fn(*const Heard),
    model: CString,
    tokens: CString,
    threads: i32,
    context: Handle,
}

impl Italian {
    pub fn new(engine: &Path, folder: &Path, threads: i32) -> Result<Self, String> {
        unsafe {
            let lib = sherpa(engine)?;
            Ok(Self {
                create: lib.function(c"SherpaOnnxCreateOfflineRecognizer")?, destroy: lib.function(c"SherpaOnnxDestroyOfflineRecognizer")?,
                stream: lib.function(c"SherpaOnnxCreateOfflineStream")?, end: lib.function(c"SherpaOnnxDestroyOfflineStream")?,
                accept: lib.function(c"SherpaOnnxAcceptWaveformOffline")?, decode: lib.function(c"SherpaOnnxDecodeOfflineStream")?,
                result: lib.function(c"SherpaOnnxGetOfflineStreamResult")?, forget: lib.function(c"SherpaOnnxDestroyOfflineRecognizerResult")?,
                model: text_path(&folder.join("model.int8.onnx"))?, tokens: text_path(&folder.join("tokens.txt"))?, threads, context: null_mut(),
            })
        }
    }

    pub fn rest(&mut self) {
        if !self.context.is_null() { unsafe { (self.destroy)(self.context) }; self.context = null_mut(); }
    }

    fn wake(&mut self) {
        if !self.context.is_null() { return; }
        let settings = ItalianSettings {
            feature: [RATE as i32, 80], other: [null(); 4], nemo_ctc: self.model.as_ptr(), whisper_tdnn: [0; 7],
            tokens: self.tokens.as_ptr(), threads: self.threads, debug: 0, rest: [0; 500],
        };
        self.context = unsafe { (self.create)(&settings) };
    }

    pub fn words(&mut self, samples: &[f32]) -> Vec<String> {
        self.wake();
        if self.context.is_null() { return vec![]; }
        unsafe {
            let all = padded(samples);
            let stream = (self.stream)(self.context);
            if stream.is_null() { return vec![]; }
            (self.accept)(stream, RATE as i32, all.as_ptr(), all.len() as i32);
            (self.decode)(self.context, stream);
            let heard = (self.result)(stream);
            let text = heard.as_ref().filter(|heard| !heard.text.is_null())
                .map(|heard| CStr::from_ptr(heard.text).to_string_lossy().into_owned()).unwrap_or_default();
            if !heard.is_null() { (self.forget)(heard); }
            (self.end)(stream);
            split(&text)
        }
    }
}

#[repr(C)]
struct OnlineModel {
    encoder: *const c_char, decoder: *const c_char, joiner: *const c_char, paraformer: [*const c_char; 2], zipformer2_ctc: *const c_char,
    tokens: *const c_char, threads: i32, provider: *const c_char, debug: i32, model_type: *const c_char, modeling_unit: *const c_char,
    bpe_vocab: *const c_char, tokens_buf: *const c_char, tokens_buf_size: i32, nemo_ctc: *const c_char, t_one_ctc: *const c_char,
}

#[repr(C)]
struct SpotterSettings {
    feature: [i32; 2], model: OnlineModel, max_active_paths: i32, trailing_blanks: i32, score: f32, threshold: f32,
    keywords_file: *const c_char, keywords: *const c_char, keywords_size: i32,
}

/// The two lists for the listener, each spelling with how sure it has to be. «S» and «L» say which list it was.
fn spellings(strict: &str, loose: &str, sense: f32) -> String {
    let sense = sense.clamp(0.0, 1.0);
    let harder = (0.5 - sense).max(0.0) * 0.5;
    let mut all: String = strict.lines().filter_map(|line| {
        let (line, least) = line.rsplit_once('#')?;
        Some(format!("{line}#{:.3} @S\n", least.parse::<f32>().ok()? + harder))
    }).collect();
    if sense > 0.2 {
        let (least, push) = if sense >= 0.5 { (0.002 - (sense - 0.5) * 0.0036, 2.5 + (sense - 0.5) * 2.0) } else { (0.002 + (0.5 - sense) * 0.3, 2.5 - (0.5 - sense) * 4.0) };
        for line in loose.lines() { all += &format!("{line} :{push:.2} #{least:.4} @L\n"); }
    }
    all
}

#[repr(C)]
struct Keyword { keyword: *const c_char, tokens: *const c_char, pieces: *const *const c_char, count: i32, times: *const f32 }

// What an English ear writes when somebody says «Hey Aster», in this model's own pieces of words: one list for each
// language, because every accent comes out differently. Kept only if hours of speech in the six languages hardly ever set them off.
const ENGLISH: &str = "▁HE Y ▁AS TER :1.5 #0.12\n▁HE ▁AS TER :1.5 #0.08\n▁HE Y AS TER :1.5 #0.08\n";
const ITALIAN: &str = "▁A ▁ Y AS T :1.0 #0.005\n▁A ▁YES ▁THERE :1.0 #0.005\n▁A ▁YES TER :1.0 #0.005\n▁A ▁AS TER :1.0 #0.005\n▁A ▁US ▁THAT :1.0 #0.005\n▁A H ▁S ▁THAT :1.0 #0.005\n▁A US TED :1.0 #0.005\n▁A ▁US ▁THERE :1.0 #0.005\n▁A ▁E S TER :1.0 #0.005\n▁A H ▁ST ER :1.0 #0.005\n▁A Y ▁ST ER :1.0 #0.005\n▁A Y ▁AS TER :1.0 #0.005\n▁A Y AS TER :1.0 #0.005\n▁A ▁US TER :1.0 #0.005\n▁A ▁YES ▁THAT :1.0 #0.005\n";
const FRENCH: &str = "▁A ▁S TER :1.0 #0.005\n▁HE Y ▁AS TER :1.0 #0.005\n▁PA S T ▁HER :1.0 #0.005\n▁A ES TER :1.0 #0.005\n▁A H ▁S ▁TO :1.0 #0.005\n▁I ▁AS TER :1.0 #0.005\n▁A EST A :1.0 #0.005\n▁HAS T ▁HER :1.0 #0.005\n";
const GERMAN: &str = "▁HE Y ▁AS TER :1.0 #0.015\n▁PA Y ▁AS K ED :1.0 #0.015\n▁HE Y ▁US TER :1.0 #0.015\n▁HE Y ▁A US T :1.0 #0.015\n▁PA Y ▁US TA :1.0 #0.015\n▁HE Y ▁US ▁THE :1.0 #0.015\n▁HE ▁AS K :1.0 #0.4\n";
const SPANISH: &str = "▁A EST HE :1.0 #0.005\n▁A ▁YES TER :1.0 #0.005\n▁A ▁S ▁THERE :1.0 #0.005\n▁A ▁AS TER :1.0 #0.005\n▁A H ▁S ▁THERE :1.0 #0.005\n▁P ▁ EST ▁K :1.0 #0.005\n";
const PORTUGUESE: &str = "▁A ▁ST E ER :1.0 #0.005\n▁A US TI :1.0 #0.005\n▁YES ▁DE AR :1.0 #0.005\n▁THE ▁S D :1.0 #0.005\n▁A H ▁ST E ER :1.0 #0.005\n▁BE ▁A ▁ST :1.0 #0.005\n▁A ▁US ▁THERE :1.0 #0.005\n";

// More ways the same ear writes it: said fast, slowly, in one breath, far from the microphone. They come up in other
// sentences too, a dozen times in an hour of talk, so each of these is only a doubt that the full ear clears up.
const LOOSE_ENGLISH: &str = "▁AND ▁PA Y\n▁HE Y ▁AS\n▁HE ▁AS K\n▁HE Y AS\n▁HE Y ▁US\n▁PA Y ▁AS\n▁PA S TA\n▁HE Y ▁AFTER\n▁HE ▁HAS ▁TO\n▁THEY ▁AS K\n▁PA Y ▁US\n▁PA ID ▁US\n▁PA Y AS\n▁HE Y ▁O S\n▁AND ▁P ▁AS\n▁HE Y ▁YES\n▁AND ▁HE ▁AS\n▁AND ▁P ▁S\n▁PA Y O S\n▁YES TER DAY\n▁HE Y ▁HO S\n▁AND ▁HE Y ▁I ▁AS\n▁AND ▁CHA O S\n▁AND ▁K AS\n▁AND ▁HE ▁DOES\n▁AND ▁K ▁AS\n▁YES ▁S IR\n▁P IG ▁US\n▁HE Y ▁A US\n▁YES ▁THAT ▁IS\n▁AND ▁A ▁PA S\n▁AND ▁HE Y ▁EVERY ▁AS\n▁HO S TER\n";
const LOOSE_ITALIAN: &str = "▁AND ▁A ▁YES\n▁AND ▁YES ▁THERE\n▁AND ▁A ▁US\n▁HE Y ▁YES\n▁HE ▁AS K\n▁AND ▁A EST\n▁AND ▁YES ▁THAT\n▁A ▁YOU AS\n▁AND ▁A ▁AS\n▁I ▁JUST ▁THINK\n▁HE Y ▁US\n▁AND ▁E ▁YES\n▁A ▁YES ▁IT\n▁A ▁YES ▁THE\n▁HE Y ▁AS\n▁A Y AS\n▁HE ▁HAS ▁THE\n▁AND ▁E IGHT ▁YES\n▁AND ▁K ATE ▁AS\n▁AND ▁YEAH ▁THAT\n▁A ▁US H\n▁AND ▁I ▁JUST\n";
const LOOSE_FRENCH: &str = "▁AND ▁AS TER\n▁HE Y ▁AS\n▁AND ▁A EST\n▁YES TER ▁GET\n▁AND ▁HE ▁AS\n▁A ▁STA IR\n▁AS ▁THEIR ▁MAN\n▁AND ▁AS ▁HER\n▁AND ▁THEY ▁AS\n▁HE ▁HAS ▁STILL\n▁IT ▁AS ▁THE\n▁AND ▁AS ▁THERE\n▁AND ▁YES TER\n▁HE Y ▁YES\n▁AS ▁TO ▁K\n▁AS ▁THE ▁K\n▁A ▁ST E\n▁YES ▁THERE ▁WILL\n▁AS ▁THEIR ▁ME\n▁A ▁S ▁THERE\n▁AND ▁AS T\n";
const LOOSE_GERMAN: &str = "▁HE Y ▁AS\n▁HE Y ▁US\n▁AND ▁HE ▁AS\n▁PA Y ▁US\n▁HE Y ▁ALSO\n▁HE Y ▁O S\n▁HE Y ▁AFTER\n▁AND ▁A EST\n▁AND ▁OKAY ▁AS\n▁AND ▁A ▁AS\n▁PA Y ▁AS\n▁AND ▁A ▁US\n▁AND ▁A ▁PA S\n▁AND ▁K ▁O S\n▁OKAY ▁SO ▁YOU\n▁HE Y ▁HO S\n▁PA Y ▁E S\n▁A EST A\n▁AS ▁S ER\n▁HE Y ▁I ▁ST\n▁THEY ▁ALSO ▁MA\n";
const LOOSE_SPANISH: &str = "▁A ▁YES ▁THERE\n▁AND ▁A ▁AS\n▁AND ▁A ▁US\n▁AND ▁A ▁YES\n▁HE ▁AS K\n▁A ▁S ▁DE\n▁AND ▁BA Y ▁YES\n▁A ▁S ▁DID\n▁A EST ▁K\n▁A EST ▁THING\n▁A ▁US ▁THERE\n▁A EST ▁THERE\n▁YES ▁THERE ▁ONE\n▁HE Y ▁YES\n▁THE ▁AS TER\n";
const LOOSE_PORTUGUESE: &str = "▁AND ▁E AS\n▁HE ▁AS K\n▁AND ▁B ▁S\n▁HE ▁S D\n▁E AT ▁A ▁ST\n▁YES ▁DID ▁YOU\n▁AND ▁E ▁YES\n▁HE ▁A ▁ST\n▁AND ▁BE ▁AS\n▁AND ▁YES TER\n▁THE ▁A US\n▁AND ▁B ▁YES\n▁AND ▁A ▁YES\n▁AND ▁THEY ▁A US\n▁B ▁S D\n▁YES ▁IT ▁YOU\n▁HE ▁YES TER\n";

/// Quiet voices and poor microphones are lifted to the same level, slowly enough not to lift the room between two words.
struct Lift { top: f32, gain: f32 }

impl Lift {
    fn raise(&mut self, samples: &[f32]) -> Vec<f32> {
        let mut out = Vec::with_capacity(samples.len());
        for piece in samples.chunks(RATE / 10) {
            self.top = piece.iter().fold(self.top * 0.93f32.powf(piece.len() as f32 * 10.0 / RATE as f32), |top, v| top.max(v.abs()));
            let wanted = (0.35 / self.top.max(1e-4)).clamp(1.0, 30.0);
            for v in piece {
                self.gain += (wanted - self.gain) * if wanted < self.gain { 0.01 } else { 0.0015 };
                out.push((v * self.gain).clamp(-1.0, 1.0));
            }
        }
        out
    }
}

/// The listener for «Ehi Aster»: a few megabytes and one thread, the only thing that runs while nobody calls.
pub struct Spotter {
    accept: unsafe extern "C" fn(Handle, i32, *const f32, i32),
    ready: unsafe extern "C" fn(Handle, Handle) -> i32,
    decode: unsafe extern "C" fn(Handle, Handle),
    result: unsafe extern "C" fn(Handle, Handle) -> *const Keyword,
    forget: unsafe extern "C" fn(*const Keyword),
    stream: unsafe extern "C" fn(Handle) -> Handle,
    end: unsafe extern "C" fn(Handle),
    destroy: unsafe extern "C" fn(Handle),
    context: Handle,
    now: Handle,
    fed: usize,
    lift: Lift,
    /// What it heard last leaves no doubt.
    pub sure: bool,
}

impl Spotter {
    /// `sense`: how readily it answers, from 0 to 1.
    pub fn new(engine: &Path, folder: &Path, language: Language, sense: f32) -> Result<Self, String> {
        let (strict, loose) = match language {
            Language::English => (ENGLISH, LOOSE_ENGLISH),
            Language::Italian => (ITALIAN, LOOSE_ITALIAN),
            Language::French => (FRENCH, LOOSE_FRENCH),
            Language::German => (GERMAN, LOOSE_GERMAN),
            Language::Spanish => (SPANISH, LOOSE_SPANISH),
            Language::Portuguese => (PORTUGUESE, LOOSE_PORTUGUESE),
        };
        let calls = spellings(strict, loose, sense);
        unsafe {
            let lib = sherpa(engine)?;
            let create: unsafe extern "C" fn(*const SpotterSettings) -> Handle = lib.function(c"SherpaOnnxCreateKeywordSpotter")?;
            let part = |name: &str| text_path(&folder.join(format!("{name}-epoch-12-avg-2-chunk-16-left-64.int8.onnx")));
            let (encoder, decoder, joiner, tokens) = (part("encoder")?, part("decoder")?, part("joiner")?, text_path(&folder.join("tokens.txt"))?);
            let calls = CString::new(calls).map_err(|error| error.to_string())?;
            let none = null();
            let settings = SpotterSettings {
                feature: [RATE as i32, 80],
                model: OnlineModel {
                    encoder: encoder.as_ptr(), decoder: decoder.as_ptr(), joiner: joiner.as_ptr(), paraformer: [none; 2], zipformer2_ctc: none,
                    tokens: tokens.as_ptr(), threads: 1, provider: c"cpu".as_ptr(), debug: 0, model_type: none, modeling_unit: none,
                    bpe_vocab: none, tokens_buf: none, tokens_buf_size: 0, nemo_ctc: none, t_one_ctc: none,
                },
                max_active_paths: 8, trailing_blanks: 1, score: 1.0, threshold: 0.25,
                keywords_file: none, keywords: calls.as_ptr(), keywords_size: calls.as_bytes().len() as i32,
            };
            let spotter = Self {
                accept: lib.function(c"SherpaOnnxOnlineStreamAcceptWaveform")?, ready: lib.function(c"SherpaOnnxIsKeywordStreamReady")?,
                decode: lib.function(c"SherpaOnnxDecodeKeywordStream")?, result: lib.function(c"SherpaOnnxGetKeywordResult")?,
                forget: lib.function(c"SherpaOnnxDestroyKeywordResult")?, stream: lib.function(c"SherpaOnnxCreateKeywordStream")?,
                end: lib.function(c"SherpaOnnxDestroyOnlineStream")?, destroy: lib.function(c"SherpaOnnxDestroyKeywordSpotter")?,
                context: create(&settings), now: null_mut(), fed: 0, lift: Lift { top: 0.0, gain: 1.0 }, sure: false,
            };
            if spotter.context.is_null() { return Err("the listener's model was not read".into()); }
            Ok(spotter)
        }
    }

    /// What was heard until now no longer counts.
    pub fn forget(&mut self) {
        if !self.now.is_null() { unsafe { (self.end)(self.now) }; self.now = null_mut(); }
        self.fed = 0;
    }

    /// The level it has learnt from the room, so that a sound heard again is heard the same way.
    pub fn as_new(&mut self) { self.forget(); self.lift = Lift { top: 0.0, gain: 1.0 }; }

    /// Whether the phrase was heard in this piece of sound, and the second it ended at. The listener starts counting again
    /// after a long silence, so the second is right only for a short piece heard from the start.
    pub fn called(&mut self, samples: &[f32]) -> Option<f32> {
        unsafe {
            if self.now.is_null() { self.now = (self.stream)(self.context); }
            if self.now.is_null() { return None; }
            let samples = self.lift.raise(samples);
            (self.accept)(self.now, RATE as i32, samples.as_ptr(), samples.len() as i32);
            self.fed += samples.len();
            let mut found = None;
            while found.is_none() && (self.ready)(self.context, self.now) != 0 {
                (self.decode)(self.context, self.now);
                let result = (self.result)(self.context, self.now);
                if let Some(result) = result.as_ref().filter(|result| !result.keyword.is_null() && !CStr::from_ptr(result.keyword).is_empty()) {
                    self.sure = CStr::from_ptr(result.keyword).to_bytes().starts_with(b"S");
                    // The time is where the last piece begins: a little more and the name is over.
                    found = Some(if result.times.is_null() || result.count < 1 { f32::MAX } else { *result.times.add(result.count as usize - 1) + 0.08 });
                }
                if !result.is_null() { (self.forget)(result); }
            }
            // A fresh start now and then: nothing grows however long the PC stays on.
            if found.is_some() || self.fed > RATE * 600 { self.forget(); }
            found
        }
    }
}

impl Drop for Spotter {
    fn drop(&mut self) {
        self.forget();
        if !self.context.is_null() { unsafe { (self.destroy)(self.context) } }
    }
}