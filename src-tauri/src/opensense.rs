// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! OpenSense (github.com/archivesteak/opensense): fans, lighting, keyboard and power of Acer gaming laptops.
//! Aster speaks to its Windows service over the pipe its own app uses: JSON-RPC 2.0, `Content-Length` framed.
//! Every change reads the settings, alters one value and writes the group back, so what Aster does not know survives.
//!
//! None of it starts on another PC: Aster looks for the service only on an Acer Nitro or Predator, and the widget
//! stays hidden when OpenSense itself finds no Acer gaming firmware there.
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

/// What the service answers when its pipe speaks a language Aster knows (`PROTOCOL_VERSION`).
const PROTOCOL: i64 = 5;
const FAN_STEP: i64 = 10;
/// OpenSense's own first colour.
const FIRST_COLOR: &str = "#FF3B30";
/// The service looks at the laptop once a second.
#[cfg(windows)]
const NEXT_READING: std::time::Duration = std::time::Duration::from_millis(1200);
const NOT_READY: &str = "OpenSense is not ready";
const NOT_OFFERED: &str = "This laptop does not offer this setting";
const REFUSED: &str = "The laptop refused this change";

#[derive(Debug, Default, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    installed: bool,
    ready: bool,
    problem: Option<&'static str>,
    telemetry: Option<Telemetry>,
    controls: Option<Controls>,
}

#[derive(Debug, Default, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Telemetry {
    cpu: Option<f64>,
    gpu: Option<f64>,
    gpu_asleep: bool,
    fans: Vec<Fan>,
    on_ac_power: bool,
    battery: Option<i64>,
    failsafe: bool,
}

#[derive(Debug, Default, Serialize, Clone, PartialEq)]
struct Fan { id: String, rpm: Option<i64> }

#[derive(Debug, Default, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Boost { id: String, percent: i64, curve: bool }

/// Only what this laptop has: anything else is left out, and the widget does not show it.
#[derive(Debug, Default, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Controls {
    fan_mode: Option<String>,
    boosts: Vec<Boost>,
    anti_throttle: Option<bool>,
    cool_boost: Option<bool>,
    operating_mode: Option<Pick>,
    gpu_mode: Option<Pick>,
    lights: Vec<Light>,
    backlight_auto_off: Option<bool>,
    windows_key: Option<bool>,
    lcd_overdrive: Option<bool>,
    fn_lock: Option<bool>,
    charge_limit: Option<bool>,
    usb_charging: Option<bool>,
    usb_floor: Option<i64>,
    boot_animation: Option<bool>,
    /// Whether the fans are running backwards to clean themselves now.
    dust_defender: Option<bool>,
    /// Whether the battery is being calibrated now.
    calibration: Option<bool>,
}

#[derive(Debug, Default, Serialize, Clone, PartialEq)]
struct Pick { value: String, options: Vec<String> }

#[derive(Debug, Default, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Light {
    id: String,
    location: String,
    effect: String,
    /// Empty when the light only has a brightness.
    effects: Vec<String>,
    brightness: i64,
    levels: Vec<i64>,
    speed: Option<[i64; 3]>,
    direction: Option<Pick>,
    color: Option<String>,
    random: Option<bool>,
}

/// One change from the widget.
#[derive(Debug, Deserialize, Clone, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Change {
    FanMode { value: String },
    FanBoost { fan: String, value: i64 },
    FanCurve { fan: String, value: bool },
    AntiThrottle { value: bool },
    CoolBoost { value: bool },
    OperatingMode { value: String },
    GpuMode { value: String },
    BacklightAutoOff { value: bool },
    WindowsKey { value: bool },
    LcdOverdrive { value: bool },
    FnLock { value: bool },
    ChargeLimit { value: bool },
    UsbCharging { value: bool },
    UsbFloor { value: i64 },
    LightEffect { light: String, value: String },
    LightBrightness { light: String, value: i64 },
    LightSpeed { light: String, value: i64 },
    LightDirection { light: String, value: String },
    LightColor { light: String, value: String },
    LightRandom { light: String, value: bool },
    BootAnimation { value: bool },
    DustDefender,
    Calibration { value: bool },
}

/// The laptops OpenSense is made for, by the names their firmware gives: «Acer», «Nitro AN515-45».
fn made_for(manufacturer: &str, product: &str) -> bool {
    manufacturer.trim().to_ascii_lowercase().split(|c: char| !c.is_alphanumeric()).next() == Some("acer")
        && product.to_ascii_lowercase().split(|c: char| !c.is_alphanumeric()).any(|word| matches!(word, "nitro" | "predator"))
}

/// Whether this PC is one of them. It is read once: the laptop does not change while Aster runs.
#[cfg(windows)]
fn compatible_laptop() -> bool {
    static COMPATIBLE: std::sync::LazyLock<bool> = std::sync::LazyLock::new(|| {
        let bios = winreg::RegKey::predef(winreg::enums::HKEY_LOCAL_MACHINE).open_subkey(r"HARDWARE\DESCRIPTION\System\BIOS");
        let read = |name: &str| bios.as_ref().ok().and_then(|key| key.get_value::<String, _>(name).ok()).unwrap_or_default();
        made_for(&read("SystemManufacturer"), &read("SystemProductName"))
    });
    *COMPATIBLE
}

/// How the service's answer to a call says that it worked.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Answer { Nothing, True, Started }

