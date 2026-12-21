//! Finds Core's main window. `get_webview_window("main")` stops working once another webview (Discord's page)
//! is added to the main window, because the window then holds several webviews; look the window up instead.
use tauri::{AppHandle, Manager, Runtime, WebviewWindow};

pub fn main_window<R: Runtime>(app: &AppHandle<R>) -> Option<WebviewWindow<R>> {
    if let Some(window) = app.get_webview_window("main") {
        return Some(window);
    }
    let window = app.get_window("main")?;
    app.webview_windows().into_values().find(|candidate| candidate.window().label() == window.label())
}
