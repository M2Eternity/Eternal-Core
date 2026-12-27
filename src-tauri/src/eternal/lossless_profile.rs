//! Lossless Scaling's settings for one game, from the couch (Core 1.4.0, OptiLosslessMenu board): frame
//! generation, its multiplier or adaptive target, flow scale and the scaling type, saved as Lossless Scaling's
//! own profile for that game.
//!
//! Lossless Scaling has no API and its Settings.xml changes shape with updates, so Core is careful:
//! - it writes only while Lossless Scaling is closed (it rewrites the file when it exits), and keeps a copy of
//!   the file as it was (Settings.xml.core-backup, once a day);
//! - it never edits a profile the player made: Core's profile is its own, titled "Core · <game>", built from
//!   a copy of the Default profile so every setting Lossless Scaling expects is there;
//! - it changes only settings whose elements it finds in that copy, and says which ones it set. The element
//!   names are matched loosely ("…Multiplier", "…FlowScale") so a renamed setting is skipped, not invented.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Deserialize, Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    /// "off" | "x2" | "x3" | "x4" | "adaptive"
    pub framegen: String,
    /// Frames per second, for "adaptive".
    pub target: u32,
    /// 25–100.
    pub flow: u32,
    /// "off" | "ls1" | "fsr"
    pub scaling: String,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    /// Lossless Scaling is open: nothing was written (save again once it's closed).
    pub waiting: bool,
    /// The settings Lossless Scaling's file had a place for, and Core set.
    pub applied: Vec<String>,
    /// A profile the player made already matches this game; Core left it alone.
    pub players_profile: bool,
}

