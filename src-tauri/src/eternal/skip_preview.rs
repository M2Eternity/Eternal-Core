// Core 3.4.0 (drawing 24, board M34Skip): preview pictures while he holds left or right in a Stremio film. One small
// picture at a time, read by Core's own ffmpeg from the film's link at a given second, scaled down and sent back as a
// JPEG. Only one runs at once (the film comes first), each has a short deadline, and the front end asks only while the
// film waits, nearest pictures first (src/eternal/streams/skipStrip.ts). The link is never logged.
use tauri::AppHandle;

/// The ffmpeg arguments for one picture at `at` seconds, `width` pixels wide (even height kept to shape).
pub(crate) fn frame_args(at: f64, width: u32) -> Vec<String> {
    let width = width.clamp(160, 480);
    vec![
        "-nostdin".into(), "-hide_banner".into(), "-loglevel".into(), "error".into(),
        "-probesize".into(), "2097152".into(), "-analyzeduration".into(), "1500000".into(),
        "-ss".into(), format!("{:.3}", at.max(0.0)),
        "-i".into(), String::new(), // the link goes here (index 11)
        "-frames:v".into(), "1".into(), "-an".into(), "-sn".into(),
        "-vf".into(), format!("scale={width}:-2"),
        "-f".into(), "image2pipe".into(), "-vcodec".into(), "mjpeg".into(), "-q:v".into(), "7".into(), "pipe:1".into(),
    ]
}

/// Only http(s) links (the add-on's own, or Core's torrent server on this PC); never files or other schemes.
pub(crate) fn allowed_link(link: &str) -> bool {
    link.len() <= 8192 && (link.starts_with("https://") || link.starts_with("http://")) && !link.contains(char::is_whitespace)
}

#[cfg(windows)]
static ONE_AT_A_TIME: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);

/// One preview picture as a data: URL, or an error the front end shows as "not ready yet".
#[tauri::command]
pub async fn stremio_skip_frame(app: AppHandle, link: String, at: f64, width: u32) -> Result<String, String> {
    if !allowed_link(&link) || !at.is_finite() { return Err("No picture for this link".into()); }
    frame(app, link, at, width).await
}

#[cfg(windows)]
async fn frame(app: AppHandle, link: String, at: f64, width: u32) -> Result<String, String> {
    use base64::Engine;
    use tokio::io::AsyncReadExt;
    let ffmpeg = crate::cinema_transcode::ffmpeg(&app).ok_or("Core's ffmpeg isn't there")?;
    let _turn = ONE_AT_A_TIME.acquire().await.map_err(|_| "busy")?;
    let mut args = frame_args(at, width);
    args[11] = link;
    let mut child = tokio::process::Command::new(ffmpeg).args(&args)
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
        .kill_on_drop(true).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null())
        .spawn().map_err(|_| "Couldn't start ffmpeg")?;
    let mut stdout = child.stdout.take().ok_or("No picture")?;
    let mut bytes = Vec::with_capacity(32 * 1024);
    let read = tokio::time::timeout(std::time::Duration::from_secs(8), stdout.read_to_end(&mut bytes)).await;
    let _ = child.kill().await;
    if read.is_err() { return Err("The picture took too long".into()); }
    if bytes.len() < 256 || bytes.len() > 2 * 1024 * 1024 { return Err("No picture".into()); }
    Ok(format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(&bytes)))
}

#[cfg(not(windows))]
async fn frame(_app: AppHandle, _link: String, _at: f64, _width: u32) -> Result<String, String> {
    Err("Preview pictures need Windows".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_small_picture_at_the_asked_second() {
        let args = frame_args(4090.25, 1000);
        assert_eq!(args[9], "4090.250");
        assert_eq!(args[11], "");
        assert!(args.contains(&"scale=480:-2".to_string()));
        assert_eq!(frame_args(-3.0, 10)[9], "0.000");
        assert!(frame_args(1.0, 10).contains(&"scale=160:-2".to_string()));
    }

    #[test]
    fn only_web_links_are_read() {
        assert!(allowed_link("https://example.com/a.mkv"));
        assert!(allowed_link("http://127.0.0.1:11470/x/0"));
        assert!(!allowed_link("file:///C:/a.mkv"));
        assert!(!allowed_link("magnet:?xt=urn:btih:abc"));
        assert!(!allowed_link("https://a b"));
    }
}
