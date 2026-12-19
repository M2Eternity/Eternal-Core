//! Core 1.3.0: Gaming Mode after moving from Aster to Core.
//!
//! Gaming Mode registers the program Windows starts at sign-in (HKCU Winlogon `Shell`) as
//! `"<exe>" --shell`. A PC that ran Aster first still has Aster's line there. Aster's own check counts
//! any line that isn't this exact copy as "another program", so Core's switch showed off and turning it on
//! failed and reverted. Core treats Aster's line (or an older Core's, from another folder) as its
//! predecessor, which `shell_mode::native::register` replaces when the switch is turned on. Any other
//! program's shell is still left alone.

/// Whether a registered shell line is Aster's or an older Core's Gaming Mode launcher.
pub fn is_predecessor(value: &str) -> bool {
    let value = value.trim();
    let Some(rest) = value.strip_prefix('"') else { return false };
    let Some((path, args)) = rest.split_once('"') else { return false };
    if args.trim() != crate::shell_mode::LAUNCHER { return false; }
    let file = path.rsplit(['\\', '/']).next().unwrap_or_default();
    let predecessor = file.eq_ignore_ascii_case("aster.exe") || file.eq_ignore_ascii_case("core.exe");
    if predecessor { crate::log::info(&format!("[core] gaming mode: Windows sign-in starts {file}, Core's predecessor; turning Gaming Mode on replaces it")); }
    predecessor
}

#[cfg(test)]
mod tests {
    #[test]
    fn aster_and_older_core_lines_are_predecessors() {
        assert!(super::is_predecessor(r#""C:\Program Files\Aster\Aster.exe" --shell"#));
        assert!(super::is_predecessor(r#" "D:\Apps\Core\core.exe" --shell "#));
        assert!(!super::is_predecessor("explorer.exe"));
        assert!(!super::is_predecessor(r#""C:\Playnite\Playnite.FullscreenApp.exe" --shell"#));
        assert!(!super::is_predecessor(r#""C:\Program Files\Aster\Aster.exe" --other"#));
    }
}