fn settings_path() -> Option<PathBuf> {
    Some(PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("Lossless Scaling").join("Settings.xml"))
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// Sets the text of the first child element whose name passes `matches`; returns whether it found one.
fn set_child(profile: &mut String, matches: impl Fn(&str) -> bool, value: &str) -> Option<String> {
    let document = roxmltree::Document::parse(profile).ok()?;
    let root = document.root_element();
    let child = root.children().filter(|node| node.is_element()).find(|node| matches(node.tag_name().name()))?;
    let name = child.tag_name().name().to_string();
    let range = child.range();
    let replacement = format!("<{name}>{}</{name}>", escape(value));
    drop(document);
    profile.replace_range(range, &replacement);
    Some(name)
}

fn child_text(profile: &str, name: &str) -> Option<String> {
    let document = roxmltree::Document::parse(profile).ok()?;
    let found = document.root_element().children().find(|node| node.is_element() && node.tag_name().name().eq_ignore_ascii_case(name))
        .and_then(|node| node.text()).map(|text| text.trim().to_string());
    found
}

/// The new Settings.xml text, or why not.
fn build(text: &str, game: &str, exe: &str, choice: &Choice) -> Result<(String, Saved), String> {
    let document = roxmltree::Document::parse(text).map_err(|_| "Lossless Scaling's settings are unreadable")?;
    let profiles: Vec<roxmltree::Node> = document.descendants().filter(|node| node.is_element() && node.tag_name().name() == "Profile").collect();
    let template = profiles.first().ok_or("Lossless Scaling has no profiles to copy")?;
    let title = format!("Core · {game}");
    let exe_lower = exe.to_lowercase();
    let filter_of = |node: &roxmltree::Node| node.children().find(|child| child.is_element() && child.tag_name().name() == "Filter")
        .and_then(|child| child.text()).map(|value| value.trim().to_lowercase()).unwrap_or_default();
    let title_of = |node: &roxmltree::Node| node.children().find(|child| child.is_element() && child.tag_name().name() == "Title")
        .and_then(|child| child.text()).map(|value| value.trim().to_string()).unwrap_or_default();
    let ours = profiles.iter().find(|node| title_of(node).starts_with("Core · ") && filter_of(node) == exe_lower);
    if ours.is_none() && profiles.iter().skip(1).any(|node| !exe_lower.is_empty() && filter_of(node).split(';').any(|part| part.trim() == exe_lower)) {
        return Ok((text.to_string(), Saved { players_profile: true, ..Saved::default() }));
    }
    let mut profile = text[template.range()].to_string();
    let mut applied = Vec::new();
    if set_child(&mut profile, |name| name == "Title", &title).is_none() { return Err("Lossless Scaling's profiles have no title".into()); }
    if set_child(&mut profile, |name| name == "Filter", exe).is_none() { return Err("Lossless Scaling's profiles have no filter".into()); }
    let lower = |name: &str| name.to_lowercase();
    let on = choice.framegen != "off";
    // Frame generation: keep the Default profile's kind when it's on, "Off" otherwise.
    if let Some(current) = child_text(&profile, "FrameGeneration").or_else(|| child_text(&profile, "FrameGen")) {
        let value = if !on { "Off".to_string() } else if current.eq_ignore_ascii_case("off") || current.eq_ignore_ascii_case("none") { "LSFG3".to_string() } else { current };
        if set_child(&mut profile, |name| matches!(lower(name).as_str(), "framegeneration" | "framegen"), &value).is_some() { applied.push("Frame generation".to_string()); }
    }
    if let Some(multiplier) = choice.framegen.strip_prefix('x').and_then(|n| n.parse::<u32>().ok()) {
        if set_child(&mut profile, |name| lower(name).ends_with("multiplier"), &multiplier.to_string()).is_some() { applied.push("Multiplier".into()); }
    }
    let adaptive = choice.framegen == "adaptive";
    if set_child(&mut profile, |name| { let n = lower(name); n.contains("adaptive") && !n.contains("target") }, if adaptive { "true" } else { "false" }).is_some() { applied.push("Adaptive".into()); }
    if adaptive && set_child(&mut profile, |name| { let n = lower(name); n.contains("target") && (n.contains("adaptive") || n.contains("lsfg") || n.contains("fps")) }, &choice.target.clamp(30, 360).to_string()).is_some() {
        applied.push("Adaptive target".into());
    }
    // Flow scale: a share (0.75) or a percent (75), as the Default profile writes it.
    if let Some(current) = child_text(&profile, "FlowScale").or_else(|| child_text(&profile, "LSFGFlowScale")) {
        let flow = choice.flow.clamp(25, 100);
        let value = if current.parse::<f64>().is_ok_and(|v| v <= 1.0) { format!("{:.2}", f64::from(flow) / 100.0) } else { flow.to_string() };
        if set_child(&mut profile, |name| lower(name).ends_with("flowscale"), &value).is_some() { applied.push("Flow scale".into()); }
    }
    let scaling = match choice.scaling.as_str() { "ls1" => "LS1", "fsr" => "FSR", _ => "Off" };
    if set_child(&mut profile, |name| matches!(lower(name).as_str(), "scalingtype" | "scalingmode"), scaling).is_some() { applied.push("Scaling".into()); }
    let mut out = text.to_string();
    match ours {
        Some(node) => out.replace_range(node.range(), &profile),
        None => {
            let last = profiles.last().ok_or("No profiles")?;
            let at = last.range().end;
            out.insert_str(at, &profile);
        }
    }
    roxmltree::Document::parse(&out).map_err(|_| "Core's change would break Lossless Scaling's settings")?;
    Ok((out, Saved { waiting: false, applied, players_profile: false }))
}

pub fn save(game: &str, exe: &str, choice: &Choice) -> Result<Saved, String> {
    if crate::eternal::procs::running("LosslessScaling.exe") { return Ok(Saved { waiting: true, ..Saved::default() }); }
    let path = settings_path().ok_or("Lossless Scaling's settings aren't there")?;
    let text = std::fs::read_to_string(&path).map_err(|_| "Lossless Scaling's settings aren't there")?;
    let game: String = game.chars().filter(|ch| !ch.is_control()).take(80).collect();
    let exe: String = exe.chars().filter(|ch| !ch.is_control() && !matches!(ch, '\\' | '/' | ';')).take(120).collect();
    let (out, saved) = build(&text, &game, &exe, choice)?;
    if saved.players_profile || out == text { return Ok(saved); }
    // A copy of the file as it was, once a day.
    let backup = path.with_extension("xml.core-backup");
    let stale = std::fs::metadata(&backup).and_then(|meta| meta.modified()).map(|at| at.elapsed().map(|age| age.as_secs() > 86_400).unwrap_or(true)).unwrap_or(true);
    if stale { std::fs::copy(&path, &backup).map_err(|_| "Couldn't keep a copy of Lossless Scaling's settings")?; }
    crate::eternal::safe_files::write_replace(&path, out.as_bytes()).map_err(|_| "Couldn't save Lossless Scaling's settings")?; // Core 3.4.0 (code check 60)
    crate::log::info(&format!("[core] lossless scaling: profile saved for {game} ({})", saved.applied.join(", ")));
    Ok(saved)
}

#[cfg(test)]
mod tests {
    use super::*;

    const XML: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<Settings><GameProfiles><Profile><Title>Default</Title><Filter /><FrameGeneration>Off</FrameGeneration><LSFG3Multiplier>2</LSFG3Multiplier><FlowScale>1</FlowScale><ScalingType>LS1</ScalingType></Profile></GameProfiles></Settings>"#;

    #[test]
    fn adds_cores_own_profile_from_the_default() {
        let choice = Choice { framegen: "x3".into(), target: 60, flow: 75, scaling: "off".into() };
        let (out, saved) = build(XML, "Starfield", "Starfield.exe", &choice).unwrap();
        assert!(out.contains("<Title>Core · Starfield</Title><Filter>Starfield.exe</Filter><FrameGeneration>LSFG3</FrameGeneration><LSFG3Multiplier>3</LSFG3Multiplier><FlowScale>0.75</FlowScale><ScalingType>Off</ScalingType>"));
        assert!(out.contains("<Title>Default</Title>"));
        assert_eq!(saved.applied, vec!["Frame generation", "Multiplier", "Flow scale", "Scaling"]);
        // Saving again changes Core's profile in place.
        let (again, _) = build(&out, "Starfield", "Starfield.exe", &Choice { framegen: "off".into(), ..choice }).unwrap();
        assert_eq!(again.matches("Core · Starfield").count(), 1);
        assert!(again.contains("<Title>Core · Starfield</Title><Filter>Starfield.exe</Filter><FrameGeneration>Off</FrameGeneration>"));
    }
}
