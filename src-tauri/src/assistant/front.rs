// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! What the assistant can tell or do about the window in front: its picture, and how many frames a game shows.
use crate::in_game::{frequency, ticks};
use std::path::PathBuf;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, Webview};
use windows::{
    core::Interface,
    Graphics::{Capture::{Direct3D11CaptureFramePool, GraphicsCaptureItem}, DirectX::{Direct3D11::IDirect3DDevice, DirectXPixelFormat}},
    Win32::{
        Foundation::{HMODULE, HWND},
        Graphics::{Direct3D::D3D_DRIVER_TYPE_HARDWARE, Direct3D11::*, Dxgi::IDXGIDevice},
        System::WinRT::{Direct3D11::{CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess}, Graphics::Capture::IGraphicsCaptureItemInterop,
            RoInitialize, RO_INIT_MULTITHREADED},
        UI::WindowsAndMessaging::GetForegroundWindow,
    },
};

/// The window alone: neither the mascot nor a notice above it comes in.
unsafe fn picture(window: HWND) -> Result<image::RgbImage, String> {
    let error = |step: &'static str| move |error: windows::core::Error| format!("{step}: {error}");
    unsafe { let _ = RoInitialize(RO_INIT_MULTITHREADED); }
    let (mut device, mut context) = (None, None);
    unsafe { D3D11CreateDevice(None, D3D_DRIVER_TYPE_HARDWARE, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT, None, D3D11_SDK_VERSION,
        Some(&mut device), None, Some(&mut context)) }.map_err(error("Direct3D"))?;
    let (device, context) = (device.ok_or("no device")?, context.ok_or("no device")?);
    let dxgi: IDXGIDevice = device.cast().map_err(error("device"))?;
    let direct3d: IDirect3DDevice = unsafe { CreateDirect3D11DeviceFromDXGIDevice(&dxgi) }.and_then(|device| device.cast()).map_err(error("device"))?;
    let interop = windows::core::factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>().map_err(error("capture"))?;
    let item: GraphicsCaptureItem = unsafe { interop.CreateForWindow(window) }.map_err(error("window"))?;
    let size = item.Size().map_err(error("size"))?;
    let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(&direct3d, DirectXPixelFormat::B8G8R8A8UIntNormalized, 1, size).map_err(error("frames"))?;
    let session = pool.CreateCaptureSession(&item).map_err(error("session"))?;
    let _ = session.SetIsBorderRequired(false);
    let _ = session.SetIsCursorCaptureEnabled(false);
    session.StartCapture().map_err(error("start"))?;
    let begun = Instant::now();
    let taken = (|| loop {
        let Ok(frame) = pool.TryGetNextFrame() else {
            if begun.elapsed() > Duration::from_secs(2) { return Err("no frame".to_owned()); }
            std::thread::sleep(Duration::from_millis(15));
            continue;
        };
        let source: ID3D11Texture2D = frame.Surface().and_then(|surface| surface.cast::<IDirect3DDxgiInterfaceAccess>())
            .and_then(|access| unsafe { access.GetInterface() }).map_err(error("frame"))?;
        let mut description = D3D11_TEXTURE2D_DESC::default();
        unsafe { source.GetDesc(&mut description); }
        let (wide, high) = (description.Width.min(size.Width.max(1) as u32), description.Height.min(size.Height.max(1) as u32));
        description.Usage = D3D11_USAGE_STAGING;
        description.BindFlags = 0;
        description.CPUAccessFlags = D3D11_CPU_ACCESS_READ.0 as u32;
        description.MiscFlags = 0;
        let mut copy = None;
        unsafe { device.CreateTexture2D(&description, None, Some(&mut copy)) }.map_err(error("texture"))?;
        let copy = copy.ok_or("no texture")?;
        unsafe { context.CopyResource(&copy, &source); }
        let mut map = D3D11_MAPPED_SUBRESOURCE::default();
        unsafe { context.Map(&copy, 0, D3D11_MAP_READ, 0, Some(&mut map)) }.map_err(error("read"))?;
        let mut out = Vec::with_capacity((wide * high * 3) as usize);
        for line in 0..high {
            let row = unsafe { std::slice::from_raw_parts((map.pData as *const u8).add(line as usize * map.RowPitch as usize), wide as usize * 4) };
            out.extend(row.chunks_exact(4).flat_map(|point| [point[2], point[1], point[0]]));
        }
        unsafe { context.Unmap(&copy, 0); }
        let _ = frame.Close();
        return image::RgbImage::from_raw(wide, high, out).ok_or_else(|| "size".to_owned());
    })();
    let _ = session.Close();
    let _ = pool.Close();
    taken
}

