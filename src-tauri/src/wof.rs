// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! Windows' own compression of single files (WOF, what `compact /exe` uses). The file keeps its name, size, dates and
//! contents for every program, and Windows unpacks it as it is read. A file that somebody writes goes back to normal by
//! itself. Nothing here needs administrator rights beyond being able to change the file.
use std::ffi::c_void;
use std::fs::{File, OpenOptions};
use std::io;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::fs::OpenOptionsExt;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::path::Path;
use std::ptr::{null, null_mut};
use std::sync::{Condvar, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use windows_sys::Win32::Foundation::GetLastError;
use windows_sys::Win32::Storage::FileSystem::{
    FileBasicInfo, GetCompressedFileSizeW, GetFileInformationByHandleEx, SetFileInformationByHandle, FILE_BASIC_INFO,
};
use windows_sys::Win32::System::IO::{CancelSynchronousIo, DeviceIoControl};
use windows_sys::Win32::System::Threading::{GetCurrentThreadId, OpenThread};

// FSCTL_SET_EXTERNAL_BACKING, FSCTL_GET_EXTERNAL_BACKING and FSCTL_DELETE_EXTERNAL_BACKING.
const SET_BACKING: u32 = 0x0009_030C;
const GET_BACKING: u32 = 0x0009_0310;
const DELETE_BACKING: u32 = 0x0009_0314;
const NOT_BENEFICIAL: u32 = 344;
const NOT_BACKED: u32 = 342;
/// What Windows answers for a file stopped halfway: it stays exactly as it was.
pub(crate) const ABORTED: i32 = 995;
const FILE_PROVIDER: u32 = 2;
/// Below this Windows saves nothing: the file already takes one cluster.
pub(crate) const SMALLEST: u64 = 4097;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Level { Light, Balanced, Strong }

impl Level {
    /// XPRESS4K, XPRESS8K and LZX, in Windows' own numbers.
    fn algorithm(self) -> u32 { match self { Level::Light => 0, Level::Balanced => 2, Level::Strong => 1 } }
    /// How much of the file Windows packs at a time.
    fn chunk(self) -> usize { match self { Level::Light => 4096, Level::Balanced => 8192, Level::Strong => 32768 } }
}

/// WOF_EXTERNAL_INFO followed by FILE_PROVIDER_EXTERNAL_INFO_V1.
#[repr(C)]
struct Backing { version: u32, provider: u32, file_version: u32, algorithm: u32, flags: u32 }

#[derive(Debug, PartialEq)]
pub(crate) enum Packed { Done, NotWorthIt }

fn control(file: &File, code: u32, input: Option<&Backing>, output: Option<&mut Backing>) -> Result<(), u32> {
    let size = std::mem::size_of::<Backing>() as u32;
    let (from, given) = input.map_or((null(), 0), |b| ((b as *const Backing).cast::<c_void>(), size));
    let (to, room) = output.map_or((null_mut(), 0), |b| ((b as *mut Backing).cast::<c_void>(), size));
    let mut returned = 0;
    let ok = unsafe { DeviceIoControl(file.as_raw_handle(), code, from, given, to, room, &mut returned, null_mut()) };
    if ok != 0 { Ok(()) } else { Err(unsafe { GetLastError() }) }
}

fn dates(file: &File) -> Option<FILE_BASIC_INFO> {
    let mut info: FILE_BASIC_INFO = unsafe { std::mem::zeroed() };
    let size = std::mem::size_of::<FILE_BASIC_INFO>() as u32;
    let ok = unsafe { GetFileInformationByHandleEx(file.as_raw_handle(), FileBasicInfo, (&mut info as *mut FILE_BASIC_INFO).cast(), size) };
    (ok != 0).then_some(info)
}

/// The dates stay the ones the file had: a launcher that looks at them must not think the file changed.
fn keep_dates(file: &File, was: Option<FILE_BASIC_INFO>) {
    let Some(mut was) = was else { return };
    was.FileAttributes = 0;
    let size = std::mem::size_of::<FILE_BASIC_INFO>() as u32;
    unsafe { SetFileInformationByHandle(file.as_raw_handle(), FileBasicInfo, (&was as *const FILE_BASIC_INFO).cast(), size) };
}

/// To read it and to write its dates. A program that is reading or updating the file is never shut out.
fn open(path: &Path) -> io::Result<File> {
    const ACCESS: u32 = 0x0001 | 0x0080 | 0x0100; // FILE_READ_DATA, FILE_READ_ATTRIBUTES, FILE_WRITE_ATTRIBUTES
    OpenOptions::new().access_mode(ACCESS).share_mode(7).open(path)
}

/// Whether Aster can change this file.
pub(crate) fn reachable(path: &Path) -> bool { open(path).is_ok() }

/// How a file is packed now, in Windows' own number. `None` for an ordinary file.
fn state(path: &Path) -> Option<u32> {
    let file = OpenOptions::new().access_mode(0x0080).share_mode(7).open(path).ok()?;
    let mut now = Backing { version: 0, provider: 0, file_version: 0, algorithm: 0, flags: 0 };
    control(&file, GET_BACKING, None, Some(&mut now)).ok()?;
    (now.provider == FILE_PROVIDER).then_some(now.algorithm)
}

pub(crate) fn is_packed(path: &Path) -> bool { state(path).is_some() }
pub(crate) fn is_at(path: &Path, level: Level) -> bool { state(path) == Some(level.algorithm()) }

/// Runs `act`, asking `go_on` every tenth of a second with the time gone by. When it says no, Windows is told to stop
/// what this thread is waiting for: a very large file ends within half a second, untouched.
fn watched<T>(go_on: &(dyn Fn(Duration) -> bool + Sync), act: impl FnOnce() -> T) -> T {
    // THREAD_TERMINATE, the right CancelSynchronousIo asks for.
    let thread = unsafe { OpenThread(1, 0, GetCurrentThreadId()) };
    if thread.is_null() { return act(); }
    let thread = unsafe { OwnedHandle::from_raw_handle(thread) };
    let (over, rung) = (Mutex::new(false), Condvar::new());
    std::thread::scope(|scope| {
        scope.spawn(|| {
            let started = Instant::now();
            let mut pause = Duration::from_millis(100);
            let mut ended = over.lock().unwrap_or_else(|e| e.into_inner());
            loop {
                ended = rung.wait_timeout(ended, pause).unwrap_or_else(|e| e.into_inner()).0;
                if *ended { return; }
                // Held under the lock: once `act` is over, nothing else of this thread can be stopped by mistake.
                if !go_on(started.elapsed()) {
                    unsafe { CancelSynchronousIo(thread.as_raw_handle()) };
                    pause = Duration::from_millis(5);
                }
            }
        });
        let result = act();
        *over.lock().unwrap_or_else(|e| e.into_inner()) = true;
        rung.notify_all();
        result
    })
}

/// Below this a file is over before anybody could ask to stop.
const WATCHED: u64 = 8 << 20;

fn change(path: &Path, code: u32, ask: Option<&Backing>, go_on: &(dyn Fn(Duration) -> bool + Sync)) -> io::Result<Result<(), u32>> {
    let file = open(path)?;
    let was = dates(&file);
    let act = || control(&file, code, ask, None);
    let result = if file.metadata()?.len() < WATCHED { act() } else { watched(go_on, act) };
    keep_dates(&file, was);
    Ok(result)
}

pub(crate) fn pack(path: &Path, level: Level, go_on: &(dyn Fn(Duration) -> bool + Sync)) -> io::Result<Packed> {
    let ask = Backing { version: 1, provider: FILE_PROVIDER, file_version: 1, algorithm: level.algorithm(), flags: 0 };
    match change(path, SET_BACKING, Some(&ask), go_on)? {
        Ok(()) => Ok(Packed::Done),
        Err(NOT_BENEFICIAL) => Ok(Packed::NotWorthIt),
        Err(code) => Err(io::Error::from_raw_os_error(code as i32)),
    }
}

pub(crate) fn unpack(path: &Path, go_on: &(dyn Fn(Duration) -> bool + Sync)) -> io::Result<()> {
    match change(path, DELETE_BACKING, None, go_on)? {
        Ok(()) | Err(NOT_BACKED) => Ok(()),
        Err(code) => Err(io::Error::from_raw_os_error(code as i32)),
    }
}

/// The room a file really takes on the disk.
pub(crate) fn on_disk(path: &Path) -> Option<u64> {
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    let mut high = 0;
    let low = unsafe { GetCompressedFileSizeW(wide.as_ptr(), &mut high) };
    if low == u32::MAX && unsafe { GetLastError() } != 0 { return None; }
    Some((u64::from(high) << 32) | u64::from(low))
}

#[link(name = "cabinet", kind = "raw-dylib")]
extern "system" {
    fn CreateCompressor(algorithm: u32, allocation: *const c_void, handle: *mut *mut c_void) -> i32;
    fn Compress(handle: *mut c_void, data: *const c_void, size: usize, packed: *mut c_void, room: usize, written: *mut usize) -> i32;
    fn CloseCompressor(handle: *mut c_void) -> i32;
}

/// Tries Windows' own compressors on pieces of a game, to say beforehand what it would take.
pub(crate) struct Taster { handle: *mut c_void, level: Level, room: Vec<u8> }

impl Taster {
    pub(crate) fn new(level: Level) -> Option<Self> {
        const RAW: u32 = 1 << 29;
        // COMPRESS_ALGORITHM_LZMS's neighbours: XPRESS_HUFF is 4 and LZX is 5.
        let algorithm = if level == Level::Strong { 5 } else { 4 };
        let mut handle = null_mut();
        (unsafe { CreateCompressor(algorithm | RAW, null(), &mut handle) } != 0)
            .then(|| Self { handle, level, room: vec![0; 128 << 10] })
    }

    /// The bytes `piece` would take, with the table Windows keeps of its parts.
    pub(crate) fn taste(&mut self, piece: &[u8]) -> u64 {
        piece.chunks(self.level.chunk()).map(|chunk| {
            let mut written = 0;
            let ok = unsafe { Compress(self.handle, chunk.as_ptr().cast(), chunk.len(), self.room.as_mut_ptr().cast(), self.room.len(), &mut written) };
            4 + if ok != 0 { written.min(chunk.len()) } else { chunk.len() } as u64
        }).sum()
    }
}

impl Drop for Taster { fn drop(&mut self) { unsafe { CloseCompressor(self.handle) }; } }