#[derive(Debug, PartialEq)]
struct Call { method: &'static str, params: Value, answer: Answer }

fn yes(value: &Value) -> bool { value.as_bool().unwrap_or(false) }
fn text(value: &Value) -> Option<String> { value.as_str().map(str::to_owned) }
fn names(value: &Value) -> Vec<String> { value.as_array().into_iter().flatten().filter_map(text).collect() }
/// What the person chose, or what the laptop had when the service started.
fn chosen(settings: &Value, reported: &Value) -> bool { settings.as_bool().or(reported.as_bool()).unwrap_or(false) }

/// The fans whose speed can be raised.
fn driven_fans(snapshot: &Value) -> Vec<String> {
    snapshot["Capabilities"]["Fans"].as_array().into_iter().flatten()
        .filter(|fan| fan["GroupBit"].is_number() && fan["SpeedId"].is_number())
        .filter_map(|fan| text(&fan["Id"])).collect()
}

/// Which operating modes the power supply allows now: OpenSense's own rules (`control::mode_policy::allowed`).
fn allowed_modes(snapshot: &Value) -> Vec<String> {
    let caps = &snapshot["Capabilities"];
    let short: &[&str] = match snapshot["Latest"]["PowerLimit"].as_str() {
        None | Some("None") => return names(&caps["OperatingModes"]),
        Some("Battery") if caps["ModeRules"].as_str().unwrap_or("Gaming") == "Gaming" => &["Eco", "Quiet", "Balanced"],
        _ => &["Quiet", "Balanced"],
    };
    names(&caps["OperatingModes"]).into_iter().filter(|mode| short.contains(&mode.as_str())).collect()
}

/// What a light shows: the person's choice, else what it showed when the service started.
/// Lights on USB and HID cannot be read: until they are set, this is what OpenSense itself starts from (`LightingSettings.For`),
/// colours included, because a light is always written whole.
fn light_settings(snapshot: &Value, info: &Value, id: &str) -> Value {
    [&snapshot["Settings"]["Lighting"]["Devices"][id], &snapshot["Lighting"][id]].into_iter().find(|value| value.is_object())
        .cloned().unwrap_or_else(|| {
            let zones = info["Zones"].as_i64().unwrap_or(1).clamp(1, 64) as usize;
            let top = info["BrightnessLevels"].as_array().and_then(|levels| levels.last()).and_then(Value::as_i64).unwrap_or(100);
            json!({ "Effect": "Static", "Brightness": top, "Speed": 5, "Direction": "Right", "EffectColor": FIRST_COLOR,
                "Zones": vec![json!({ "On": true, "Color": FIRST_COLOR }); zones] })
        })
}

fn light_info<'a>(snapshot: &'a Value, id: &str) -> Option<&'a Value> {
    snapshot["Capabilities"]["Lights"].as_array()?.iter().find(|light| light["Id"].as_str() == Some(id))
}

fn effect_traits<'a>(info: &'a Value, effect: &str) -> Option<&'a Value> {
    info["Effects"].as_array()?.iter().find(|entry| entry["Effect"].as_str() == Some(effect))
}

/// One colour in the widget, whatever the light: the effect's, or the one of its zones.
fn has_color(info: &Value, effect: &str) -> bool {
    match effect_traits(info, effect) {
        Some(entry) => yes(&entry["Color"]),
        None => effect == "Static" && info["Zones"].as_i64().unwrap_or(0) > 0,
    }
}

fn light(snapshot: &Value, info: &Value) -> Option<Light> {
    let id = text(&info["Id"])?;
    let now = light_settings(snapshot, info, &id);
    let effect = text(&now["Effect"]).unwrap_or_else(|| "Static".into());
    let mut effects = names(&Value::Array(info["Effects"].as_array().into_iter().flatten().map(|entry| entry["Effect"].clone()).collect()));
    // Colours key by key are drawn in OpenSense itself.
    effects.retain(|name| name != "PerKey" || *name == effect);
    if !effects.is_empty() && !effects.iter().any(|name| name == "Static") { effects.insert(0, "Static".into()); }
    let traits = effect_traits(info, &effect);
    let directions = traits.map(|entry| names(&entry["Directions"])).unwrap_or_default();
    let color = has_color(info, &effect).then(|| if effect == "Static" { text(&now["Zones"][0]["Color"]) } else { text(&now["EffectColor"]) })
        .map(|value| value.unwrap_or_else(|| "#FFFFFF".into()));
    Some(Light {
        location: text(&info["Location"]).unwrap_or_else(|| id.clone()),
        brightness: now["Brightness"].as_i64().unwrap_or(100),
        levels: info["BrightnessLevels"].as_array().into_iter().flatten().filter_map(Value::as_i64).collect(),
        speed: traits.filter(|entry| yes(&entry["Speed"])).map(|entry| {
            let (min, max) = (entry["MinSpeed"].as_i64().unwrap_or(1), entry["MaxSpeed"].as_i64().unwrap_or(9));
            [now["Speed"].as_i64().unwrap_or(5).clamp(min, max.max(min)), min, max]
        }),
        direction: (!directions.is_empty()).then(|| Pick { value: text(&now["Direction"]).unwrap_or_default(), options: directions }),
        random: traits.filter(|entry| yes(&entry["RandomColor"])).map(|_| yes(&now["RandomColor"])),
        id, effect, effects, color,
    })
}