fn name(title: &str) -> String {
    let name: String = title.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { ' ' } else { c }).take(120).collect();
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    let name = name.trim_matches(['.', ' ']);
    if name.is_empty() { "Aster".into() } else { name.into() }
}

/// Saves what the window in front shows among the person's own screenshots.
#[tauri::command(async)]
pub fn assistant_screenshot(app: AppHandle, webview: Webview, title: String) -> Result<(), &'static str> {
    if webview.label() != "main" || !crate::eternal::aster_guards::ASTER_VOICE_ASSISTANT { return Err("Unavailable"); } // Core 4.1.0
    let failed = |why: String| { crate::log::warn(&format!("assistant: no screenshot: {why}")); "Unavailable" };
    let shot = std::thread::spawn(|| unsafe { picture(GetForegroundWindow()) }).join().map_err(|_| failed("stopped".into()))?.map_err(failed)?;
    let folder = app.path().picture_dir().map_err(|error| failed(error.to_string()))?.join("Screenshots");
    std::fs::create_dir_all(&folder).map_err(|error| failed(error.to_string()))?;
    let name = name(&title);
    let free = (1..1000).map(|n| folder.join(if n == 1 { format!("{name}.png") } else { format!("{name} ({n}).png") })).find(|path: &PathBuf| !path.exists());
    let path = free.ok_or_else(|| failed("no free name".into()))?;
    shot.save_with_format(&path, image::ImageFormat::Png).map_err(|error| failed(error.to_string()))
}

/// The frames of the game in front over the last second, as Windows counts them. None: no game, or they can't be told.
#[tauri::command(async)]
pub fn assistant_fps(webview: Webview) -> Option<u32> {
    if webview.label() != "main" || !crate::eternal::aster_guards::ASTER_VOICE_ASSISTANT { return None; } // Core 4.1.0
    let front = || unsafe { windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow() };
    let (id, pid) = crate::launcher::game_and_pid(front())?;
    if id.starts_with("app:") { return None; }
    let meter = crate::frame_meter::Meter::open(pid, crate::launch_curtain::live_process_creation(pid)?)?;
    let (mut stamps, begun) = (Vec::<i64>::new(), Instant::now());
    while begun.elapsed() < Duration::from_secs(4) {
        std::thread::sleep(Duration::from_millis(100));
        if meter.failed() { return None; }
        meter.look(front() as isize);
        let last = stamps.last().copied().unwrap_or(0);
        meter.stamps(last, &mut stamps);
        let (Some(first), Some(last)) = (stamps.first().copied(), stamps.last().copied()) else { continue };
        if last - first < frequency() || ticks() - last > frequency() { continue; }
        let from = stamps.partition_point(|stamp| *stamp < last - frequency());
        let span = last - stamps[from];
        if span > 0 { return Some(((stamps.len() - 1 - from) as f64 * frequency() as f64 / span as f64).round() as u32); }
    }
    None
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_title_becomes_a_file_name() {
        assert_eq!(super::name("NieR: Automata 2026-12-29 21:04"), "NieR Automata 2026-12-29 21 04");
        assert_eq!(super::name("..."), "Aster");
    }
}
