//! Video memory for Core's Performance widget (src/eternal/controlCenter/performance.tsx).
//! CPU, GPU load and RAM come from Aster's own system monitor; this adds what it doesn't read:
//! how much of the graphics card's own memory is in use, and how much it has.
//!
//! Both are plain Windows readings that need no driver tool and no administrator rights:
//! - in use: the "GPU Adapter Memory / Dedicated Usage" performance counter (what Task Manager shows),
//! - total: the display driver's `HardwareInformation.qwMemorySize` in the registry.
//! With several graphics adapters, the one with the most memory (the gaming card) is reported.

use serde::Serialize;

#[derive(Clone, Copy, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoMemory {
    /// Bytes of the card's own memory in use, when Windows reports it.
    pub used: Option<u64>,
    /// Bytes of memory on the card, when the driver records it.
    pub total: Option<u64>,
}

#[cfg(windows)]
pub fn video_memory() -> VideoMemory {
    VideoMemory { used: counters::dedicated_usage(), total: registry::largest_adapter_memory() }
}

#[cfg(not(windows))]
pub fn video_memory() -> VideoMemory { VideoMemory::default() }

#[cfg(windows)]
mod counters {
    type Handle = usize;

    #[repr(C)]
    struct FormattedValue { status: u32, value: f64 }
    #[repr(C)]
    struct FormattedItem { name: *const u16, value: FormattedValue }

    const DOUBLE: u32 = 0x200;

    #[link(name = "pdh")]
    extern "system" {
        fn PdhOpenQueryW(source: *const u16, data: usize, query: *mut Handle) -> u32;
        fn PdhAddEnglishCounterW(query: Handle, path: *const u16, data: usize, counter: *mut Handle) -> u32;
        fn PdhCollectQueryData(query: Handle) -> u32;
        fn PdhGetFormattedCounterArrayW(counter: Handle, format: u32, size: *mut u32, count: *mut u32, buffer: *mut FormattedItem) -> u32;
        fn PdhCloseQuery(query: Handle) -> u32;
    }

    struct Query(Handle);
    impl Drop for Query {
        fn drop(&mut self) { unsafe { PdhCloseQuery(self.0); } }
    }

    /// The largest "Dedicated Usage" among the adapters (one instance per adapter).
    pub fn dedicated_usage() -> Option<u64> {
        let mut handle = 0;
        if unsafe { PdhOpenQueryW(std::ptr::null(), 0, &mut handle) } != 0 { return None; }
        let query = Query(handle);
        let path: Vec<u16> = r"\GPU Adapter Memory(*)\Dedicated Usage".encode_utf16().chain(std::iter::once(0)).collect();
        let mut counter = 0;
        if unsafe { PdhAddEnglishCounterW(query.0, path.as_ptr(), 0, &mut counter) } != 0 { return None; }
        // An instant counter: one collection is enough.
        if unsafe { PdhCollectQueryData(query.0) } != 0 { return None; }
        let (mut bytes, mut count) = (0u32, 0u32);
        unsafe { PdhGetFormattedCounterArrayW(counter, DOUBLE, &mut bytes, &mut count, std::ptr::null_mut()); }
        if bytes < std::mem::size_of::<FormattedItem>() as u32 || bytes > 4 * 1024 * 1024 { return None; }
        let mut storage = vec![0u64; (bytes as usize).div_ceil(std::mem::size_of::<u64>())];
        let first: *mut FormattedItem = storage.as_mut_ptr().cast();
        if unsafe { PdhGetFormattedCounterArrayW(counter, DOUBLE, &mut bytes, &mut count, first) } != 0 { return None; }
        let capacity = storage.len() * std::mem::size_of::<u64>() / std::mem::size_of::<FormattedItem>();
        if count as usize > capacity { return None; }
        let items = unsafe { std::slice::from_raw_parts(first, count as usize) };
        items.iter()
            .filter(|item| item.value.status < 2 && item.value.value.is_finite() && item.value.value >= 0.0)
            .map(|item| item.value.value as u64)
            .max()
    }
}

#[cfg(windows)]
mod registry {
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_QWORD};

    /// The display adapters' driver keys (Windows' "Display" device class).
    const CLASS: &str = r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}";

    pub fn largest_adapter_memory() -> Option<u64> {
        let name: Vec<u16> = "HardwareInformation.qwMemorySize".encode_utf16().chain(Some(0)).collect();
        (0..16).filter_map(|index| {
            let key: Vec<u16> = format!(r"{CLASS}\{index:04}").encode_utf16().chain(Some(0)).collect();
            let mut value = 0u64;
            let mut size = std::mem::size_of::<u64>() as u32;
            let status = unsafe { RegGetValueW(HKEY_LOCAL_MACHINE, key.as_ptr(), name.as_ptr(), RRF_RT_REG_QWORD,
                std::ptr::null_mut(), (&mut value as *mut u64).cast(), &mut size) };
            (status == 0 && value > 0).then_some(value)
        }).max()
    }
}
