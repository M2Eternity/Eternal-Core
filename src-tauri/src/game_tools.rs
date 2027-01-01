// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! «Runtime components» (Settings > System): what games expect to find in Windows and do not always bring along, such as
//! Visual C++, the old parts of DirectX, .NET, XNA, PhysX, OpenAL and DirectPlay. Aster looks for what is missing,
//! downloads only that from its makers and installs it without windows of its own.
//!
//! The person answers Windows' prompt once, at the start: an elevated copy of Aster then downloads and installs by
//! itself. Every file is pinned by its SHA-256 and kept in a folder only administrators can change.

use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter};

const INSTALL_ERROR: &str = "The runtime components could not be installed";
const DECLINED: &str = "Windows did not get permission to install the runtime components";
const BUSY_ERROR: &str = "The runtime components are already being installed";

/// How a package is run. `{dir}` stands for the folder it was downloaded to.
#[derive(Clone, Copy)]
enum Run {
    /// The program itself, with these arguments.
    Program(&'static str),
    /// Windows Installer.
    Msi,
    /// A self-extracting archive, and the setup inside it.
    Unpacked { setup: &'static str, arguments: &'static str },
    /// The program inside a zip.
    Zipped { program: &'static str, arguments: &'static str },
    /// A part of Windows that is turned on, nothing to download.
    Feature(&'static str),
}

/// How Aster sees that a package is there.
#[derive(Clone, Copy)]
enum Sign {
    /// Installed under this product code. `true`: a 64-bit package.
    Product(&'static str, bool),
    /// These libraries, in the 64-bit or in the 32-bit folder of Windows.
    Libraries(&'static [&'static str], bool),
    /// Visual C++ 2015 and later, at least this version.
    Modern(&'static str, u32, u32),
    /// The desktop part of this .NET.
    DotNet(&'static str),
    DirectX,
    DirectPlay,
    OpenAl,
    Xna,
    PhysX,
}

struct Package {
    /// What the person reads. The 32 and 64-bit packages of one product share it.
    name: &'static str,
    id: &'static str,
    url: &'static str,
    size: u64,
    sha256: &'static str,
    run: Run,
    sign: Sign,
}

const QUIET: Run = Run::Program("/install /quiet /norestart");

/// In the order they are installed. Pinned in December 2026.
const PACKAGES: &[Package] = &[
    Package { name: "Visual C++ 2005", id: "vc2005-x86", size: 2_710_520,
        url: "https://download.microsoft.com/download/8/B/4/8B42259F-5D70-43F4-AC2E-4B208FD8D66A/vcredist_x86.EXE",
        sha256: "8648c5fc29c44b9112fe52f9a33f80e7fc42d10f3b5b42b2121542a13e44adfd",
        run: Run::Program(r#"/Q /C:"msiexec /i ""vcredist.msi"" /quiet /norestart""#),
        sign: Sign::Product("{710f4c1c-cc18-4c49-8cbf-51240c89a1a2}", false) },
    Package { name: "Visual C++ 2005", id: "vc2005-x64", size: 3_179_000,
        url: "https://download.microsoft.com/download/8/B/4/8B42259F-5D70-43F4-AC2E-4B208FD8D66A/vcredist_x64.EXE",
        sha256: "4487570bd86e2e1aac29db2a1d0a91eb63361fcaac570808eb327cd4e0e2240d",
        run: Run::Program(r#"/Q /C:"msiexec /i ""vcredist.msi"" /quiet /norestart""#),
        sign: Sign::Product("{ad8a2fa1-06e7-4b0d-927d-6e54b3d31028}", true) },
    Package { name: "Visual C++ 2008", id: "vc2008-x86", size: 4_483_040,
        url: "https://download.microsoft.com/download/5/D/8/5D8C65CB-C849-4025-8E95-C3966CAFD8AE/vcredist_x86.exe",
        sha256: "8742bcbf24ef328a72d2a27b693cc7071e38d3bb4b9b44dec42aa3d2c8d61d92",
        run: Run::Program("/qn /norestart"), sign: Sign::Product("{9BE518E6-ECC6-35A9-88E4-87755C07200F}", false) },
    Package { name: "Visual C++ 2008", id: "vc2008-x64", size: 5_211_080,
        url: "https://download.microsoft.com/download/5/D/8/5D8C65CB-C849-4025-8E95-C3966CAFD8AE/vcredist_x64.exe",
        sha256: "c5e273a4a16ab4d5471e91c7477719a2f45ddadb76c7f98a38fa5074a6838654",
        run: Run::Program("/qn /norestart"), sign: Sign::Product("{5FCE6D76-F5DC-37AB-B2B8-22AB8CEDB1D4}", true) },
    Package { name: "Visual C++ 2010", id: "vc2010-x86", size: 8_993_744,
        url: "https://download.microsoft.com/download/1/6/5/165255E7-1014-4D0A-B094-B6A430A6BFFC/vcredist_x86.exe",
        sha256: "99dce3c841cc6028560830f7866c9ce2928c98cf3256892ef8e6cf755147b0d8",
        run: Run::Program("/quiet /norestart"), sign: Sign::Libraries(&["msvcr100.dll", "msvcp100.dll"], false) },
    Package { name: "Visual C++ 2010", id: "vc2010-x64", size: 10_277_328,
        url: "https://download.microsoft.com/download/1/6/5/165255E7-1014-4D0A-B094-B6A430A6BFFC/vcredist_x64.exe",
        sha256: "f3b7a76d84d23f91957aa18456a14b4e90609e4ce8194c5653384ed38dada6f3",
        run: Run::Program("/quiet /norestart"), sign: Sign::Libraries(&["msvcr100.dll", "msvcp100.dll"], true) },
    Package { name: "Visual C++ 2012", id: "vc2012-x86", size: 6_554_576,
        url: "https://download.microsoft.com/download/1/6/B/16B06F60-3B20-4FF2-B699-5E9B7962F9AE/VSU_4/vcredist_x86.exe",
        sha256: "b924ad8062eaf4e70437c8be50fa612162795ff0839479546ce907ffa8d6e386",
        run: QUIET, sign: Sign::Libraries(&["msvcr110.dll", "msvcp110.dll"], false) },
    Package { name: "Visual C++ 2012", id: "vc2012-x64", size: 7_186_992,
        url: "https://download.microsoft.com/download/1/6/B/16B06F60-3B20-4FF2-B699-5E9B7962F9AE/VSU_4/vcredist_x64.exe",
        sha256: "681be3e5ba9fd3da02c09d7e565adfa078640ed66a0d58583efad2c1e3cc4064",
        run: QUIET, sign: Sign::Libraries(&["msvcr110.dll", "msvcp110.dll"], true) },
    Package { name: "Visual C++ 2013", id: "vc2013-x86", size: 6_510_136,
        url: "https://download.visualstudio.microsoft.com/download/pr/10912113/5da66ddebb0ad32ebd4b922fd82e8e25/vcredist_x86.exe",
        sha256: "53b605d1100ab0a88b867447bbf9274b5938125024ba01f5105a9e178a3dcdbd",
        run: QUIET, sign: Sign::Libraries(&["msvcr120.dll", "msvcp120.dll"], false) },
    Package { name: "Visual C++ 2013", id: "vc2013-x64", size: 7_200_744,
        url: "https://download.visualstudio.microsoft.com/download/pr/10912041/cee5d6bca2ddbcd039da727bf4acb48a/vcredist_x64.exe",
        sha256: "a4bba7701e355ae29c403431f871a537897c363e215cafe706615e270984f17c",
        run: QUIET, sign: Sign::Libraries(&["msvcr120.dll", "msvcp120.dll"], true) },
    Package { name: "Visual C++ 2015-2026", id: "vc14-x86", size: 6_919_464,
        url: "https://download.visualstudio.microsoft.com/download/pr/78d061c5-9ef3-42ab-98ed-3309d1095dc4/7B0117E6E20E9E349029C000A8A2715A52CF37C15B6BB697B2908E8BC7066CDF/VC_redist.x86.exe",
        sha256: "7b0117e6e20e9e349029c000a8a2715a52cf37c15b6bb697b2908e8bc7066cdf",
        run: QUIET, sign: Sign::Modern("x86", 14, 52) },
    Package { name: "Visual C++ 2015-2026", id: "vc14-x64", size: 18_863_624,
        url: "https://download.visualstudio.microsoft.com/download/pr/78d061c5-9ef3-42ab-98ed-3309d1095dc4/9C02C9ED120F671B900E6B9471D890E3B2414117A7E53F4AE2E855466FA2B7C9/VC_redist.x64.exe",
        sha256: "9c02c9ed120f671b900e6b9471d890e3b2414117a7e53f4ae2e855466fa2b7c9",
        run: QUIET, sign: Sign::Modern("x64", 14, 52) },
    // The parts of DirectX 9, 10 and 11 that Windows does not carry. DirectX 12 comes with Windows itself.
    Package { name: "DirectX", id: "directx", size: 100_275_120,
        url: "https://download.microsoft.com/download/8/4/A/84A35BF1-DAFE-4AE8-82AF-AD2AE20B6B14/directx_Jun2010_redist.exe",
        sha256: "053f76dcbb28802e23341b6a787e3b0791c0fa5c8d4d011b1044172dbf89c73b",
        run: Run::Unpacked { setup: "DXSETUP.exe", arguments: "/silent" }, sign: Sign::DirectX },
    Package { name: ".NET 8", id: "dotnet-8", size: 58_431_296,
        url: "https://download.microsoft.com/download/f5126c7f-c450-4883-a6ac-db5a8625bd16/3a6bc153-80ae-4859-80d1-3f251d2485e0/windowsdesktop-runtime-8.0.34-win-x64.exe",
        sha256: "37aa8a02acc1973ddd7e3de993a02007ccef26b48fa35b09d087fa8ab4602795",
        run: QUIET, sign: Sign::DotNet("8.") },
    Package { name: ".NET 9", id: "dotnet-9", size: 60_732_976,
        url: "https://download.microsoft.com/download/257e5b34-a28e-4b26-90a7-b20332ca8015/caddd012-8bc6-4f3e-b17c-3b6d3c4c895a/windowsdesktop-runtime-9.0.23-win-x64.exe",
        sha256: "eefb60bd0f3fb33c0787074cebc0467ffba32bcb01088613121649fc3bdb4a27",
        run: QUIET, sign: Sign::DotNet("9.") },
    Package { name: ".NET 10", id: "dotnet-10", size: 60_025_416,
        url: "https://download.microsoft.com/download/91e2a7be-db21-4df0-be3e-56aa8b96af02/5fe82fec-2fb4-4a85-871a-859550d33f4c/windowsdesktop-runtime-10.0.16-win-x64.exe",
        sha256: "cb64d47d25e65b95d9a33acacabc8742bf432db2cc687e0642765566fc3a3fd3",
        run: QUIET, sign: Sign::DotNet("10.") },
    Package { name: "XNA", id: "xna", size: 7_059_456,
        url: "https://download.microsoft.com/download/5/3/A/53A804C8-EC78-43CD-A0F0-2FB4D45603D3/xnafx40_redist.msi",
        sha256: "2b03c130c4bb5f106b9619bea8150201f7e982709cfe9a0cc8bde75ff0a83b27",
        run: Run::Msi, sign: Sign::Xna },
    Package { name: "PhysX", id: "physx", size: 34_979_112,
        url: "https://us.download.nvidia.com/Windows/9.26.0703/PhysX_9.26.0703_SystemSoftware.exe",
        sha256: "84b606d047b350b050b55e10993039c9fb0d3f8a2d01d3519872e80c1da109f8",
        run: Run::Program("/s"), sign: Sign::PhysX },
    Package { name: "OpenAL", id: "openal", size: 590_434,
        url: "https://openal.org/downloads/oalinst.zip",
        sha256: "d165bcb7628fd950d14847585468cc11943b2a1da92a59a839d397c68f9d4b06",
        run: Run::Zipped { program: "oalinst.exe", arguments: "/s" }, sign: Sign::OpenAl },
    Package { name: "DirectPlay", id: "directplay", size: 0, url: "", sha256: "",
        run: Run::Feature("DirectPlay"), sign: Sign::DirectPlay },
];

/// The numbered libraries of the June 2010 package, the last one published.
fn directx_libraries() -> Vec<String> {
    let mut all = vec!["d3dx10.dll".to_owned()];
    let mut numbered = |name: &str, numbers: std::ops::RangeInclusive<u32>| all.extend(numbers.map(|number| format!("{name}_{number}.dll")));
    numbered("d3dx9", 24..=43);
    numbered("d3dx10", 33..=43);
    numbered("d3dx11", 42..=43);
    numbered("d3dcompiler", 33..=43);
    numbered("d3dcsx", 42..=43);
    numbered("xinput1", 1..=3);
    numbered("x3daudio1", 0..=7);
    numbered("xactengine2", 0..=10);
    numbered("xactengine3", 0..=7);
    numbered("xapofx1", 0..=5);
    numbered("xaudio2", 0..=7);
    all
}

/// "14.52" out of what the installer leaves in the registry, against the one a package needs.
fn new_enough(major: u32, minor: u32, wanted: (u32, u32)) -> bool { (major, minor) >= wanted }

fn sha256(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(bytes).iter().map(|byte| format!("{byte:02x}")).collect()
}

/// Every name once, in the order of the list.
fn names<'a>(packages: impl Iterator<Item = &'a Package>) -> Vec<&'static str> {
    let mut names: Vec<&'static str> = Vec::new();
    for package in packages { if !names.contains(&package.name) { names.push(package.name); } }
    names
}

#[derive(Serialize, Default, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GameTools {
    /// False on a PC these packages are not made for: the row is not shown.
    supported: bool,
    /// What games may look for and not find.
    missing: Vec<&'static str>,
    /// How much there is to download for it.
    bytes: u64,
    /// Installed since Aster was opened, and complete only after Windows restarts.
    restart: bool,
    /// Being installed now, also by an elevated copy that outlived the Aster it came from.
    installing: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Progress {
    /// "consent", "download" or "install".
    phase: &'static str,
    name: &'static str,
    /// Which one of how many is being installed.
    index: u32,
    count: u32,
    received: u64,
    size: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameToolsOutcome {
    installed: u32,
    failed: Vec<&'static str>,
    restart_required: bool,
    canceled: bool,
}

/// Core 4.1.0: one package as Core's page reads it (eternal/win_parts.rs).
pub(crate) struct CorePart { pub id: &'static str, pub size: u64, pub there: bool, pub waits: bool, pub older: bool }
pub(crate) fn core_parts() -> Vec<CorePart> { #[cfg(windows)] { native::core_parts() } #[cfg(not(windows))] { Vec::new() } }

static INSTALLING: AtomicBool = AtomicBool::new(false);
static CANCEL: AtomicBool = AtomicBool::new(false);

#[tauri::command]
pub async fn game_tools_status() -> GameTools {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(native::status).await.unwrap_or_default();
    #[cfg(not(windows))]
    GameTools::default()
}

/// Stops after the package being downloaded or installed; what is already in stays.
#[tauri::command]
pub fn game_tools_cancel() { CANCEL.store(true, Ordering::Release); }

#[tauri::command]
pub async fn game_tools_install(app: AppHandle) -> Result<GameToolsOutcome, String> {
    if INSTALLING.swap(true, Ordering::AcqRel) { return Err(BUSY_ERROR.into()); }
    struct Done;
    impl Drop for Done { fn drop(&mut self) { INSTALLING.store(false, Ordering::Release); } }
    let _done = Done;
    CANCEL.store(false, Ordering::Release);
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(move || native::start(&|progress| { let _ = app.emit("game-tools-progress", progress); }))
        .await.map_err(|_| INSTALL_ERROR.to_owned())?;
    #[cfg(not(windows))]
    {
        let _ = app;
        Err(INSTALL_ERROR.into())
    }
}

/// `aster.exe --install-game-tools <board> <packages>`, elevated: downloads, checks and installs each of them.
pub fn install_from_command_line() {
    #[cfg(windows)]
    {
        let arguments: Vec<String> = std::env::args().skip(2).collect();
        if let [board, packages] = arguments.as_slice() { native::install(board, packages); }
    }
}

#[cfg(windows)]
mod native {
    use super::*;
    use std::os::windows::{ffi::OsStrExt, process::CommandExt};
    use std::path::{Path, PathBuf};
    use std::process::Command;
    use std::sync::{atomic::{AtomicU32, AtomicU64}, Mutex};
    use std::time::{Duration, Instant};
    use winreg::{enums::{HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY}, RegKey};

    /// Finished by this Aster and waiting for a restart: Windows does not show them as there yet.
    static WAITING: Mutex<Vec<&'static str>> = Mutex::new(Vec::new());
    static LAST: Mutex<Option<GameTools>> = Mutex::new(None);

    use crate::install_trust::windows_folder;
    /// Aster is a 64-bit program: Windows shows it both folders under their own names.
    fn system(x64: bool) -> PathBuf { windows_folder().join(if x64 { "System32" } else { "SysWOW64" }) }

    fn key(path: &str, x64: bool) -> Option<RegKey> {
        RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey_with_flags(path, KEY_READ | if x64 { KEY_WOW64_64KEY } else { KEY_WOW64_32KEY }).ok()
    }

    fn present(sign: Sign) -> bool {
        match sign {
            Sign::Product(code, x64) => key(&format!(r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{code}"), x64).is_some(),
            Sign::Libraries(names, x64) => names.iter().all(|name| system(x64).join(name).is_file()),
            Sign::Modern(kind, major, minor) => system(kind == "x64").join("vcruntime140.dll").is_file()
                && system(kind == "x64").join("msvcp140.dll").is_file()
                && [true, false].into_iter().filter_map(|x64| key(&format!(r"SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\{kind}"), x64))
                    .any(|key| key.get_value::<u32, _>("Installed").unwrap_or(0) == 1
                        && new_enough(key.get_value("Major").unwrap_or(0), key.get_value("Minor").unwrap_or(0), (major, minor))),
            Sign::DotNet(version) => std::env::var_os("ProgramFiles").map(PathBuf::from)
                .and_then(|programs| std::fs::read_dir(programs.join(r"dotnet\shared\Microsoft.WindowsDesktop.App")).ok())
                .is_some_and(|mut there| there.any(|entry| entry.is_ok_and(|entry| entry.file_name().to_string_lossy().starts_with(version)))),
            Sign::DirectX => {
                let libraries = directx_libraries();
                [true, false].into_iter().all(|x64| { let folder = system(x64); libraries.iter().all(|name| folder.join(name).is_file()) })
            }
            // While it is off, Windows 11 keeps a placeholder of ten kilobytes in its place.
            Sign::DirectPlay => std::fs::metadata(system(false).join("dplayx.dll")).is_ok_and(|file| file.len() > 64 * 1024),
            Sign::OpenAl => [true, false].into_iter().all(|x64| system(x64).join("OpenAL32.dll").is_file()),
            Sign::Xna => key(r"SOFTWARE\Microsoft\XNA\Framework\v4.0", false).is_some_and(|key| key.get_value::<u32, _>("Installed").unwrap_or(0) == 1)
                || windows_folder().join(r"Microsoft.NET\assembly\GAC_32\Microsoft.Xna.Framework").is_dir(),
            Sign::PhysX => std::env::var_os("ProgramFiles(x86)")
                .is_some_and(|programs| PathBuf::from(programs).join(r"NVIDIA Corporation\PhysX\Engine").is_dir()),
        }
    }

    /// 64-bit Windows 10 or later on an Intel or AMD processor, the only one all of these packages are made for.
    fn supported() -> bool {
        use windows_sys::Win32::System::SystemInformation::{GetNativeSystemInfo, SYSTEM_INFO};
        let mut system: SYSTEM_INFO = unsafe { std::mem::zeroed() };
        unsafe { GetNativeSystemInfo(&mut system) };
        // 9: x64.
        (unsafe { system.Anonymous.Anonymous.wProcessorArchitecture }) == 9
    }

    fn missing() -> Vec<&'static Package> {
        PACKAGES.iter().filter(|package| !present(package.sign)).collect()
    }

    pub(super) fn status() -> GameTools {
        if !supported() { return GameTools::default(); }
        let waiting = WAITING.lock().unwrap_or_else(|error| error.into_inner()).clone();
        let (later, missing): (Vec<_>, Vec<_>) = missing().into_iter().partition(|package| waiting.contains(&package.id));
        let now = GameTools { supported: true, bytes: missing.iter().map(|package| package.size).sum(), restart: !later.is_empty(), missing: names(missing.iter().copied()),
            installing: INSTALLING.load(Ordering::Acquire) || Turn::taken() };
        let mut last = LAST.lock().unwrap_or_else(|error| error.into_inner());
        if last.as_ref() != Some(&now) {
            crate::log::info(&format!("runtime components: missing {}", if missing.is_empty() { "nothing".to_owned() }
                else { missing.iter().map(|package| package.id).collect::<Vec<_>>().join(", ") }));
        }
        *last = Some(now.clone());
        now
    }

    /// Core 4.1.0 (drawing 120): the list for Settings > System > Windows parts (eternal/win_parts.rs).
    pub(super) fn core_parts() -> Vec<CorePart> {
        if !supported() { return Vec::new(); }
        let waiting = WAITING.lock().unwrap_or_else(|error| error.into_inner()).clone();
        PACKAGES.iter().map(|package| CorePart { id: package.id, size: package.size, there: present(package.sign), waits: waiting.contains(&package.id),
            older: matches!(package.sign, Sign::Modern(kind, ..) if system(kind == "x64").join("vcruntime140.dll").is_file()) }).collect()
    }

    // ---- What the two copies of Aster tell each other. It is memory, so nothing is left behind.

    const DOWNLOAD: u32 = 1;
    const INSTALL: u32 = 2;

    /// How each package ended.
    const OK: u32 = 1;
    const RESTART: u32 = 2;
    const NOT_DOWNLOADED: u32 = 3;
    const NOT_VERIFIED: u32 = 4;
    const FAILED: u32 = 5;
    const STUCK: u32 = 6;

    #[repr(C)]
    struct Board {
        cancel: AtomicU32, phase: AtomicU32, package: AtomicU32, index: AtomicU32, count: AtomicU32, done: AtomicU32,
        received: AtomicU64, size: AtomicU64,
        results: [AtomicU32; 64], codes: [AtomicU32; 64],
    }
    const _: () = assert!(PACKAGES.len() <= 64);

    struct Shared { mapping: usize, view: usize }
    impl Drop for Shared {
        fn drop(&mut self) {
            use windows_sys::Win32::{Foundation::CloseHandle, System::Memory::{UnmapViewOfFile, MEMORY_MAPPED_VIEW_ADDRESS}};
            unsafe {
                UnmapViewOfFile(MEMORY_MAPPED_VIEW_ADDRESS { Value: self.view as *mut _ });
                CloseHandle(self.mapping as _);
            }
        }
    }
    impl Shared {
        fn name(board: &str) -> Vec<u16> { wide(format!("Local\\Aster.GameTools.{board}").as_ref()) }
        /// For whoever made it and for administrators: the prompt may be answered with another account.
        fn new(board: &str) -> Option<Self> {
            use windows_sys::Win32::{Foundation::{GetLastError, ERROR_ALREADY_EXISTS, INVALID_HANDLE_VALUE}, Security::SECURITY_ATTRIBUTES,
                System::Memory::{CreateFileMappingW, PAGE_READWRITE}};
            let rights = crate::in_game::Rights::new("D:P(A;;GA;;;OW)(A;;GA;;;SY)(A;;GA;;;BA)")?;
            let given = SECURITY_ATTRIBUTES { nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32, lpSecurityDescriptor: rights.0, bInheritHandle: 0 };
            unsafe {
                let mapping = CreateFileMappingW(INVALID_HANDLE_VALUE, &given, PAGE_READWRITE, 0, std::mem::size_of::<Board>() as u32, Self::name(board).as_ptr());
                if mapping.is_null() { return None; }
                let taken = GetLastError() == ERROR_ALREADY_EXISTS;
                Self::view(mapping, taken)
            }
        }
        fn open(board: &str) -> Option<Self> {
            use windows_sys::Win32::System::Memory::{OpenFileMappingW, FILE_MAP_READ, FILE_MAP_WRITE};
            unsafe {
                let mapping = OpenFileMappingW(FILE_MAP_READ | FILE_MAP_WRITE, 0, Self::name(board).as_ptr());
                if mapping.is_null() { None } else { Self::view(mapping, false) }
            }
        }
        unsafe fn view(mapping: windows_sys::Win32::Foundation::HANDLE, refused: bool) -> Option<Self> {
            use windows_sys::Win32::{Foundation::CloseHandle, System::Memory::{MapViewOfFile, FILE_MAP_READ, FILE_MAP_WRITE}};
            let view = if refused { std::ptr::null_mut() }
                else { unsafe { MapViewOfFile(mapping, FILE_MAP_READ | FILE_MAP_WRITE, 0, 0, std::mem::size_of::<Board>()).Value } };
            if view.is_null() { unsafe { CloseHandle(mapping) }; return None; }
            Some(Self { mapping: mapping as usize, view: view as usize })
        }
        /// Zeroed by Windows, aligned to a page and all atomics: it is one from the first moment.
        fn board(&self) -> &Board { unsafe { &*(self.view as *const Board) } }
    }

    /// Held by the elevated copy for as long as it works: two never install side by side, even if Aster was closed
    /// and opened again meanwhile.
    struct Turn(usize);
    impl Turn {
        const NAME: *const u16 = windows_sys::w!("Global\\Aster.GameTools");
        fn take() -> Option<Self> {
            use windows_sys::Win32::{Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS}, System::Threading::CreateMutexW};
            unsafe {
                let turn = CreateMutexW(std::ptr::null(), 0, Self::NAME);
                if turn.is_null() { return None; }
                if GetLastError() == ERROR_ALREADY_EXISTS { CloseHandle(turn); return None; }
                Some(Self(turn as usize))
            }
        }
        /// One that belongs to an administrator may not be opened from here: being refused says it is there.
        fn taken() -> bool {
            use windows_sys::Win32::{Foundation::{CloseHandle, GetLastError, ERROR_ACCESS_DENIED}, System::Threading::{OpenMutexW, SYNCHRONIZATION_SYNCHRONIZE}};
            unsafe {
                let turn = OpenMutexW(SYNCHRONIZATION_SYNCHRONIZE, 0, Self::NAME);
                if turn.is_null() { return GetLastError() == ERROR_ACCESS_DENIED; }
                CloseHandle(turn);
                true
            }
        }
    }
    impl Drop for Turn {
        fn drop(&mut self) { unsafe { windows_sys::Win32::Foundation::CloseHandle(self.0 as _); } }
    }

    fn wide(text: &std::ffi::OsStr) -> Vec<u16> { text.encode_wide().chain([0]).collect() }

    fn random() -> Option<String> {
        let mut seed = [0u8; 8];
        getrandom::getrandom(&mut seed).ok()?;
        Some(seed.iter().map(|byte| format!("{byte:02x}")).collect())
    }

    // ---- The Aster the person is using.

    pub(super) fn start(tell: &dyn Fn(Progress)) -> Result<GameToolsOutcome, String> {
        use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_CANCELLED, WAIT_TIMEOUT};
        use windows_sys::Win32::System::Threading::WaitForSingleObject;
        use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
        if !supported() { return Err(INSTALL_ERROR.into()); }
        if Turn::taken() { return Err(BUSY_ERROR.into()); }
        let waiting = WAITING.lock().unwrap_or_else(|error| error.into_inner()).clone();
        let wanted: Vec<_> = missing().into_iter().filter(|package| !waiting.contains(&package.id) && crate::eternal::win_parts::asked_for(package.id)).collect(); // Core 4.1.0: the one he pressed for
        let nothing = GameToolsOutcome { installed: 0, failed: Vec::new(), restart_required: false, canceled: false };
        if wanted.is_empty() { return Ok(nothing); }
        let list = wanted.iter().map(|package| package.id).collect::<Vec<_>>().join(",");
        crate::log::info(&format!("runtime components: install requested: {list}"));
        let name = random().ok_or(INSTALL_ERROR)?;
        let shared = Shared::new(&name).ok_or(INSTALL_ERROR)?;
        let board = shared.board();
        tell(Progress { phase: "consent", name: "", index: 0, count: wanted.len() as u32, received: 0, size: 0 });

        let exe = std::env::current_exe().map_err(|_| INSTALL_ERROR)?;
        let (file, verb, arguments) = (wide(exe.as_os_str()), wide("runas".as_ref()), wide(format!("--install-game-tools {name} {list}").as_ref()));
        let process = unsafe {
            let mut info: SHELLEXECUTEINFOW = std::mem::zeroed();
            info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
            info.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC;
            info.lpVerb = verb.as_ptr();
            info.lpFile = file.as_ptr();
            info.lpParameters = arguments.as_ptr();
            if ShellExecuteExW(&mut info) == 0 {
                let declined = GetLastError() == ERROR_CANCELLED;
                crate::log::warn(&format!("runtime components: elevation {}, nothing was changed", if declined { "refused by the person" } else { "could not start" }));
                return Err(if declined { DECLINED } else { INSTALL_ERROR }.into());
            }
            if info.hProcess.is_null() { return Err(INSTALL_ERROR.into()); }
            info.hProcess
        };
        while unsafe { WaitForSingleObject(process, 250) } == WAIT_TIMEOUT {
            if CANCEL.load(Ordering::Acquire) { board.cancel.store(1, Ordering::Release); }
            let phase = match board.phase.load(Ordering::Acquire) { DOWNLOAD => "download", INSTALL => "install", _ => continue };
            tell(Progress { phase, name: PACKAGES.get(board.package.load(Ordering::Relaxed) as usize).map_or("", |package| package.name),
                index: board.index.load(Ordering::Relaxed), count: board.count.load(Ordering::Relaxed),
                received: board.received.load(Ordering::Relaxed), size: board.size.load(Ordering::Relaxed) });
        }
        unsafe { CloseHandle(process) };
        // Another session of Windows took the turn while this one was asking: nothing was tried, so nothing failed.
        if board.done.load(Ordering::Acquire) == 0 && Turn::taken() { return Err(BUSY_ERROR.into()); }

        let mut outcome = nothing;
        let mut failed = Vec::new();
        for (at, package) in PACKAGES.iter().enumerate().filter(|(_, package)| wanted.iter().any(|one| one.id == package.id)) {
            let (result, code) = (board.results[at].load(Ordering::Acquire), board.codes[at].load(Ordering::Relaxed));
            crate::log::info(&format!("runtime components: {}: {} (exit {code})", package.id, match result {
                OK => "installed", RESTART => "installed, Windows asks for a restart", NOT_DOWNLOADED => "not downloaded",
                NOT_VERIFIED => "not the pinned file, refused", FAILED => "the installer failed", STUCK => "the installer never ended", _ => "not reached",
            }));
            if result == NOT_VERIFIED { crate::eternal::win_parts::refused(package.id); } // Core 4.1.0
            match result {
                OK => outcome.installed += 1,
                RESTART => {
                    outcome.installed += 1;
                    outcome.restart_required = true;
                    WAITING.lock().unwrap_or_else(|error| error.into_inner()).push(package.id);
                }
                // Another program put it in while Windows was asking for permission.
                0 if present(package.sign) => {}
                0 if board.cancel.load(Ordering::Relaxed) != 0 => outcome.canceled = true,
                _ => failed.push(package),
            }
        }
        // The helper always says how it ended. Without that it was closed or never got to work.
        if board.done.load(Ordering::Acquire) == 0 { crate::log::warn("runtime components: the helper ended before its work"); }
        outcome.failed = names(failed.into_iter());
        Ok(outcome)
    }

    // ---- The elevated copy.

    pub(super) fn install(board: &str, packages: &str) {
        let Some(shared) = Shared::open(board) else { return };
        let Some(_turn) = Turn::take() else { return };
        let board = shared.board();
        let wanted: Vec<usize> = PACKAGES.iter().enumerate()
            .filter(|(_, package)| packages.split(',').any(|id| id == package.id) && !present(package.sign)).map(|(at, _)| at).collect();
        let Some(dir) = random().map(|name| windows_folder().join("Temp").join(format!("AsterGameTools-{name}"))) else { return };
        clear_old(&windows_folder().join("Temp"));
        // A folder of its own, that only administrators can change.
        if !crate::in_game::Rights::folder(&dir, crate::in_game::Rights::CLOSED) { return; }
        // An installer that never ended may still need its files.
        if work(board, &wanted, &dir) { let _ = std::fs::remove_dir_all(&dir); }
        board.done.store(1, Ordering::Release);
    }

    /// What a power cut or an installer that never ended left behind. A day later nobody uses it any more.
    fn clear_old(temp: &Path) {
        let Ok(there) = std::fs::read_dir(temp) else { return };
        for entry in there.flatten().filter(|entry| entry.file_name().to_string_lossy().starts_with("AsterGameTools-")) {
            let old = entry.metadata().and_then(|about| about.created()).ok().and_then(|made| made.elapsed().ok())
                .is_some_and(|age| age > Duration::from_secs(24 * 3600));
            if old { let _ = std::fs::remove_dir_all(entry.path()); }
        }
    }

    /// False if an installer was left running.
    fn work(board: &Board, wanted: &[usize], dir: &Path) -> bool {
        let canceled = || board.cancel.load(Ordering::Acquire) != 0;
        let end = |at: usize, result: u32, code: u32| {
            board.codes[at].store(code, Ordering::Relaxed);
            board.results[at].store(result, Ordering::Release);
        };
        let Ok(runtime) = tokio::runtime::Builder::new_current_thread().enable_all().build() else { return true };
        board.size.store(wanted.iter().map(|at| PACKAGES[*at].size).sum(), Ordering::Relaxed);
        board.count.store(wanted.len() as u32, Ordering::Relaxed);
        board.phase.store(DOWNLOAD, Ordering::Release);
        let mut ready = Vec::new();
        let mut before = 0;
        for &at in wanted {
            let package = &PACKAGES[at];
            if canceled() { return true; }
            board.package.store(at as u32, Ordering::Relaxed);
            let folder = dir.join(package.id);
            if std::fs::create_dir(&folder).is_err() { end(at, FAILED, 0); continue; }
            if !package.url.is_empty() {
                let file = folder.join(file_name(package));
                let mut result = Err(NOT_DOWNLOADED);
                // A connection that drops gets a second chance.
                for _ in 0..2 {
                    if canceled() { return true; }
                    result = runtime.block_on(download(package, &file, |received| board.received.store(before + received, Ordering::Relaxed), &canceled));
                    if result != Err(NOT_DOWNLOADED) { break; }
                }
                before += package.size;
                board.received.store(before, Ordering::Relaxed);
                if canceled() { return true; }
                if let Err(reason) = result { end(at, reason, 0); continue; }
            }
            ready.push((at, folder));
        }
        board.count.store(ready.len() as u32, Ordering::Relaxed);
        for (number, (at, folder)) in ready.iter().enumerate() {
            if canceled() { return true; }
            board.package.store(*at as u32, Ordering::Relaxed);
            board.index.store(number as u32 + 1, Ordering::Relaxed);
            board.phase.store(INSTALL, Ordering::Release);
            let package = &PACKAGES[*at];
            let code = run(package, folder).unwrap_or(u32::MAX);
            if code == ENDLESS {
                // Nothing else is installed beside it, and what was not reached says so.
                end(*at, STUCK, 0);
                return false;
            }
            // What counts is that games find it, whatever the installer answers.
            let result = if matches!(code, 3010 | 1641) { RESTART } else if present(package.sign) { OK } else { FAILED };
            end(*at, result, code);
            let _ = std::fs::remove_dir_all(folder);
        }
        true
    }

    fn file_name(package: &Package) -> &'static str { package.url.rsplit('/').next().unwrap_or("setup.exe") }

    async fn download(package: &Package, file: &Path, received: impl Fn(u64), canceled: &dyn Fn() -> bool) -> Result<(), u32> {
        use futures::StreamExt;
        let client = reqwest::Client::builder().https_only(true).user_agent(concat!("Aster/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(Duration::from_secs(15)).read_timeout(Duration::from_secs(30)).build().map_err(|_| NOT_DOWNLOADED)?;
        let reply = client.get(package.url).send().await.and_then(reqwest::Response::error_for_status).map_err(|_| NOT_DOWNLOADED)?;
        // The largest is a hundred megabytes, and its size is known: it is checked whole before it is written.
        let mut bytes = Vec::with_capacity(package.size as usize);
        let mut stream = reply.bytes_stream();
        while let Some(chunk) = stream.next().await {
            if canceled() { return Err(NOT_DOWNLOADED); }
            bytes.extend_from_slice(&chunk.map_err(|_| NOT_DOWNLOADED)?);
            if bytes.len() as u64 > package.size { return Err(NOT_VERIFIED); }
            received(bytes.len() as u64);
        }
        if (bytes.len() as u64) < package.size { return Err(NOT_DOWNLOADED); }
        if sha256(&bytes) != package.sha256 { return Err(NOT_VERIFIED); }
        std::fs::write(file, bytes).map_err(|_| FAILED)
    }

    fn run(package: &Package, folder: &Path) -> Option<u32> {
        let file = folder.join(file_name(package));
        match package.run {
            Run::Program(arguments) => wait(Command::new(&file).raw_arg(arguments), folder),
            Run::Msi => wait(Command::new(system(true).join("msiexec.exe")).arg("/i").arg(&file).args(["/quiet", "/norestart"]), folder),
            Run::Unpacked { setup, arguments } => {
                let inside = folder.join("files");
                std::fs::create_dir(&inside).ok()?;
                // /C: only take the files out.
                let code = wait(Command::new(&file).raw_arg(format!("/Q /C /T:\"{}\"", inside.display())), folder)?;
                let setup = inside.join(setup);
                if code == ENDLESS || !setup.is_file() { return Some(code); }
                // It looks for its own files next to it.
                wait(Command::new(setup).raw_arg(arguments).current_dir(&inside), folder)
            }
            Run::Zipped { program, arguments } => {
                let mut zip = zip::ZipArchive::new(std::fs::File::open(&file).ok()?).ok()?;
                let target = folder.join(program);
                std::io::copy(&mut zip.by_name(program).ok()?, &mut std::fs::File::create(&target).ok()?).ok()?;
                wait(Command::new(target).raw_arg(arguments), folder)
            }
            Run::Feature(name) => wait(Command::new(system(true).join("dism.exe"))
                .args(["/online", "/enable-feature", "/all", "/norestart", "/quiet"]).arg(format!("/featurename:{name}")), folder),
        }
    }

    /// Not a code of any installer: this one did not end in the time it was given.
    const ENDLESS: u32 = 0xA57E_0001;

    /// Runs one installer to its end, without a window. The files it takes out go to the same closed folder.
    fn wait(command: &mut Command, folder: &Path) -> Option<u32> {
        if command.get_current_dir().is_none() { command.current_dir(folder); }
        command.env("TEMP", folder).env("TMP", folder).creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        let started = Instant::now();
        loop {
            let mut process = command.spawn().ok()?;
            let code = loop {
                if let Some(status) = process.try_wait().ok()? { break status.code()? as u32; }
                // One that never ends is left alone: stopping an installer halfway does harm.
                if started.elapsed() > Duration::from_secs(20 * 60) { return Some(ENDLESS); }
                std::thread::sleep(Duration::from_millis(200));
            };
            // 1618: Windows is installing something else. It is asked again in a moment.
            if code != 1618 || started.elapsed() > Duration::from_secs(3 * 60) { return Some(code); }
            std::thread::sleep(Duration::from_secs(5));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_package_is_pinned_and_comes_from_its_maker() {
        for (at, package) in PACKAGES.iter().enumerate() {
            assert!(package.id.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-'), "{}", package.id);
            assert!(PACKAGES[..at].iter().all(|other| other.id != package.id), "{}", package.id);
            if matches!(package.run, Run::Feature(_)) { assert!(package.url.is_empty() && package.size == 0); continue; }
            assert!(package.sha256.len() == 64 && package.sha256.bytes().all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)), "{}", package.id);
            assert!(package.size > 0, "{}", package.id);
            assert!(["https://download.microsoft.com/", "https://download.visualstudio.microsoft.com/", "https://us.download.nvidia.com/", "https://openal.org/"]
                .iter().any(|maker| package.url.starts_with(maker)), "{}", package.id);
        }
        assert_eq!(sha256(b"abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }

    #[test]
    fn one_name_for_both_architectures() {
        let all = names(PACKAGES.iter());
        assert_eq!(all.iter().filter(|name| **name == "Visual C++ 2013").count(), 1);
        assert_eq!(all.first(), Some(&"Visual C++ 2005"));
    }

    #[test]
    fn an_older_visual_c_is_brought_up_to_date() {
        assert!(new_enough(14, 52, (14, 52)) && new_enough(14, 60, (14, 52)) && new_enough(15, 0, (14, 52)));
        assert!(!new_enough(14, 38, (14, 52)));
    }

    #[test]
    fn the_last_direct_x_package_is_counted_whole() {
        let all = directx_libraries();
        assert!(["d3dx9_43.dll", "d3dx10_33.dll", "xinput1_3.dll", "xaudio2_7.dll", "d3dcompiler_43.dll"].iter().all(|name| all.iter().any(|one| one == name)));
        assert_eq!(all.len(), 91);
    }
}