/// What the widget shows. The rest of the snapshot, the laptop's serial number with it, stays here.
fn status_of(snapshot: &Value) -> Status {
    let mut status = Status { installed: true, ..Default::default() };
    if snapshot["ProtocolVersion"].as_i64() != Some(PROTOCOL) {
        status.problem = Some("This version of OpenSense is not supported yet");
        return status;
    }
    match snapshot["State"].as_str() {
        Some("Ready") => {}
        // No Acer gaming firmware here: as good as not installed.
        Some("Unsupported") => return Status::default(),
        Some("Starting") => { status.problem = Some("OpenSense is starting"); return status; }
        _ => { status.problem = Some(NOT_READY); return status; }
    }
    status.ready = true;
    let (caps, settings, latest, firmware) = (&snapshot["Capabilities"], &snapshot["Settings"], &snapshot["Latest"], &snapshot["Firmware"]);
    let (profile, keys, power, reported) = (&settings["Profile"], &settings["Keyboard"], &settings["Power"], &snapshot["Keyboard"]);
    if latest.is_object() {
        status.telemetry = Some(Telemetry {
            cpu: latest["CpuTemperature"].as_f64(), gpu: latest["GpuTemperature"].as_f64(), gpu_asleep: yes(&latest["GpuAsleep"]),
            fans: latest["Fans"].as_array().into_iter().flatten().filter_map(|fan| Some(Fan { id: text(&fan["Id"])?, rpm: fan["Rpm"].as_i64() })).collect(),
            on_ac_power: yes(&latest["OnAcPower"]), battery: latest["Battery"]["Percent"].as_i64(), failsafe: yes(&latest["Failsafe"]),
        });
    }
    // Quiet and Eco keep the fans on automatic, and so does their cleaning: a choice would do nothing.
    let held = latest["FanLock"].is_string() || matches!(latest["OperatingMode"].as_str(), Some("Quiet" | "Eco"));
    let fans = if held { Vec::new() } else { driven_fans(snapshot) };
    let keyboard = |capability: &str, name: &str| yes(&caps["Keyboard"][capability]).then(|| chosen(&keys[name], &reported[name]));
    let usb = if power["UsbCharging"].is_object() { &power["UsbCharging"] } else { &firmware["UsbCharging"] };
    let usb_on = yes(&caps["UsbCharging"]).then(|| yes(&usb["On"]));
    let modes = allowed_modes(snapshot);
    status.controls = Some(Controls {
        fan_mode: (!fans.is_empty()).then(|| text(&profile["Mode"]).unwrap_or_else(|| "Auto".into())),
        anti_throttle: (!fans.is_empty()).then(|| profile["AutoBoost"].as_bool().unwrap_or(true)),
        boosts: fans.into_iter().map(|id| Boost { percent: profile["Manual"][&id]["Percent"].as_i64().unwrap_or(30),
            curve: yes(&profile["Manual"][&id]["UseCurve"]), id }).collect(),
        cool_boost: yes(&caps["CoolBoost"]).then(|| profile["CoolBoost"].as_bool().or(latest["CoolBoost"].as_bool())
            .or(firmware["CoolBoost"].as_bool()).unwrap_or(false)),
        operating_mode: (!modes.is_empty()).then(|| Pick {
            value: text(&latest["OperatingMode"]).or_else(|| text(&firmware["OperatingMode"])).unwrap_or_default(), options: modes }),
        gpu_mode: yes(&caps["GpuModeSwitch"]).then(|| Pick { value: text(&firmware["GpuMode"]).unwrap_or_default(), options: gpu_modes(caps) }),
        lights: caps["Lights"].as_array().into_iter().flatten().filter_map(|info| light(snapshot, info)).collect(),
        backlight_auto_off: keyboard("BacklightAutoOff", "BacklightAutoOff"),
        // Not known: it works, as OpenSense takes it.
        windows_key: yes(&caps["Keyboard"]["WindowsKey"]).then(|| keys["WindowsKey"].as_bool().or(reported["WindowsKey"].as_bool()).unwrap_or(true)),
        lcd_overdrive: keyboard("LcdOverdrive", "LcdOverdrive"),
        fn_lock: keyboard("FnLock", "FnLock"),
        charge_limit: yes(&caps["Battery"]["ChargeLimit"]).then(|| chosen(&power["ChargeLimit"], &firmware["ChargeLimit"])),
        usb_floor: usb_on.filter(|on| *on).map(|_| usb["Floor"].as_i64().unwrap_or(30)),
        usb_charging: usb_on,
        boot_animation: yes(&caps["BootAnimation"]).then(|| yes(&firmware["BootAnimation"])),
        dust_defender: yes(&caps["DustDefender"]).then(|| yes(&latest["DustDefenderRunning"])),
        calibration: yes(&caps["Battery"]["Calibration"]).then(|| latest["Battery"]["CalibrationStarted"].is_string()),
    });
    status
}

fn gpu_modes(caps: &Value) -> Vec<String> {
    let automatic = yes(&caps["GpuModeAutomatic"]).then_some("Automatic");
    ["Hybrid", "Discrete"].into_iter().chain(automatic).map(str::to_owned).collect()
}

fn is_color(value: &str) -> bool {
    value.len() == 7 && value.starts_with('#') && value[1..].bytes().all(|digit| digit.is_ascii_hexdigit())
}

