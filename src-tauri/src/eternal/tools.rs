//! The Tools widget's system tools: a fixed list of Windows programs Core may open. The frontend names
//! a tool by its id, never a path, so nothing else can be started through this command.

/// What to open for a tool id: a program on the PATH, a settings link, or AMD Software.
fn target(tool: &str) -> Result<String, String> {
    Ok(match tool {
        "task-manager" => "taskmgr.exe".into(),
        "file-explorer" => "explorer.exe".into(),
        "windows-settings" => "ms-settings:".into(),
        "steam" => "steam://open/main".into(),
        "amd-software" => amd_software().ok_or("AMD Software isn't installed")?,
        _ => return Err("Unknown tool".into()),
    })
}

/// AMD Software: Adrenalin Edition, where its installer puts it.
fn amd_software() -> Option<String> {
    let root = std::env::var_os("ProgramFiles")?;
    let path = std::path::PathBuf::from(root).join(r"AMD\CNext\CNext\RadeonSoftware.exe");
    path.is_file().then(|| path.to_string_lossy().into_owned())
}

pub fn installed(tool: &str) -> bool {
    match tool {
        "amd-software" => amd_software().is_some(),
        _ => target(tool).is_ok(),
    }
}

pub async fn open(app: tauri::AppHandle, tool: &str) -> Result<(), String> {
    let uri = target(tool)?;
    crate::launcher::open_external_window(app, uri).await
}
