//! Core 4.1.0 (drawing 109 M41Pip, review item 23): picture in picture starts in the corner with the least on it.
//!
//! In a game where he hasn't moved it, Core looks at the game's own window a few times over about a second, at low
//! resolution, and counts how much fine detail each corner holds (text, icons, a map, health bars). What stays put between
//! the looks counts most: the world behind moves, a map's frame and the bars don't. The least busy corner wins, and the
//! corner he used last keeps its place unless another is clearly calmer. Chosen once per game while Core runs.
//! Never in a game with anti-cheat, nor one Core isn't sure about: then his usual corner, and nothing is looked at.
//! No picture is kept, saved or sent: only the four sums leave the look.

use super::pip::Corner;
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use tauri::AppHandle;

pub const COLUMNS: usize = 64;
pub const ROWS: usize = 36;
/// The fine detail in each cell of one look, 0 to 255.
pub type Look = Vec<f32>;

/// The cells under the window in `corner` (`share`: its share of the screen's width, the 1.25 % margin of pip.rs).
fn cells(corner: Corner, share: f64) -> impl Iterator<Item = usize> {
    let margin = 0.0125;
    let (left, top) = match corner {
        Corner::TopLeft => (margin, margin * 16.0 / 9.0),
        Corner::TopRight => (1.0 - margin - share, margin * 16.0 / 9.0),
        Corner::BottomLeft => (margin, 1.0 - margin * 16.0 / 9.0 - share),
        Corner::BottomRight => (1.0 - margin - share, 1.0 - margin * 16.0 / 9.0 - share),
    };
    // A 16:9 picture on a 16:9 screen has the same share of its height as of its width.
    let span = move |from: f64, size: usize| ((from * size as f64).floor().max(0.0) as usize, (((from + share) * size as f64).ceil() as usize).min(size));
    let ((x0, x1), (y0, y1)) = (span(left, COLUMNS), span(top, ROWS));
    (y0..y1).flat_map(move |y| (x0..x1).map(move |x| y * COLUMNS + x))
}

/// How busy a corner is: what stays put through every look (most of it), and a little of everything else.
pub fn busy(looks: &[Look], corner: Corner, share: f64) -> f64 {
    let mut sum = 0.0;
    let mut count = 0.0;
    for cell in cells(corner, share) {
        let values = looks.iter().filter_map(|look| look.get(cell)).copied();
        let (least, total) = values.fold((f32::MAX, 0.0f32), |(least, total), value| (least.min(value), total + value));
        if least == f32::MAX { continue; }
        sum += f64::from(least) * 0.75 + f64::from(total) / looks.len() as f64 * 0.25;
        count += 1.0;
    }
    if count > 0.0 { sum / count } else { 0.0 }
}

const CORNERS: [Corner; 4] = [Corner::TopRight, Corner::TopLeft, Corner::BottomRight, Corner::BottomLeft];

/// The corner to start in: the calmest, unless his usual one is nearly as calm (within a fifth, or next to nothing in it).
pub fn calmest(looks: &[Look], usual: Corner, share: f64) -> Option<Corner> {
    if looks.is_empty() || looks.iter().any(|look| look.len() != COLUMNS * ROWS) { return None; }
    // A black or blank picture says nothing about the game.
    if looks.iter().flatten().all(|value| *value < 0.05) { return None; }
    let own = busy(looks, usual, share);
    let (best, least) = CORNERS.into_iter().map(|corner| (corner, busy(looks, corner, share))).min_by(|a, b| a.1.total_cmp(&b.1))?;
    Some(if own <= least * 1.2 || own - least < 0.6 { usual } else { best })
}

/// The detail in each cell of a BGRA or RGBA picture: a few samples a cell, each against the pixels two to its right and below.
pub fn detail(pixels: &[u8], width: usize, height: usize, pitch: usize) -> Option<Look> {
    if width < COLUMNS * 4 || height < ROWS * 4 || pixels.len() < pitch * (height - 1) + width * 4 || pitch < width * 4 { return None; }
    let light = |x: usize, y: usize| {
        let at = y.min(height - 1) * pitch + x.min(width - 1) * 4;
        (i32::from(pixels[at]) + 2 * i32::from(pixels[at + 1]) + i32::from(pixels[at + 2])) / 4
    };
    const SAMPLES: usize = 8;
    let mut out = Vec::with_capacity(COLUMNS * ROWS);
    for row in 0..ROWS {
        for column in 0..COLUMNS {
            let (x0, y0) = (column * width / COLUMNS, row * height / ROWS);
            let (w, h) = (width / COLUMNS, height / ROWS);
            let mut sum = 0;
            for v in 0..SAMPLES {
                for u in 0..SAMPLES {
                    let (x, y) = (x0 + u * w / SAMPLES, y0 + v * h / SAMPLES);
                    let here = light(x, y);
                    sum += (here - light(x + 2, y)).abs() + (here - light(x, y + 2)).abs();
                }
            }
            out.push(sum as f32 / (SAMPLES * SAMPLES * 2) as f32);
        }
    }
    Some(out)
}