/// The call that makes one change, or why this laptop cannot take it. Nothing is sent that it does not list.
fn call_for(snapshot: &Value, change: &Change) -> Result<Call, &'static str> {
    if snapshot["ProtocolVersion"].as_i64() != Some(PROTOCOL) || snapshot["State"].as_str() != Some("Ready") { return Err(NOT_READY); }
    let now = status_of(snapshot).controls.ok_or(NOT_READY)?;
    let settings = &snapshot["Settings"];
    let object = |value: &Value| value.as_object().cloned().unwrap_or_default();
    let offer = |there: bool| if there { Ok(()) } else { Err(NOT_OFFERED) };
    let one = |method, value: Value| Call { method, params: json!([value]), answer: Answer::Nothing };
    let mut profile = object(&settings["Profile"]);
    let with = |mut group: Map<String, Value>, name: &str, value: Value| { group.insert(name.into(), value); Value::Object(group) };
    let keyboard = |there: Option<bool>, name: &str, value: bool| -> Result<Call, &'static str> {
        offer(there.is_some())?;
        Ok(one("SetKeyboardAsync", with(object(&settings["Keyboard"]), name, value.into())))
    };
    Ok(match change {
        Change::FanMode { value } => {
            offer(now.fan_mode.is_some() && ["Auto", "Max", "Custom"].contains(&value.as_str()))?;
            one("SetProfileAsync", with(profile, "Mode", value.clone().into()))
        }
        Change::FanBoost { fan, .. } | Change::FanCurve { fan, .. } => {
            offer(now.boosts.iter().any(|boost| boost.id == *fan))?;
            let mut manual = object(&profile.get("Manual").cloned().unwrap_or_default());
            let mut own = object(&manual.get(fan).cloned().unwrap_or(json!({ "Percent": 30, "UseCurve": false })));
            match change {
                Change::FanBoost { value, .. } => {
                    own.insert("Percent".into(), (value.clamp(&0, &100) / FAN_STEP * FAN_STEP).into());
                    // A speed chosen by hand is the one the fan takes.
                    own.insert("UseCurve".into(), false.into());
                }
                Change::FanCurve { value, .. } => { own.insert("UseCurve".into(), (*value).into()); }
                _ => {}
            }
            manual.insert(fan.clone(), own.into());
            one("SetProfileAsync", with(profile, "Manual", manual.into()))
        }
        Change::AntiThrottle { value } => {
            offer(now.anti_throttle.is_some())?;
            one("SetProfileAsync", with(profile, "AutoBoost", (*value).into()))
        }
        Change::CoolBoost { value } => {
            offer(now.cool_boost.is_some())?;
            one("SetProfileAsync", with(profile, "CoolBoost", (*value).into()))
        }
        Change::OperatingMode { value } => {
            let modes = now.operating_mode.ok_or(NOT_OFFERED)?;
            offer(modes.options.contains(value))?;
            if snapshot["Latest"]["PowerLimit"].as_str() == Some("Battery") {
                return Ok(one("SetProfileAsync", with(profile, "BatteryOperatingMode", value.clone().into())));
            }
            // The Mode key goes back to the mode before Turbo.
            if value == "Turbo" && modes.value != "Turbo" && !modes.value.is_empty() {
                profile.insert("TurboReturnMode".into(), modes.value.into());
            }
            one("SetProfileAsync", with(profile, "OperatingMode", value.clone().into()))
        }
        Change::GpuMode { value } => {
            offer(now.gpu_mode.is_some_and(|mode| mode.options.contains(value)))?;
            Call { answer: Answer::True, ..one("SetGpuModeAsync", value.clone().into()) }
        }
        Change::BacklightAutoOff { value } => keyboard(now.backlight_auto_off, "BacklightAutoOff", *value)?,
        Change::WindowsKey { value } => keyboard(now.windows_key, "WindowsKey", *value)?,
        Change::LcdOverdrive { value } => keyboard(now.lcd_overdrive, "LcdOverdrive", *value)?,
        Change::FnLock { value } => keyboard(now.fn_lock, "FnLock", *value)?,
        Change::ChargeLimit { value } => {
            offer(now.charge_limit.is_some())?;
            one("SetPowerAsync", with(object(&settings["Power"]), "ChargeLimit", (*value).into()))
        }
        Change::UsbCharging { .. } | Change::UsbFloor { .. } => {
            let on = now.usb_charging.ok_or(NOT_OFFERED)?;
            let saved = [&settings["Power"]["UsbCharging"], &snapshot["Firmware"]["UsbCharging"]].into_iter().find(|value| value.is_object());
            let floor = saved.and_then(|value| value["Floor"].as_i64()).filter(|floor| [10, 20, 30].contains(floor)).unwrap_or(30);
            let (on, floor) = match change {
                Change::UsbCharging { value } => (*value, floor),
                Change::UsbFloor { value } if [10, 20, 30].contains(value) => (on, *value),
                _ => return Err(NOT_OFFERED),
            };
            one("SetPowerAsync", with(object(&settings["Power"]), "UsbCharging", json!({ "On": on, "Floor": floor })))
        }
        Change::LightEffect { light, .. } | Change::LightBrightness { light, .. } | Change::LightSpeed { light, .. }
        | Change::LightDirection { light, .. } | Change::LightColor { light, .. } | Change::LightRandom { light, .. } =>
            one("SetLightingAsync", lighting_with(snapshot, light, change)?),
        Change::BootAnimation { value } => {
            offer(now.boot_animation.is_some())?;
            Call { answer: Answer::True, ..one("SetBootAnimationAsync", (*value).into()) }
        }
        Change::DustDefender => {
            offer(now.dust_defender.is_some())?;
            Call { method: "StartDustDefenderAsync", params: json!([]), answer: Answer::Started }
        }
        Change::Calibration { value } => {
            offer(now.calibration.is_some())?;
            if *value { Call { method: "StartBatteryCalibrationAsync", params: json!([]), answer: Answer::Started } }
            else { Call { method: "StopBatteryCalibrationAsync", params: json!([]), answer: Answer::Nothing } }
        }
    })
}

