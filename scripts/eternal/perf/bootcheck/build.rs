fn main() {
    let text = std::fs::read_to_string("../../../../src-tauri/src/eternal/boot_report.rs").unwrap();
    let text: String = text.lines().map(|l| if l.starts_with("//!") { String::new() } else { l.replace("&tauri::AppHandle", "&crate::tauri::AppHandle") }).collect::<Vec<_>>().join("\n");
    std::fs::write(std::path::Path::new(&std::env::var("OUT_DIR").unwrap()).join("boot_report.rs"), text).unwrap();
}
