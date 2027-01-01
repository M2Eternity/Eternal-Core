// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! What the assistant needs on this PC, downloaded only when it is asked for: the engines that listen, the voice of the
//! chosen language with the answers it has already recorded and, for who wants it, the model that answers the other questions. Every file is an exact one, known
//! by its size and its SHA-256; an interrupted download goes on from where it was.
use crate::emulator_portable::{download_resumable, DownloadSource};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Webview};

const FAILED: &str = "The download did not finish. Check the connection and try again.";
const NO_ROOM: &str = "There is not enough free space for this download.";
const EVENT: &str = "aster-assistant-files";

enum Kind {
    /// The file itself, with the name it gets here.
    File(&'static str),
    /// The files of an archive whose names begin like one of these, all in one folder.
    Zip(&'static str, &'static [&'static str]),
    TarBz2(&'static str, &'static [&'static str]),
}

struct Part { id: &'static str, source: DownloadSource, kind: Kind }

const fn part(id: &'static str, url: &'static str, bytes: u64, sha256: &'static str, kind: Kind) -> Part {
    Part { id, source: DownloadSource { url, sha256, bytes }, kind }
}

/// Needed in every language.
const EARS: &[Part] = &[
    part("ear", "https://huggingface.co/ggml-org/parakeet-GGUF/resolve/35156454d1a39de06863303dd209fd2bed6ee079/ggml-parakeet-tdt-0.6b-v3-q4_0.bin",
        355_615_679, "aa7fe2f5fb47d863ca23e8b1d490632d63a2599f515268b6d6bd656158dad45e", Kind::File("ear.bin")),
    part("ear-engine", "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip",
        9_168_428, "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b", Kind::Zip("ear-engine", &["parakeet.dll", "ggml"])),
    part("second-engine", "https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.13.8/sherpa-onnx-v1.13.8-win-x64-shared-MD-Release-no-tts.tar.bz2",
        19_164_933, "876e6b89b8cf84a3a1b375a397507f2cfe9c227c2a945411a11a668475fcb5d3", Kind::TarBz2("ear-engine", &["sherpa-onnx-c-api.dll", "onnxruntime.dll"])),
    part("call", "https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2",
        17_626_723, "f170013b4716e41b62b9bfd809687c207cef798ef9bc6534d524e17af9b6561a", Kind::TarBz2("call", &[
            "encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx", "decoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx",
            "joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx", "tokens.txt"])),
    part("voice-engine", "https://github.com/CrispStrobe/CrispASR/releases/download/v0.8.61/crispasr-windows-x86_64-vulkan.zip",
        38_348_609, "528de6bcf1c98691a7c6900ab2599c194725b62613b77429ea534b43b70a8071", Kind::Zip("voice-engine", &["crispasr.exe", "crispasr.dll", "ggml", "whisper.dll", "LICENSE", "THIRD_PARTY"])),
    part("ear-names", "https://huggingface.co/cstr/qwen3-asr-0.6b-GGUF/resolve/9583ae4cc0f74c1d1fa0e82f85657dbf876deb30/qwen3-asr-0.6b-q4_k.gguf",
        669_367_968, "968e5695eaa8a6cafa2da1e080869072fdba8f3509c4b8dc1f489d519629bc91", Kind::File("ear-names.gguf")),
];

const ITALIAN: &[Part] = &[
    part("ear-it", "https://huggingface.co/krut42/voice-fastconformer-it-ctc-int8/resolve/60368a0e4754cde6b3b359eccfaa158ea6c082bc/model.int8.onnx",
        172_836_959, "f704164c7a1ca23300f7220d78a0f1b74521fef825ec3aaa7cbe531ea156f163", Kind::File("ear-it/model.int8.onnx")),
    part("ear-it-words", "https://huggingface.co/krut42/voice-fastconformer-it-ctc-int8/resolve/60368a0e4754cde6b3b359eccfaa158ea6c082bc/tokens.txt",
        4_365, "955c3b82d9b031aca2447c367975d54ae1b793994ffe4ac9ecc8afd7ccdf87b2", Kind::File("ear-it/tokens.txt")),
    part("voice", "https://huggingface.co/cstr/qwen3-tts-0.6b-customvoice-GGUF/resolve/29094dcb46f19b0898616aa9aeb876aa9aa6e086/qwen3-tts-12hz-0.6b-customvoice-q8_0.gguf",
        967_980_192, "5227dcbc4df7c5533341d111cc469fa491a48e722b23dd10f553181b52dff2d9", Kind::File("voice/voice.gguf")),
    part("voice-sound", "https://huggingface.co/cstr/qwen3-tts-tokenizer-12hz-GGUF/resolve/344e279551177654762e5c7d39e217834325f222/qwen3-tts-tokenizer-12hz.gguf",
        358_453_280, "70dc95dbfdd9aa5d9d406236ff771d061bf17b0cda02a72513953355606e719b", Kind::File("voice/sound.gguf")),
    part("recordings-it", "https://raw.githubusercontent.com/LoZazaMastro/Aster/b0e484b26a6d4778a09c29ece888ca921b955f21/voices/it.zip",
        24_739_278, "5f49bc83ba95b849f920ad61ba1d34c0eba2904ebb74e6723e3a57c52b32cf2e", Kind::File("recordings/it.zip")),
];

/// The engine of every voice but the Italian one.
const LIGHT: &[Part] = &[
    part("voice-en-engine", "https://github.com/kyutai-labs/pocket-tts/releases/download/v4.0.2/pocket-tts-4.0.1-x86_64-pc-windows-msvc.zip",
        7_915_949, "db301fa2fc146f9e7c05a2e14338ff7080cd0a6fd0611a7e80d3915f33726623", Kind::Zip("voice-en-engine", &["pocket-tts.exe", "LICENSE"])),
];

const ENGLISH: &[Part] = &[
    part("voice-en", "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/0fc18535ef60b43603130f82832a2b6dbbe6b04b/languages/english_2026-10/model.safetensors",
        219_029_196, "4c56cbd171c63e8a26ea61f5d48b8a0cd8f3c51f4652c0ab9a19bfcced8c931d", Kind::File("voice-en/model.safetensors")),
    part("voice-en-words", "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/0fc18535ef60b43603130f82832a2b6dbbe6b04b/languages/english_2026-10/tokenizer.json",
        245_020, "f498428e1eafee50492f7be13dc9bfafcfc12e508cd0eb1b01c92ecd5d8c6687", Kind::File("voice-en/tokenizer.json")),
    part("voice-en-michael", "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/0fc18535ef60b43603130f82832a2b6dbbe6b04b/languages/english_2026-10/embeddings/michael.safetensors",
        7_128_888, "9f6538650ed3b664ab847d05244f51f04db22ce7ea00e2b285f51d91d6308ce0", Kind::File("voice-en/michael.safetensors")),
    part("recordings-en", "https://raw.githubusercontent.com/LoZazaMastro/Aster/f782dbd54d5b8654759aec69cab82c3cbf2e1664/voices/en.zip",
        20_608_758, "386eb3e9d8a5641d9c2faf788d2de4fdbe2b95c5e4e7c92fb5b643b9052c05f7", Kind::File("recordings/en.zip")),
];

const FRENCH: &[Part] = &[
    part("voice-fr", "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/0fc18535ef60b43603130f82832a2b6dbbe6b04b/languages/french/model.safetensors",
        219_029_196, "56366cfed6c25bfcd3bf4c61e66e06efaf52e78a5d06e1dcade1c588495bc699", Kind::File("voice-fr/model.safetensors")),
    part("voice-fr-words", "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/0fc18535ef60b43603130f82832a2b6dbbe6b04b/languages/french/tokenizer.json",
        246_403, "6211acffe9cb95172f71f0051f18e26ea305b2b32ea00b331ee976551c70887f", Kind::File("voice-fr/tokenizer.json")),
    part("voice-fr-estelle", "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/0fc18535ef60b43603130f82832a2b6dbbe6b04b/languages/french/embeddings/estelle.safetensors",
        7_571_256, "d9efd55657f74ba9483caec23f9fd1d155e121b058feef86af3760d54ea8aa15", Kind::File("voice-fr/estelle.safetensors")),
    part("recordings-fr", "https://raw.githubusercontent.com/LoZazaMastro/Aster/f782dbd54d5b8654759aec69cab82c3cbf2e1664/voices/fr.zip",
        16_542_144, "3ca3947506a7bffbe34213a1ad3bb40f47ba6ae6a32a96e3023766cd06581780", Kind::File("recordings/fr.zip")),
];

const GERMAN: &[Part] = &[
    part("voice-de", "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/0fc18535ef60b43603130f82832a2b6dbbe6b04b/languages/german/model.safetensors",
        219_029_196, "9fe42605604832349e3f495177bde56b77ae8fee73b2ed4b63236092ccde7621", Kind::File("voice-de/model.safetensors")),
    part("voice-de-words", "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/0fc18535ef60b43603130f82832a2b6dbbe6b04b/languages/german/tokenizer.json",
        245_966, "2d77849811e3d1b6ae80e5b11b203f57e1847901104d8a0573b34f46f8dddb53", Kind::File("voice-de/tokenizer.json")),
    part("voice-de-juergen", "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/0fc18535ef60b43603130f82832a2b6dbbe6b04b/languages/german/embeddings/juergen.safetensors",
        6_096_696, "65104a25b2aa797c50b2cee555cb75deb6abba10169168b95857227a054126d1", Kind::File("voice-de/juergen.safetensors")),
    part("recordings-de", "https://raw.githubusercontent.com/LoZazaMastro/Aster/f782dbd54d5b8654759aec69cab82c3cbf2e1664/voices/de.zip",
        21_251_483, "5bc9ddbf2ab7943fcfd10fb513c8926fc81c793ee8f3ad547bec48f071590777", Kind::File("recordings/de.zip")),
];

const SPANISH: &[Part] = &[
    part("voice-es", "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/0fc18535ef60b43603130f82832a2b6dbbe6b04b/languages/spanish/model.safetensors",
        219_029_196, "c4988ff376692f2ab1e85b17350755b08f16e49c0b5f0de8b271efa9abd71de7", Kind::File("voice-es/model.safetensors")),
    part("voice-es-words", "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/0fc18535ef60b43603130f82832a2b6dbbe6b04b/languages/spanish/tokenizer.json",
        246_610, "9ade09bbdc64ab2b59952b90773fa0890b780ece4fd5aef0d36a00c6ad5f0531", Kind::File("voice-es/tokenizer.json")),
    part("voice-es-lola", "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/0fc18535ef60b43603130f82832a2b6dbbe6b04b/languages/spanish/embeddings/lola.safetensors",
        5_457_720, "967b8f08639345ff5ad1a912a5542fe421518c3f80b87d52078c6726348ab1e7", Kind::File("voice-es/lola.safetensors")),
    part("recordings-es", "https://raw.githubusercontent.com/LoZazaMastro/Aster/f782dbd54d5b8654759aec69cab82c3cbf2e1664/voices/es.zip",
        21_527_127, "22011eff74b27fd21d881126907fd2c03d79db0199d3735e162e7977daf9d22e", Kind::File("recordings/es.zip")),
];

const PORTUGUESE: &[Part] = &[
    part("voice-pt", "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/0fc18535ef60b43603130f82832a2b6dbbe6b04b/languages/portuguese/model.safetensors",
        219_029_196, "28e20f32515ba8bd0eaec69671f11f8921414fcdc375aa072fa09f46cc1057c5", Kind::File("voice-pt/model.safetensors")),
    part("voice-pt-words", "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/0fc18535ef60b43603130f82832a2b6dbbe6b04b/languages/portuguese/tokenizer.json",
        247_014, "b33e269f7f042a763080d71ba087d74d2f6759674b238a723c028e436b1a25ab", Kind::File("voice-pt/tokenizer.json")),
    part("voice-pt-rafael", "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/0fc18535ef60b43603130f82832a2b6dbbe6b04b/languages/portuguese/embeddings/rafael.safetensors",
        6_244_152, "5aadaa0adf8d4c095f8c90cd2ece0006bbd5c66325ed01af9f955ddc8a2b5236", Kind::File("voice-pt/rafael.safetensors")),
    part("recordings-pt", "https://raw.githubusercontent.com/LoZazaMastro/Aster/f782dbd54d5b8654759aec69cab82c3cbf2e1664/voices/pt.zip",
        21_101_441, "a2b9ef21553107f1edf68371a7afb5ec6821ebedb8c1c8309bc356b3716e7d99", Kind::File("recordings/pt.zip")),
];

const THINKING: &[Part] = &[
    part("mind-engine", "https://github.com/ggml-org/llama.cpp/releases/download/b13802/llama-b13802-bin-win-cpu-x64.zip",
        27_821_196, "55e3a2d2c357e6b5d44a55c1490e60f8792fc4b31145e370f10ee487d3410a41", Kind::Zip("mind-engine", &["llama-server", "llama", "ggml", "mtmd", "libomp", "LICENSE"])),
    part("mind", "https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/f6d5376be1edb4d416d56da11e5397a961aca8ae/Qwen3.5-2B-Q4_K_M.gguf",
        1_280_835_840, "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223", Kind::File("mind/model.gguf")),
];

/// What can be asked for by itself: a language, or the answers to everything else.
const PACKS: &[(&str, &[&[Part]])] = &[("it", &[EARS, ITALIAN]), ("en", &[EARS, LIGHT, ENGLISH]), ("fr", &[EARS, LIGHT, FRENCH]), ("de", &[EARS, LIGHT, GERMAN]),
    ("es", &[EARS, LIGHT, SPANISH]), ("pt", &[EARS, LIGHT, PORTUGUESE]), ("ai", &[THINKING])];

fn parts(pack: &str) -> Option<impl Iterator<Item = &'static Part>> {
    PACKS.iter().find(|(id, _)| *id == pack).map(|(_, groups)| groups.iter().copied().flatten())
}

pub(super) fn folder() -> PathBuf { crate::paths::get().tools().join("assistant") }

/// What each part left here: enough to know it is whole without reading a gigabyte again.
#[derive(Clone, Default, Deserialize, Serialize)]
struct Installed(BTreeMap<String, Done>);
#[derive(Clone, Deserialize, Serialize)]
struct Done { sha256: String, files: Vec<(String, u64)> }

impl Installed {
    fn read(folder: &Path) -> Self {
        std::fs::read(folder.join("installed.json")).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
    }

    fn write(&self, folder: &Path) -> std::io::Result<()> {
        let pending = folder.join("installed.json.tmp");
        let mut file = std::fs::File::create(&pending)?;
        file.write_all(&serde_json::to_vec(self)?)?;
        // On the disk before it takes the old one's place: without it, a power cut would mean downloading everything again.
        file.sync_all()?;
        drop(file);
        std::fs::rename(pending, folder.join("installed.json"))
    }

    fn has(&self, folder: &Path, part: &Part) -> bool {
        self.0.get(part.id).is_some_and(|done| done.sha256 == part.source.sha256 && !done.files.is_empty()
            && done.files.iter().all(|(name, bytes)| std::fs::metadata(folder.join(name)).is_ok_and(|file| file.is_file() && file.len() == *bytes)))
    }
}

/// Whether everything of a pack is here.
pub(super) fn ready(pack: &str) -> bool {
    let (folder, installed) = (folder(), Installed::read(&folder()));
    parts(pack).is_some_and(|mut parts| parts.all(|part| installed.has(&folder, part)))
}

#[derive(Clone, Default, Serialize)]
struct Progress { pack: String, received: u64, total: u64, error: Option<&'static str> }

struct Work { now: Option<Progress>, running: bool }
static WORK: Mutex<Work> = Mutex::new(Work { now: None, running: false });
static STOP: AtomicBool = AtomicBool::new(false);

fn work() -> std::sync::MutexGuard<'static, Work> { WORK.lock().unwrap_or_else(|e| e.into_inner()) }

#[derive(Serialize)]
pub struct Pack { id: &'static str, ready: bool, bytes: u64, left: u64 }
#[derive(Serialize)]
pub struct Files {
    packs: Vec<Pack>, download: Option<Progress>, running: bool,
    /// The keyboard's shortcut: 0 none, 1 Ctrl + Alt + A, 2 with Shift too.
    keys: u8,
}

fn files() -> Files {
    let (folder, installed) = (folder(), Installed::read(&folder()));
    let packs = PACKS.iter().map(|(id, groups)| {
        let (mut bytes, mut left) = (0, 0);
        for part in groups.iter().copied().flatten() {
            bytes += part.source.bytes;
            if !installed.has(&folder, part) { left += part.source.bytes; }
        }
        Pack { id, ready: left == 0, bytes, left }
    }).collect();
    let work = work();
    Files { packs, download: work.now.clone(), running: work.running, keys: crate::guide::assistant_keys() }
}

#[tauri::command]
pub async fn assistant_files() -> Files {
    if !crate::eternal::aster_guards::ASTER_VOICE_ASSISTANT { return Files { packs: vec![], download: None, running: false, keys: 0 }; } // Core 4.1.0
    tokio::task::spawn_blocking(files).await.unwrap_or(Files { packs: vec![], download: None, running: false, keys: 0 })
}

/// Reads a tar and gives each plain file to `each`.
fn plain_files(archive: &Path, mut each: impl FnMut(&str, &mut dyn Read) -> std::io::Result<()>) -> std::io::Result<()> {
    let mut archive = tar::Archive::new(std::fs::File::open(archive)?);
    for entry in archive.entries()? {
        let mut entry = entry?;
        if !entry.header().entry_type().is_file() { continue; }
        let name = entry.path()?.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
        each(&name, &mut entry)?;
    }
    Ok(())
}

/// Puts what a part has inside in its place and says what it left there.
fn unpack(root: &Path, part: &Part, downloaded: &Path) -> Result<Vec<(String, u64)>, String> {
    let text = |error: std::io::Error| error.to_string();
    let mut left: Vec<(String, u64)> = vec![];
    // Only the last name of a member is used, so nothing can end outside its folder.
    let mut keep = |to: &str, wanted: &[&str], name: &str, from: &mut dyn Read| -> std::io::Result<()> {
        if name.contains(['/', '\\', ':']) || !wanted.iter().any(|start| name.starts_with(start)) || left.iter().any(|(known, _)| known.ends_with(&format!("/{name}"))) { return Ok(()); }
        std::fs::create_dir_all(root.join(to))?;
        let pending = root.join(to).join(format!("{name}.new"));
        let mut file = std::fs::File::create(&pending)?;
        let bytes = std::io::copy(from, &mut file)?;
        file.sync_all()?;
        drop(file);
        std::fs::rename(&pending, root.join(to).join(name))?;
        left.push((format!("{to}/{name}"), bytes));
        Ok(())
    };
    match part.kind {
        Kind::File(name) => {
            let target = root.join(name);
            if let Some(parent) = target.parent() { std::fs::create_dir_all(parent).map_err(text)?; }
            std::fs::rename(downloaded, &target).map_err(text)?;
            return Ok(vec![(name.to_owned(), part.source.bytes)]);
        }
        Kind::Zip(to, wanted) => {
            let mut zip = zip::ZipArchive::new(std::fs::File::open(downloaded).map_err(text)?).map_err(|error| error.to_string())?;
            for at in 0..zip.len() {
                let mut file = zip.by_index(at).map_err(|error| error.to_string())?;
                if !file.is_file() { continue; }
                let name = file.name().map_err(|error| error.to_string())?.rsplit(['/', '\\']).next().unwrap_or_default().to_owned();
                keep(to, wanted, &name, &mut file).map_err(text)?;
            }
        }
        Kind::TarBz2(to, wanted) => {
            // The outer layer is Aster's own 7-Zip's work.
            let stage = root.join(".unpacking");
            crate::emulators::emulation_textures::unpack_with_seven_zip(downloaded, &stage, &STOP).map_err(str::to_owned)?;
            let inner = std::fs::read_dir(&stage).map_err(text)?.flatten().map(|entry| entry.path()).next().ok_or("empty archive")?;
            let done = plain_files(&inner, |name, from| keep(to, wanted, name, from)).map_err(text);
            let _ = std::fs::remove_dir_all(&stage);
            done?;
        }
    }
    let _ = std::fs::remove_file(downloaded);
    if left.len() < match part.kind { Kind::TarBz2(_, wanted) => wanted.len(), _ => 1 } { return Err("something is missing in the archive".into()); }
    Ok(left)
}

fn whole(path: &Path, sha256: &str) -> bool {
    use sha2::{Digest, Sha256};
    let mut sum = Sha256::new();
    std::fs::File::open(path).and_then(|mut file| std::io::copy(&mut file, &mut sum)).is_ok() && format!("{:x}", sum.finalize()) == sha256
}

async fn install(app: &AppHandle, pack: &str) -> Result<bool, &'static str> {
    let root = folder();
    let failed = |what: &str, why: &dyn std::fmt::Display| { crate::log::warn(&format!("assistant files: {what}: {why}")); FAILED };
    tokio::fs::create_dir_all(&root).await.map_err(|error| failed("folder", &error))?;
    let mut installed = Installed::read(&root);
    let missing: Vec<&'static Part> = parts(pack).ok_or(FAILED)?.filter(|part| !installed.has(&root, part)).collect();
    let total: u64 = missing.iter().map(|part| part.source.bytes).sum();
    let pending = |part: &Part| root.join(format!(".{}-{}.download", part.id, &part.source.sha256[..12]));
    let here: u64 = missing.iter().filter_map(|part| std::fs::metadata(pending(part)).ok()).map(|file| file.len()).sum();
    // The archives are open beside their copy for a moment.
    if crate::store_game_operations::free_bytes(&root).is_some_and(|free| free < total.saturating_sub(here) + 300 * 1024 * 1024) { return Err(NO_ROOM); }
    // Half of an older version's file, that nobody will finish.
    for (name, path) in std::fs::read_dir(&root).into_iter().flatten().flatten().map(|entry| (entry.file_name().to_string_lossy().into_owned(), entry.path())) {
        if name.starts_with('.') && name.ends_with(".download") && !PACKS.iter().flat_map(|(_, groups)| groups.iter().copied().flatten()).any(|part| pending(part) == path) { let _ = std::fs::remove_file(path); }
    }
    let mut before = 0;
    for part in missing {
        // The record was lost but the file is here and whole: nothing to download again.
        if let Kind::File(name) = part.kind {
            let at = root.join(name);
            if std::fs::metadata(&at).is_ok_and(|file| file.len() == part.source.bytes)
                && tokio::task::spawn_blocking(move || whole(&at, part.source.sha256)).await.unwrap_or(false) {
                installed.0.insert(part.id.to_owned(), Done { sha256: part.source.sha256.to_owned(), files: vec![(name.to_owned(), part.source.bytes)] });
                installed.write(&root).map_err(|error| failed("record", &error))?;
                before += part.source.bytes;
                continue;
            }
        }
        let path = pending(part);
        let tell = |_: &str, received: u64| {
            let now = Progress { pack: pack.to_owned(), received: before + received, total, error: None };
            work().now = Some(now.clone());
            let _ = app.emit_to("main", EVENT, now);
        };
        let Some(file) = download_resumable(part.id, &part.source, &path, Some(&STOP), tell).await.map_err(|error| failed(part.id, &error))? else { return Ok(false) };
        drop(file);
        let (to, from) = (root.clone(), path);
        let done = tokio::task::spawn_blocking(move || unpack(&to, part, &from)).await.map_err(|error| failed(part.id, &error))?.map_err(|error| failed(part.id, &error))?;
        let old = installed.0.insert(part.id.to_owned(), Done { sha256: part.source.sha256.to_owned(), files: done });
        installed.write(&root).map_err(|error| failed("record", &error))?;
        // What the version before had and this one has not.
        for (name, _) in old.map(|done| done.files).unwrap_or_default() {
            if !installed.0.values().any(|done| done.files.iter().any(|(kept, _)| *kept == name)) { let _ = std::fs::remove_file(root.join(name)); }
        }
        // Sentences already said by the voice before.
        if part.id.starts_with("voice") { let _ = std::fs::remove_dir_all(root.join("said")); }
        before += part.source.bytes;
        if STOP.load(Ordering::Acquire) { return Ok(false); }
    }
    Ok(true)
}

/// Downloads what is missing of a pack. Answers when it is over: true when it is all here, false when it was stopped.
#[tauri::command]
pub async fn assistant_download(app: AppHandle, webview: Webview, pack: String) -> Result<bool, &'static str> {
    if !crate::eternal::aster_guards::ASTER_VOICE_ASSISTANT { return Err(FAILED); } // Core 4.1.0
    if webview.label() != "main" || parts(&pack).is_none() { return Err(FAILED); }
    {
        let mut work = work();
        if work.running { return Err("Another download is in progress."); }
        STOP.store(false, Ordering::Release);
        *work = Work { now: Some(Progress { pack: pack.clone(), ..Progress::default() }), running: true };
    }
    crate::log::info(&format!("assistant files: {pack} asked for"));
    let result = install(&app, &pack).await;
    {
        let mut work = work();
        work.running = false;
        work.now = result.as_ref().err().map(|error| Progress { pack: pack.clone(), error: Some(*error), ..Progress::default() });
    }
    crate::log::info(&format!("assistant files: {pack} {}", match &result { Ok(true) => "ready", Ok(false) => "stopped", Err(_) => "failed" }));
    result
}

#[tauri::command]
pub fn assistant_download_stop() { STOP.store(true, Ordering::Release); }

/// Takes a pack away, but for what another one needs. Nothing of it can be in use: the helper is closed first.
#[tauri::command]
pub async fn assistant_remove(app: AppHandle, webview: Webview, pack: String) -> Result<(), &'static str> {
    if webview.label() != "main" || parts(&pack).is_none() || work().running { return Err(FAILED); }
    super::close(&app);
    tokio::task::spawn_blocking(move || {
        let root = folder();
        let mut installed = Installed::read(&root);
        let needed: Vec<&str> = PACKS.iter().filter(|(id, _)| *id != pack && ready(id)).flat_map(|(_, groups)| groups.iter().copied().flatten()).map(|part| part.id).collect();
        for part in parts(&pack).into_iter().flatten().filter(|part| !needed.contains(&part.id)) {
            let _ = std::fs::remove_file(root.join(format!(".{}-{}.download", part.id, &part.source.sha256[..12])));
            for (name, _) in installed.0.remove(part.id).map(|done| done.files).unwrap_or_default() {
                // The helper has just been told to leave: Windows lets go of its files a moment later.
                for _ in 0..20 {
                    match std::fs::remove_file(root.join(&name)) {
                        Err(error) if error.kind() != std::io::ErrorKind::NotFound => std::thread::sleep(std::time::Duration::from_millis(150)),
                        _ => break,
                    }
                }
                if let Some(parent) = root.join(&name).parent() { let _ = std::fs::remove_dir(parent); }
            }
        }
        // The sentences it has already said, with the names of this library.
        if pack != "ai" { let _ = std::fs::remove_dir_all(root.join("said")); }
        installed.write(&root).map_err(|_| FAILED)
    }).await.map_err(|_| FAILED)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_part_is_an_exact_file_with_a_place_of_its_own() {
        let all: Vec<(&str, &Part)> = PACKS.iter().flat_map(|(pack, groups)| groups.iter().copied().flatten().map(|part| (*pack, part))).collect();
        for (at, (pack, part)) in all.iter().enumerate() {
            assert!(part.source.url.starts_with("https://") && part.source.bytes > 0);
            assert!(part.source.sha256.len() == 64 && part.source.sha256.bytes().all(|byte| byte.is_ascii_hexdigit()));
            // Two languages share the ears, which are downloaded once.
            assert!(all[..at].iter().all(|(other, one)| one.id != part.id || other != pack && one.source.sha256 == part.source.sha256));
        }
    }
}