/// The lighting settings with one light changed.
fn lighting_with(snapshot: &Value, id: &str, change: &Change) -> Result<Value, &'static str> {
    let info = light_info(snapshot, id).ok_or(NOT_OFFERED)?;
    let shown = light(snapshot, info).ok_or(NOT_OFFERED)?;
    let mut own = light_settings(snapshot, info, id);
    match change {
        Change::LightEffect { value, .. } if shown.effects.contains(value) => {
            own["Effect"] = value.clone().into();
            // Every effect has its own range and its own directions.
            if let Some(entry) = effect_traits(info, value) {
                let (min, max) = (entry["MinSpeed"].as_i64().unwrap_or(1), entry["MaxSpeed"].as_i64().unwrap_or(9));
                own["Speed"] = own["Speed"].as_i64().unwrap_or(5).clamp(min, max.max(min)).into();
                let directions = names(&entry["Directions"]);
                if !directions.is_empty() && !own["Direction"].as_str().is_some_and(|now| directions.iter().any(|name| name == now)) {
                    own["Direction"] = directions[0].clone().into();
                }
            }
        }
        Change::LightBrightness { value, .. } if shown.levels.contains(value) => own["Brightness"] = (*value).into(),
        Change::LightSpeed { value, .. } if shown.speed.is_some_and(|[_, min, max]| (min..=max).contains(value)) => own["Speed"] = (*value).into(),
        Change::LightDirection { value, .. } if shown.direction.as_ref().is_some_and(|pick| pick.options.contains(value)) =>
            own["Direction"] = value.clone().into(),
        Change::LightColor { value, .. } if shown.color.is_some() && is_color(value) => {
            if shown.effect == "Static" {
                let zones = info["Zones"].as_i64().unwrap_or(1).clamp(1, 64) as usize;
                own["Zones"] = json!(vec![json!({ "On": true, "Color": value }); zones]);
            } else {
                own["EffectColor"] = value.clone().into();
                if shown.random.is_some() { own["RandomColor"] = false.into(); }
            }
        }
        Change::LightRandom { value, .. } if shown.random.is_some() => own["RandomColor"] = (*value).into(),
        _ => return Err(NOT_OFFERED),
    }
    let mut lighting = snapshot["Settings"]["Lighting"].as_object().cloned().unwrap_or_default();
    let mut devices = lighting.get("Devices").and_then(Value::as_object).cloned().unwrap_or_default();
    devices.insert(id.to_owned(), own);
    lighting.insert("Devices".into(), devices.into());
    Ok(lighting.into())
}

fn judge(answer: Answer, result: &Value) -> Result<(), &'static str> {
    match (answer, result.as_str()) {
        (Answer::Nothing, _) => Ok(()),
        (Answer::True, _) => if yes(result) { Ok(()) } else { Err(REFUSED) },
        (Answer::Started, Some("Started" | "Running" | "AlreadyRunning")) => Ok(()),
        (Answer::Started, Some("Busy")) => Err("The laptop is too busy for this now. Try again later"),
        (Answer::Started, Some("NeedsAc")) => Err("Plug in the charger first"),
        (Answer::Started, _) => Err(REFUSED),
    }
}

#[cfg(windows)]
mod pipe {
    use super::*;
    use std::{os::windows::io::AsRawHandle, time::Duration};
    use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
    use tokio::net::windows::named_pipe::{ClientOptions, NamedPipeClient};

    const NAME: &str = r"\\.\pipe\OpenSense";
    const PATIENCE: Duration = Duration::from_secs(8);
    const MAX_MESSAGE: u64 = 4 * 1024 * 1024;

    pub(super) fn installed() -> bool {
        winreg::RegKey::predef(winreg::enums::HKEY_LOCAL_MACHINE)
            .open_subkey(r"SYSTEM\CurrentControlSet\Services\OpenSense").is_ok()
    }

    /// Only the service can own the pipe as LocalSystem: a program that made it first is not OpenSense.
    fn owned_by_system(pipe: &NamedPipeClient) -> bool {
        use windows_sys::Win32::{
            Foundation::LocalFree,
            Security::{Authorization::{GetSecurityInfo, SE_KERNEL_OBJECT}, IsWellKnownSid, WinLocalSystemSid, OWNER_SECURITY_INFORMATION},
        };
        let (mut owner, mut descriptor) = (std::ptr::null_mut(), std::ptr::null_mut());
        // The owner points into the descriptor, which is freed after it is read.
        unsafe {
            let read = GetSecurityInfo(pipe.as_raw_handle(), SE_KERNEL_OBJECT, OWNER_SECURITY_INFORMATION,
                &mut owner, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), &mut descriptor);
            let system = read == 0 && !owner.is_null() && IsWellKnownSid(owner, WinLocalSystemSid) != 0;
            if !descriptor.is_null() { LocalFree(descriptor); }
            system
        }
    }

    /// Windows' own words go in the log: they would mean nothing on the widget.
    fn unheard(error: impl std::fmt::Display) -> String {
        // Read every two seconds: the same failure is written once.
        static LAST: std::sync::Mutex<String> = std::sync::Mutex::new(String::new());
        let (text, mut last) = (error.to_string(), LAST.lock().unwrap_or_else(|held| held.into_inner()));
        if *last != text {
            crate::log::warn(&format!("opensense: {text}"));
            *last = text;
        }
        NOT_READY.into()
    }

    pub(super) struct Service { pipe: BufReader<NamedPipeClient>, id: u64 }

    impl Service {
        /// `None`: the service is not running.
        pub(super) async fn connect() -> Result<Option<Self>, String> {
            const PIPE_BUSY: i32 = 231;
            for _ in 0..20 {
                // The options identify Aster to the other side and never let it act as the person.
                match ClientOptions::new().open(NAME) {
                    Ok(pipe) if owned_by_system(&pipe) => return Ok(Some(Self { pipe: BufReader::new(pipe), id: 0 })),
                    Ok(_) => return Err("Another program is posing as OpenSense".into()),
                    Err(error) if error.raw_os_error() == Some(PIPE_BUSY) => tokio::time::sleep(Duration::from_millis(50)).await,
                    Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
                    Err(error) => return Err(unheard(error)),
                }
            }
            Err(NOT_READY.into())
        }

        pub(super) async fn call(&mut self, method: &str, params: Value) -> Result<Value, String> {
            tokio::time::timeout(PATIENCE, self.exchange(method, params)).await.map_err(|_| NOT_READY.to_owned())?
        }

        async fn exchange(&mut self, method: &str, params: Value) -> Result<Value, String> {
            self.id += 1;
            let message = frame(&json!({ "jsonrpc": "2.0", "id": self.id, "method": method, "params": params }));
            self.pipe.get_mut().write_all(&message).await.map_err(unheard)?;
            loop {
                // Its events come on the same pipe: they have no id.
                let answer = read_message(&mut self.pipe).await?;
                if answer["id"].as_u64() != Some(self.id) { continue; }
                if let Some(error) = answer.get("error").filter(|error| !error.is_null()) {
                    crate::log::warn(&format!("opensense: {method} failed: {}", error["message"].as_str().unwrap_or("no reason")));
                    return Err(REFUSED.into());
                }
                return Ok(answer["result"].clone());
            }
        }
    }

    pub(super) fn frame(message: &Value) -> Vec<u8> {
        let body = message.to_string();
        format!("Content-Length: {}\r\n\r\n{body}", body.len()).into_bytes()
    }

    pub(super) async fn read_message(pipe: &mut (impl tokio::io::AsyncBufRead + Unpin)) -> Result<Value, String> {
        let mut length = None;
        for _ in 0..32 {
            let mut line = Vec::new();
            let read = (&mut *pipe).take(8 * 1024).read_until(b'\n', &mut line).await.map_err(unheard)?;
            if read == 0 || !line.ends_with(b"\n") { return Err(NOT_READY.into()); }
            let line = String::from_utf8_lossy(&line);
            let line = line.trim_end();
            if line.is_empty() {
                let length = length.filter(|length| *length <= MAX_MESSAGE).ok_or(NOT_READY)?;
                let mut body = Vec::new();
                (&mut *pipe).take(length).read_to_end(&mut body).await.map_err(unheard)?;
                return serde_json::from_slice(&body).map_err(unheard);
            }
            if let Some((name, value)) = line.split_once(':') {
                if name.trim().eq_ignore_ascii_case("Content-Length") { length = value.trim().parse::<u64>().ok(); }
            }
        }
        Err(NOT_READY.into())
    }
}