static CHOSEN: LazyLock<Mutex<HashMap<String, Corner>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// The corner to start in over `game` (null: his usual one). Blocking work on its own thread, about a second.
#[tauri::command]
pub async fn pip_quiet_corner(app: AppHandle, game: String, usual: Corner, share: f64) -> Option<Corner> {
    if let Some(corner) = CHOSEN.lock().ok().and_then(|chosen| chosen.get(&game).copied()) { return Some(corner); }
    if !share.is_finite() || !(0.05..=0.6).contains(&share) { return None; }
    tauri::async_runtime::spawn_blocking(move || {
        let answer = super::anticheat::check_id(&app, &game);
        if !answer.clear() {
            crate::log::info(&format!("[core:pip] its usual corner: the game isn't looked at (anti-cheat: {})", answer.verdict.word()));
            return None;
        }
        let pids: Vec<u32> = crate::launcher::known_pids(&game)?.into_iter().collect();
        let window = super::quiet_close::game_windows(&pids).into_iter()
            .max_by_key(|seen| i64::from(seen.rect.2 - seen.rect.0) * i64::from(seen.rect.3 - seen.rect.1))?;
        let began = std::time::Instant::now();
        let looks = match super::capture::looks(window.hwnd, 4, std::time::Duration::from_millis(280)) {
            Ok(looks) => looks,
            Err(reason) => { crate::log::info(&format!("[core:pip] its usual corner: {reason}")); return None; }
        };
        let corner = calmest(&looks, usual, share)?;
        crate::log::info(&format!("[core:pip] {} looks at the game in {} ms, busy {}: starts {}", looks.len(), began.elapsed().as_millis(),
            CORNERS.iter().map(|one| format!("{} {:.1}", one.word(), busy(&looks, *one, share))).collect::<Vec<_>>().join(", "), corner.word()));
        if let Ok(mut chosen) = CHOSEN.lock() { chosen.insert(game, corner); }
        Some(corner)
    }).await.ok().flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn look(busy: &[(Corner, f32)], world: f32) -> Look {
        let mut out = vec![world; COLUMNS * ROWS];
        for (corner, value) in busy { for cell in cells(*corner, 0.33) { out[cell] = *value; } }
        out
    }

    #[test]
    fn a_map_bars_and_goals_keep_it_out_of_their_corners() {
        let looks = vec![look(&[(Corner::BottomLeft, 30.0), (Corner::BottomRight, 20.0), (Corner::TopLeft, 15.0)], 2.0); 3];
        assert_eq!(calmest(&looks, Corner::BottomRight, 0.33), Some(Corner::TopRight));
    }

    #[test]
    fn what_stays_put_counts_more_than_a_moving_world() {
        // Top left: detail that comes and goes (leaves). Bottom right: a map, always there, no busier on average.
        let looks = vec![look(&[(Corner::TopLeft, 24.0), (Corner::BottomRight, 14.0), (Corner::TopRight, 60.0), (Corner::BottomLeft, 60.0)], 2.0),
            look(&[(Corner::TopLeft, 2.0), (Corner::BottomRight, 14.0), (Corner::TopRight, 60.0), (Corner::BottomLeft, 60.0)], 2.0)];
        assert_eq!(calmest(&looks, Corner::BottomRight, 0.33), Some(Corner::TopLeft));
    }

    #[test]
    fn his_usual_corner_stays_unless_another_is_clearly_calmer() {
        let looks = vec![look(&[(Corner::BottomRight, 10.0), (Corner::TopLeft, 9.0), (Corner::TopRight, 12.0), (Corner::BottomLeft, 30.0)], 2.0)];
        assert_eq!(calmest(&looks, Corner::BottomRight, 0.33), Some(Corner::BottomRight));
        assert_eq!(calmest(&[vec![0.0; COLUMNS * ROWS]], Corner::BottomRight, 0.33), None, "a black picture says nothing");
        assert_eq!(calmest(&[], Corner::BottomRight, 0.33), None);
    }

    #[test]
    fn detail_sees_text_and_not_a_flat_sky() {
        let (width, height) = (640usize, 360usize);
        let mut pixels = vec![40u8; width * height * 4];
        for y in 0..60 { for x in 0..100 { if (x / 2 + y / 2) % 2 == 0 { for c in 0..3 { pixels[(y * width + x) * 4 + c] = 230; } } } }
        let found = detail(&pixels, width, height, width * 4).unwrap();
        assert!(found[0] > 50.0 && found[COLUMNS * ROWS - 1] < 0.1);
        assert!(detail(&pixels, 100, 50, 400).is_none(), "too small to say");
    }
}