/// What the laptop has and does now. `installed: false` hides the widget, as on every PC that is not a compatible laptop.
#[tauri::command]
pub async fn opensense_status() -> Result<Status, String> {
    #[cfg(windows)]
    {
        if !compatible_laptop() { return Ok(Status::default()); }
        let Some(mut service) = pipe::Service::connect().await? else {
            let installed = pipe::installed();
            return Ok(Status { installed, problem: installed.then_some("The OpenSense service is not running"), ..Default::default() });
        };
        Ok(status_of(&service.call("GetSnapshotAsync", json!([])).await?))
    }
    #[cfg(not(windows))]
    Ok(Status::default())
}

/// Makes one change and answers with the state after it.
#[tauri::command]
pub async fn opensense_set(change: Change) -> Result<Status, String> {
    #[cfg(windows)]
    {
        if !compatible_laptop() { return Err(NOT_OFFERED.into()); }
        // Two changes at once would each write the settings without the other's.
        static ONE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
        let _one = ONE.lock().await;
        let mut service = pipe::Service::connect().await?.ok_or("The OpenSense service is not running")?;
        let snapshot = service.call("GetSnapshotAsync", json!([])).await?;
        let call = call_for(&snapshot, &change)?;
        let answer = service.call(call.method, call.params).await?;
        judge(call.answer, &answer)?;
        // These are told by the next reading: asked at once, the old value would come back.
        if matches!(change, Change::OperatingMode { .. } | Change::DustDefender | Change::Calibration { .. }) { tokio::time::sleep(NEXT_READING).await; }
        Ok(status_of(&service.call("GetSnapshotAsync", json!([])).await?))
    }
    #[cfg(not(windows))]
    { let _ = change; Err(NOT_OFFERED.into()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A laptop as OpenSense 0.3.6 describes it, with what the tests read.
    fn snapshot() -> Value {
        json!({
            "ProtocolVersion": 5, "State": "Ready", "SerialNumber": "NOT-FOR-THE-WIDGET",
            "Capabilities": {
                "Fans": [{ "Id": "Cpu", "GroupBit": 0, "SpeedId": 1 }, { "Id": "Gpu", "GroupBit": 3, "SpeedId": 4 }, { "Id": "System", "GroupBit": null, "SpeedId": null }],
                "CoolBoost": true, "OperatingModes": ["Quiet", "Balanced", "Performance", "Turbo", "Eco"], "ModeRules": "Gaming",
                "GpuModeSwitch": false, "UsbCharging": true, "BootAnimation": true, "DustDefender": false,
                "Keyboard": { "BacklightAutoOff": true, "WindowsKey": true, "LcdOverdrive": false, "FnLock": false },
                "Battery": { "ChargeLimit": true, "Calibration": true },
                "Lights": [{ "Id": "Keyboard", "Location": "Keyboard", "Zones": 4, "BrightnessLevels": [0, 25, 50, 75, 100], "Effects": [
                    { "Effect": "Breathing", "Color": true, "Speed": true, "MinSpeed": 1, "MaxSpeed": 9, "Directions": [], "RandomColor": false },
                    { "Effect": "Wave", "Color": false, "Speed": true, "MinSpeed": 1, "MaxSpeed": 3, "Directions": ["Left", "Right"], "RandomColor": false }] }]
            },
            "Firmware": { "ChargeLimit": false, "UsbCharging": { "On": false, "Floor": 20 }, "BootAnimation": false },
            "Keyboard": { "BacklightAutoOff": false, "WindowsKey": true },
            "Lighting": { "Keyboard": { "Effect": "Static", "Brightness": 100, "Speed": 5, "Direction": "Up", "EffectColor": "#FF3B30", "Zones": [{ "On": true, "Color": "#BF5AF2" }] } },
            "Settings": {
                "Version": 3,
                "Profile": { "Mode": "Auto", "AutoBoost": true, "Manual": { "Cpu": { "Percent": 30, "UseCurve": true } }, "CoolBoost": false,
                    "OperatingMode": "Balanced", "BatteryOperatingMode": null, "SomethingNew": { "kept": 1 } },
                "Keyboard": { "WindowsKey": null, "FnLock": null }, "Lighting": { "Devices": { "Logo": { "Brightness": 50 } } },
                "Power": { "ChargeLimit": null, "UsbCharging": null }
            },
            "Latest": { "CpuTemperature": 92, "GpuTemperature": 56, "GpuAsleep": false, "Fans": [{ "Id": "Cpu", "Rpm": 4109 }], "OperatingMode": "Balanced",
                "CoolBoost": false, "OnAcPower": true, "PowerLimit": "None", "Failsafe": false, "Battery": { "Percent": 80, "CalibrationStarted": null } }
        })
    }

    #[test]
    fn shows_only_what_the_laptop_has_and_never_its_serial_number() {
        let status = status_of(&snapshot());
        let controls = status.controls.clone().unwrap();
        assert!(status.ready);
        assert_eq!(controls.boosts.iter().map(|boost| boost.id.as_str()).collect::<Vec<_>>(), ["Cpu", "Gpu"]);
        assert_eq!((controls.windows_key, controls.lcd_overdrive, controls.dust_defender), (Some(true), None, None));
        assert_eq!((controls.usb_charging, controls.usb_floor, controls.gpu_mode), (Some(false), None, None));
        assert_eq!(controls.lights[0].effects, ["Static", "Breathing", "Wave"]);
        assert_eq!(controls.lights[0].color.as_deref(), Some("#BF5AF2"));
        assert!(!serde_json::to_string(&status).unwrap().contains("NOT-FOR-THE-WIDGET"));
    }

    #[test]
    fn only_a_nitro_or_a_predator_starts_it() {
        for (manufacturer, product) in [("Acer", "Nitro AN515-45"), ("Acer", "Nitro 5 AN515-57"), ("ACER ", "Predator PH315-53"), ("Acer Inc.", "Predator Helios 16")] {
            assert!(made_for(manufacturer, product), "{manufacturer} {product}");
        }
        for (manufacturer, product) in [("Acer", "Aspire A515-56"), ("Acer", "Nitrogen X"), ("Sapphire", "Nitro+ B650I"), ("ASUSTeK COMPUTER INC.", "ROG Ally"), ("", "")] {
            assert!(!made_for(manufacturer, product), "{manufacturer} {product}");
        }
        // The service runs, but without the firmware it needs: the widget is not shown.
        let mut other = snapshot();
        other["State"] = "Unsupported".into();
        assert_eq!(status_of(&other), Status::default());
        assert_eq!(call_for(&other, &Change::FanMode { value: "Max".into() }), Err(NOT_READY));
    }

    #[test]
    fn a_service_it_does_not_understand_is_left_alone() {
        for (field, value) in [("ProtocolVersion", json!(6)), ("State", json!("Starting"))] {
            let mut other = snapshot();
            other[field] = value;
            let status = status_of(&other);
            assert!(!status.ready && status.problem.is_some() && status.controls.is_none());
            assert_eq!(call_for(&other, &Change::FanMode { value: "Max".into() }), Err(NOT_READY));
        }
    }

    #[test]
    fn a_change_keeps_every_other_setting() {
        let call = call_for(&snapshot(), &Change::FanMode { value: "Max".into() }).unwrap();
        assert_eq!(call.method, "SetProfileAsync");
        let mut expected = snapshot()["Settings"]["Profile"].clone();
        expected["Mode"] = "Max".into();
        assert_eq!(call.params, json!([expected]));

        let call = call_for(&snapshot(), &Change::ChargeLimit { value: true }).unwrap();
        assert_eq!(call.params, json!([{ "ChargeLimit": true, "UsbCharging": null }]));
        let call = call_for(&snapshot(), &Change::UsbCharging { value: true }).unwrap();
        assert_eq!(call.params, json!([{ "ChargeLimit": null, "UsbCharging": { "On": true, "Floor": 20 } }]));
    }

    #[test]
    fn a_fan_speed_goes_in_steps_and_leaves_the_curve() {
        let call = call_for(&snapshot(), &Change::FanBoost { fan: "Cpu".into(), value: 87 }).unwrap();
        assert_eq!(call.params[0]["Manual"]["Cpu"], json!({ "Percent": 80, "UseCurve": false }));
        let call = call_for(&snapshot(), &Change::FanBoost { fan: "Gpu".into(), value: 900 }).unwrap();
        assert_eq!(call.params[0]["Manual"]["Gpu"]["Percent"], 100);
        assert_eq!(call.params[0]["Manual"]["Cpu"], json!({ "Percent": 30, "UseCurve": true }));
        assert_eq!(call_for(&snapshot(), &Change::FanBoost { fan: "System".into(), value: 50 }), Err(NOT_OFFERED));
    }

    #[test]
    fn fans_the_laptop_keeps_on_automatic_are_not_offered() {
        let mut quiet = snapshot();
        quiet["Latest"]["FanLock"] = "QuietMode".into();
        let controls = status_of(&quiet).controls.unwrap();
        assert!(controls.fan_mode.is_none() && controls.boosts.is_empty() && controls.anti_throttle.is_none());
        assert!(controls.operating_mode.is_some());
        assert_eq!(call_for(&quiet, &Change::FanMode { value: "Max".into() }), Err(NOT_OFFERED));
        quiet["Latest"]["FanLock"] = Value::Null;
        assert!(status_of(&quiet).controls.unwrap().fan_mode.is_some());
        quiet["Latest"]["OperatingMode"] = "Eco".into();
        assert!(status_of(&quiet).controls.unwrap().fan_mode.is_none());
    }

    #[test]
    fn a_light_that_cannot_be_read_is_written_with_its_colours() {
        let mut unread = snapshot();
        unread["Lighting"] = Value::Null;
        assert_eq!(status_of(&unread).controls.unwrap().lights[0].color.as_deref(), Some(FIRST_COLOR));
        let call = call_for(&unread, &Change::LightBrightness { light: "Keyboard".into(), value: 50 }).unwrap();
        let written = &call.params[0]["Devices"]["Keyboard"];
        assert_eq!((&written["Brightness"], &written["EffectColor"], written["Zones"].as_array().map(Vec::len)), (&json!(50), &json!(FIRST_COLOR), Some(4)));
    }

    #[test]
    fn a_windows_key_nobody_can_read_works() {
        let mut unread = snapshot();
        unread["Keyboard"] = Value::Null;
        assert_eq!(status_of(&unread).controls.unwrap().windows_key, Some(true));
    }

    #[test]
    fn nothing_the_laptop_does_not_list_is_sent() {
        for change in [Change::FanMode { value: "Off".into() }, Change::GpuMode { value: "Discrete".into() }, Change::DustDefender,
            Change::LcdOverdrive { value: true }, Change::UsbFloor { value: 5 }, Change::LightBrightness { light: "Keyboard".into(), value: 33 },
            Change::LightEffect { light: "Keyboard".into(), value: "Disco".into() }, Change::LightColor { light: "Keyboard".into(), value: "red".into() },
            Change::LightBrightness { light: "Logo".into(), value: 50 }] {
            assert_eq!(call_for(&snapshot(), &change), Err(NOT_OFFERED), "{change:?}");
        }
    }

    #[test]
    fn the_operating_mode_follows_the_power_supply() {
        let turbo = Change::OperatingMode { value: "Turbo".into() };
        let call = call_for(&snapshot(), &turbo).unwrap();
        assert_eq!((&call.params[0]["OperatingMode"], &call.params[0]["TurboReturnMode"]), (&json!("Turbo"), &json!("Balanced")));

        let mut battery = snapshot();
        battery["Latest"]["PowerLimit"] = "Battery".into();
        assert_eq!(call_for(&battery, &turbo), Err(NOT_OFFERED));
        let call = call_for(&battery, &Change::OperatingMode { value: "Eco".into() }).unwrap();
        assert_eq!((&call.params[0]["OperatingMode"], &call.params[0]["BatteryOperatingMode"]), (&json!("Balanced"), &json!("Eco")));
        battery["Latest"]["PowerLimit"] = "Adapter".into();
        assert_eq!(allowed_modes(&battery), ["Quiet", "Balanced"]);
    }

    #[test]
    fn a_light_changes_alone_and_within_its_effect() {
        let call = call_for(&snapshot(), &Change::LightEffect { light: "Keyboard".into(), value: "Wave".into() }).unwrap();
        let devices = &call.params[0]["Devices"];
        assert_eq!(devices["Logo"], json!({ "Brightness": 50 }));
        assert_eq!((&devices["Keyboard"]["Effect"], &devices["Keyboard"]["Speed"], &devices["Keyboard"]["Direction"]), (&json!("Wave"), &json!(3), &json!("Left")));
        let call = call_for(&snapshot(), &Change::LightColor { light: "Keyboard".into(), value: "#112233".into() }).unwrap();
        assert_eq!(call.params[0]["Devices"]["Keyboard"]["Zones"].as_array().unwrap().len(), 4);
    }

    #[test]
    fn answers_say_whether_the_laptop_took_it() {
        assert!(judge(Answer::Nothing, &Value::Null).is_ok());
        assert!(judge(Answer::True, &json!(false)).is_err());
        assert!(judge(Answer::Started, &json!("Started")).is_ok());
        assert_eq!(judge(Answer::Started, &json!("NeedsAc")), Err("Plug in the charger first"));
    }

    #[cfg(windows)]
    #[test]
    fn messages_are_framed_both_ways() {
        let read = |bytes: &[u8], times: usize| tauri::async_runtime::block_on(async {
            let mut reader = tokio::io::BufReader::new(bytes);
            let mut last = Err(String::new());
            for _ in 0..times { last = pipe::read_message(&mut reader).await; }
            last
        });
        let sent = json!({ "id": 1, "text": "città" });
        let mut bytes = pipe::frame(&sent);
        bytes.extend(pipe::frame(&json!({ "id": 2 })));
        assert_eq!(read(&bytes, 1).unwrap(), sent);
        assert_eq!(read(&bytes, 2).unwrap()["id"], 2);
        assert!(read(&bytes, 3).is_err());
        assert!(read(b"Content-Length: 99999999999\r\n\r\n{}", 1).is_err());
    }

    /// Reads this PC's own OpenSense, changing nothing: `cargo test opensense_live -- --ignored --nocapture`.
    #[cfg(windows)]
    #[test]
    #[ignore = "needs OpenSense installed"]
    fn opensense_live_status() {
        println!("{}", serde_json::to_string_pretty(&tauri::async_runtime::block_on(opensense_status()).unwrap()).unwrap());
    }
}
