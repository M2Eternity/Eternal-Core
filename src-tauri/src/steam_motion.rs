// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! Andrea, 30 Dec: «rendi compatibile lo Steam controller anche con gli emulatori … e importalo anche con i sensori di
//! movimento, se possibile».
//!
//! In an emulated game the Steam Controller is an Xbox pad, and an Xbox pad has no motion. Cemu, Dolphin, Eden and
//! Azahar can also read motion from a small server on this PC (the «cemuhook» protocol, version 1001:
//! v1993.github.io/cemuhook-protocol). This is that server: it answers on 127.0.0.1 only, from the start of such a
//! game to its end, and carries motion alone. The buttons stay with the Xbox pad.
//!
//! Where the readings are in the reports, their scale and how the sensors are turned on: SDL's driver for this pad
//! (SDL_hidapi_steam_triton.c, zlib licence).
use std::ffi::c_int;
use std::io::ErrorKind;
use std::net::{Ipv4Addr, SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// Where these emulators look for it by themselves.
const PORT: u16 = 26760;
const VERSION: u16 = 1001;
const ASK_VERSION: u32 = 0x10_0000;
const ASK_PADS: u32 = 0x10_0001;
const ASK_DATA: u32 = 0x10_0002;
/// Azahar and Eden ask again every three seconds, Dolphin every second, Cemu after each reading.
const LISTENS: Duration = Duration::from_secs(8);
/// No new reading for this long: the sensors are off, or the pad is.
const FRESH: Duration = Duration::from_secs(1);
/// How long the reports are watched before the sensors are taken for off.
const LOOK: Duration = Duration::from_millis(80);
/// The setting is written again this often, like the one that quiets the pad's mouse (steam_controller.rs).
const RENEW: Duration = Duration::from_secs(2);
const RETRY: Duration = Duration::from_secs(30);

/// One reading, in the directions of the protocol: g, and degrees a second (pitch, yaw, roll).
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Sample {
    accel: [f32; 3],
    gyro: [f32; 3],
    /// Microseconds since the reading before.
    step: u64,
}

impl Sample {
    /// Core 4.1.0: the same reading as Core's one reader has it, through SDL (rad/s and m/s2; SDL_hidapi_steam_triton.c gives
    /// the pad's x, z and -y): no second reader of the pad.
    pub(crate) fn from_sdl(gyro: [f32; 3], accel: [f32; 3], step: u64) -> Self {
        const G: f32 = 9.80665;
        Sample { accel: accel.map(|value| -value / G), gyro: [gyro[0].to_degrees(), -gyro[1].to_degrees(), -gyro[2].to_degrees()],
            step: if step > 500_000 { 4000 } else { step } }
    }
}

#[test]
fn core_lows_a_reading_through_sdl_is_the_one_aster_reads_itself() {
    // The same raw reading through both: x 1000, y -2000, z 16384 (accelerometer), x 300, y 600, z -900 (gyroscope).
    let mut report = [0u8; 46];
    report[0] = 0x42;
    let mut sensors = Sensors::default();
    let fill = |report: &mut [u8; 46], time: u32, values: [i16; 6]| {
        report[30..34].copy_from_slice(&time.to_le_bytes());
        for (at, value) in values.iter().enumerate() { report[34 + at * 2..36 + at * 2].copy_from_slice(&value.to_le_bytes()); }
    };
    let now = Instant::now();
    fill(&mut report, 1000, [1, 1, 1, 1, 1, 1]);
    assert!(sensors.take(&report, now).is_none());
    fill(&mut report, 5000, [1000, -2000, 16384, 300, 600, -900]);
    let own = sensors.take(&report, now).expect("a new reading");
    let accel = [1000.0f32, 16384.0, 2000.0].map(|value| value / 32768.0 * 2.0 * 9.80665);
    let gyro = [300.0f32, -900.0, -600.0].map(|value| (value / 32768.0 * 2000.0).to_radians());
    let sdl = Sample::from_sdl(gyro, accel, 4000);
    for (left, right) in own.accel.iter().chain(&own.gyro).zip(sdl.accel.iter().chain(&sdl.gyro)) { assert!((left - right).abs() < 0.01, "{own:?} {sdl:?}"); }
    assert_eq!(own.step, sdl.step);
}

/// The sensors of one Steam Controller.
#[derive(Default)]
pub(crate) struct Sensors {
    last: Option<([i16; 6], u32)>,
    /// When the readings last moved. Those of sensors that are on never stand still: they carry noise.
    moved: Option<Instant>,
    /// Aster turned them on, so Aster turns them off.
    ours: bool,
    check_after: Option<Instant>,
    off_after: Option<Instant>,
}

impl Sensors {
    fn on(&self, now: Instant) -> bool { self.moved.is_some_and(|at| now.saturating_duration_since(at) < FRESH) }

    /// The reading in this report, if it has a new one.
    pub(crate) fn take(&mut self, data: &[u8], now: Instant) -> Option<Sample> {
        if data.len() < 46 { return None; }
        let short = |at: usize| i16::from_le_bytes([data[at], data[at + 1]]);
        // Report 0x47 has room for a clock of 16 bits only, in steps of 32 microseconds.
        let coarse = match data[0] { 0x42 | 0x45 => false, 0x47 => true, _ => return None };
        let time = if coarse { u32::from(short(32) as u16) } else { u32::from_le_bytes([data[30], data[31], data[32], data[33]]) };
        let raw: [i16; 6] = std::array::from_fn(|index| short(34 + index * 2));
        if raw == [0; 6] { return None; }
        let (before, at) = self.last.replace((raw, time))?;
        if before != raw { self.moved = Some(now); }
        if at == time || !self.on(now) { return None; }
        let step = if coarse { u64::from((time as u16).wrapping_sub(at as u16)) * 32 } else { u64::from(time.wrapping_sub(at)) };
        let scaled = |index: usize, full: f32| f32::from(raw[index]) / 32768.0 * full;
        // The pad's axes: x to the right, y away from the player, z up. The protocol counts a pad lying flat as -1 g on
        // its own y. Checked against how Cemu, Eden and Azahar turn the same movement read through SDL.
        Some(Sample {
            accel: [-scaled(0, 2.0), -scaled(2, 2.0), scaled(1, 2.0)],
            gyro: [scaled(3, 2000.0), -scaled(5, 2000.0), scaled(4, 2000.0)],
            // A clock that started again.
            step: if step > 500_000 { 4000 } else { step },
        })
    }

    /// On while `wanted`, and then as they were. Sensors that somebody else keeps on (a Steam layout with the gyroscope)
    /// are only read: nothing is written, neither now nor at the end.
    pub(crate) fn switch(&mut self, now: Instant, wanted: bool, send: impl FnOnce(&[u8; 64]) -> c_int) {
        if !wanted {
            self.check_after = None;
            if !self.ours || self.off_after.is_some_and(|at| now < at) { return; }
            if send(&setting(false)) == 64 { *self = Self::default(); } else { self.off_after = Some(now + RETRY); }
            return;
        }
        self.off_after = None;
        let Some(at) = self.check_after else {
            self.check_after = Some(now + LOOK);
            return;
        };
        if now < at { return; }
        self.check_after = Some(now + RENEW);
        // While they answer nothing is written: Steam may have turned them on its own way meanwhile.
        if self.on(now) { return; }
        if send(&setting(true)) == 64 { self.ours = true; } else { self.check_after = Some(now + RETRY); }
    }
}

/// Report ID, set settings, payload size, setting 48 (the sensors), little-endian: accelerometer 8 and gyroscope 16, or off.
fn setting(on: bool) -> [u8; 64] {
    let mut feature = [0; 64];
    feature[..6].copy_from_slice(&[1, 0x87, 3, 48, if on { 0x18 } else { 0 }, 0]);
    feature
}

struct Client { at: SocketAddr, until: Instant }

#[derive(Default)]
struct Told { clients: Vec<Client>, time: u64, number: u32, last: Option<Instant> }

struct Server { socket: UdpSocket, told: Mutex<Told> }

static SERVER: Mutex<Option<Arc<Server>>> = Mutex::new(None);
/// The same, for the loop that reads the pad.
static ACTIVE: AtomicBool = AtomicBool::new(false);

fn server() -> MutexGuard<'static, Option<Arc<Server>>> { SERVER.lock().unwrap_or_else(|error| error.into_inner()) }

pub(crate) fn active() -> bool { ACTIVE.load(Ordering::Acquire) }

/// The server for the emulated game being started; it goes with the game's Xbox pad. False when another program has
/// the port: the game starts as it always did.
pub(crate) fn start() -> bool {
    let mut current = server();
    if current.is_some() { return true; }
    // Windows lets two programs share a port when one listens on every address: that one would go deaf.
    if port_taken() {
        crate::log::info("motion: the port is another program's, the emulator is set up without it");
        return false;
    }
    let made = Server::open(PORT).map(Arc::new).and_then(|made| {
        let served = made.clone();
        std::thread::Builder::new().name("steam-motion".into()).spawn(move || serve(served)).map(|_| made)
    });
    match made {
        Ok(made) => {
            *current = Some(made);
            ACTIVE.store(true, Ordering::Release);
            true
        }
        Err(error) => {
            crate::log::warn(&format!("motion: not available ({:?})", error.kind()));
            false
        }
    }
}

/// An emulator can be told to read it: readings are arriving.
pub(crate) fn ready() -> bool {
    active() && server().as_ref().is_some_and(|server| server.told().live(Instant::now()))
}

/// Wait for the first readings, less than a second: an emulator told of a motion that never comes has a pad in free fall.
pub(crate) fn wait() {
    let at = Instant::now();
    while !ready() && at.elapsed() < Duration::from_millis(800) { std::thread::sleep(Duration::from_millis(10)); }
    if ready() { crate::log::info(&format!("motion: the Steam Controller's sensors are on, ready_ms={}", at.elapsed().as_millis())); }
    else { crate::log::warn("motion: no reading from the Steam Controller, the emulator is set up without it"); }
}

pub(crate) fn publish(sample: &Sample) {
    if let Some(server) = server().as_ref() { server.tell(sample, Instant::now()); }
}

fn port_taken() -> bool {
    use windows_sys::Win32::NetworkManagement::IpHelper::{GetExtendedUdpTable, MIB_UDPROW_OWNER_PID, UDP_TABLE_OWNER_PID};
    const IPV4: u32 = 2;
    let mut size = 0u32;
    unsafe { GetExtendedUdpTable(std::ptr::null_mut(), &mut size, 0, IPV4, UDP_TABLE_OWNER_PID, 0); }
    for _ in 0..3 {
        size = size.saturating_add(4096).min(8 << 20);
        let mut data = vec![0u32; size as usize / 4 + 1];
        if unsafe { GetExtendedUdpTable(data.as_mut_ptr().cast(), &mut size, 0, IPV4, UDP_TABLE_OWNER_PID, 0) } != 0 { continue; }
        let room = (data.len() * 4 - 4) / std::mem::size_of::<MIB_UDPROW_OWNER_PID>();
        let first = unsafe { data.as_ptr().add(1) }.cast::<MIB_UDPROW_OWNER_PID>();
        return (0..(data[0] as usize).min(room)).any(|index| {
            let row = unsafe { first.add(index).read_unaligned() };
            u16::from_be(row.dwLocalPort as u16) == PORT
        });
    }
    false
}

fn serve(made: Arc<Server>) {
    let mut buffer = [0; 128];
    let mut look = Instant::now() + RENEW;
    loop {
        if Instant::now() >= look {
            look = Instant::now() + Duration::from_millis(500);
            // Under the lock: a game starting now either finds this server and keeps it, or makes its own.
            let mut current = server();
            if !crate::dualsense_xbox::emulating() && !crate::eternal::control::steam_motion_wanted() { // Core 4.1.0: or Core Control's own emulated game
                ACTIVE.store(false, Ordering::Release);
                *current = None;
                drop(made);
                return;
            }
        }
        match made.socket.recv_from(&mut buffer) {
            Ok((count, from)) => made.hear(&buffer[..count], from, Instant::now()),
            // Nobody asked, or an emulator closed with a reading on its way.
            Err(error) if matches!(error.kind(), ErrorKind::TimedOut | ErrorKind::WouldBlock | ErrorKind::ConnectionReset) => {}
            Err(_) => std::thread::sleep(Duration::from_millis(50)),
        }
    }
}

impl Told {
    fn live(&self, now: Instant) -> bool { self.last.is_some_and(|at| now.saturating_duration_since(at) < FRESH) }
}

impl Server {
    fn open(port: u16) -> std::io::Result<Self> {
        let socket = UdpSocket::bind((Ipv4Addr::LOCALHOST, port))?;
        socket.set_read_timeout(Some(Duration::from_millis(250)))?;
        Ok(Self { socket, told: Mutex::default() })
    }

    fn told(&self) -> MutexGuard<'_, Told> { self.told.lock().unwrap_or_else(|error| error.into_inner()) }

    fn hear(&self, data: &[u8], from: SocketAddr, now: Instant) {
        let Some((kind, body)) = request(data) else { return; };
        match kind {
            ASK_VERSION => { let _ = self.socket.send_to(&packet(kind, &[VERSION.to_le_bytes()[0], VERSION.to_le_bytes()[1], 0, 0]), from); }
            ASK_PADS => {
                let live = self.told().live(now);
                for slot in asked_pads(body) {
                    let mut info = [0; 12];
                    info[..11].copy_from_slice(&pad(slot, live && slot == 0));
                    let _ = self.socket.send_to(&packet(kind, &info), from);
                }
            }
            ASK_DATA if asks_first_pad(body) => {
                let mut told = self.told();
                let clients = &mut told.clients;
                match clients.iter().position(|client| client.at == from) {
                    Some(at) => clients[at].until = now + LISTENS,
                    None => clients.push(Client { at: from, until: now + LISTENS }),
                }
            }
            _ => {}
        }
    }

    fn tell(&self, sample: &Sample, now: Instant) {
        let mut told = self.told();
        told.last = Some(now);
        told.time += sample.step;
        // One count for everybody, never started again: Azahar takes only a number higher than the last, also after a
        // long pause in which it stopped asking.
        told.number = told.number.wrapping_add(1);
        told.clients.retain(|client| client.until > now);
        if told.clients.is_empty() { return; }
        let data = packet(ASK_DATA, &reading(sample, told.time, told.number));
        for client in &told.clients { let _ = self.socket.send_to(&data, client.at); }
    }
}

/// The checksum of zip and PNG files.
fn crc32(data: impl Iterator<Item = u8>) -> u32 {
    !data.fold(u32::MAX, |sum, byte| (0..8).fold(sum ^ u32::from(byte), |sum, _| (sum >> 1) ^ (0xedb8_8320 & (sum & 1).wrapping_neg())))
}

/// Counted with its own four bytes at zero.
fn checksum(data: &[u8]) -> u32 {
    crc32(data.iter().enumerate().map(|(index, byte)| if (8..12).contains(&index) { 0 } else { *byte }))
}

fn packet(kind: u32, body: &[u8]) -> Vec<u8> {
    let mut data = Vec::with_capacity(20 + body.len());
    data.extend_from_slice(b"DSUS");
    data.extend_from_slice(&VERSION.to_le_bytes());
    data.extend_from_slice(&(body.len() as u16 + 4).to_le_bytes());
    data.extend_from_slice(&[0; 4]);
    data.extend_from_slice(&std::process::id().to_le_bytes());
    data.extend_from_slice(&kind.to_le_bytes());
    data.extend_from_slice(body);
    let sum = checksum(&data);
    data[8..12].copy_from_slice(&sum.to_le_bytes());
    data
}

/// What an emulator asks, whole and unbroken.
fn request(data: &[u8]) -> Option<(u32, &[u8])> {
    let number = |at: usize| Some(u32::from_le_bytes(data.get(at..at + 4)?.try_into().ok()?));
    if data.get(..4)? != b"DSUC" || u16::from_le_bytes([*data.get(4)?, *data.get(5)?]) > VERSION { return None; }
    let length = usize::from(u16::from_le_bytes([*data.get(6)?, *data.get(7)?])) + 16;
    let data = data.get(..length).filter(|data| data.len() >= 20)?;
    (number(8)? == checksum(data)).then_some((number(16)?, &data[20..]))
}

fn asked_pads(body: &[u8]) -> Vec<u8> {
    let Some(count) = body.get(..4).and_then(|count| count.try_into().ok()).map(u32::from_le_bytes) else { return Vec::new(); };
    body[4..].iter().copied().take(count.min(4) as usize).filter(|slot| *slot < 4).collect()
}

/// Everything, the first place, or the pad by its address, which is all zeros here.
fn asks_first_pad(body: &[u8]) -> bool {
    body.len() >= 8 && (body[0] & 3 == 0 || body[0] & 1 != 0 && body[1] == 0 || body[0] & 2 != 0 && body[2..8] == [0; 6])
}

/// Place, connected, with a full gyroscope, by cable, no address, battery not told.
fn pad(slot: u8, here: bool) -> [u8; 11] {
    if here { [slot, 2, 2, 1, 0, 0, 0, 0, 0, 0, 0] } else { [slot, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }
}

fn reading(sample: &Sample, time: u64, number: u32) -> [u8; 80] {
    let mut body = [0; 80];
    body[..11].copy_from_slice(&pad(0, true));
    body[11] = 1;
    body[12..16].copy_from_slice(&number.to_le_bytes());
    // Sticks at rest, no button.
    body[20..24].fill(128);
    body[48..56].copy_from_slice(&time.to_le_bytes());
    for (index, value) in sample.accel.iter().chain(&sample.gyro).enumerate() {
        body[56 + index * 4..60 + index * 4].copy_from_slice(&value.to_le_bytes());
    }
    body
}

#[cfg(test)]
mod tests {
    use super::*;

    fn report(id: u8, time: u32, accel: [i16; 3], gyro: [i16; 3]) -> [u8; 54] {
        let mut data = [0; 54];
        data[0] = id;
        if id == 0x47 { data[32..34].copy_from_slice(&(time as u16).to_le_bytes()); } else { data[30..34].copy_from_slice(&time.to_le_bytes()); }
        for (index, value) in accel.iter().chain(&gyro).enumerate() { data[34 + index * 2..36 + index * 2].copy_from_slice(&value.to_le_bytes()); }
        data
    }

    fn ask(kind: u32, body: &[u8]) -> Vec<u8> {
        let mut data = packet(kind, body);
        data[..4].copy_from_slice(b"DSUC");
        let sum = checksum(&data);
        data[8..12].copy_from_slice(&sum.to_le_bytes());
        data
    }

    #[test]
    fn both_kinds_of_report_give_the_same_motion_and_their_own_time() {
        let now = Instant::now();
        for (id, first, next, step) in [(0x42, u32::MAX - 999, 3000, 4000), (0x45, 10, 4010, 4000), (0x47, 65_500, 90, 126 * 32)] {
            let mut sensors = Sensors::default();
            // Lying flat: gravity is on the pad's own z, up.
            assert_eq!(sensors.take(&report(id, first, [0, 0, 16_383], [1, 0, 0]), now), None);
            let sample = sensors.take(&report(id, next, [0, 8192, 16_384], [8192, 16_384, -4096]), now).unwrap();
            assert_eq!(sample, Sample { accel: [0.0, -1.0, 0.5], gyro: [500.0, 250.0, 1000.0], step }, "{id:#x}");
            // The same reading sent twice.
            assert_eq!(sensors.take(&report(id, next, [0, 8192, 16_384], [8192, 16_384, -4096]), now), None);
        }
    }

    #[test]
    fn sensors_that_are_off_are_no_motion() {
        let now = Instant::now();
        let mut sensors = Sensors::default();
        for time in 0..5 { assert_eq!(sensors.take(&report(0x42, time * 4000, [0; 3], [0; 3]), now), None); }
        // Stopped on their last reading.
        for time in 0..5 { assert_eq!(sensors.take(&report(0x42, time * 4000, [5, 6, 7], [8, 9, 1]), now), None); }
        assert_eq!(sensors.take(&[0x42; 45], now), None);
        assert_eq!(sensors.take(&[0x43; 64], now), None);
    }

    #[test]
    fn sensors_are_turned_on_for_the_game_and_off_after_it() {
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let mut sensors = Sensors::default();
        let mut writes = Vec::new();
        for (ms, wanted) in [(0, false), (10, true), (50, true), (90, true), (94, true), (2090, true), (2100, false), (2104, false)] {
            sensors.switch(at(ms), wanted, |report| {
                assert_eq!(report[..4], [1, 0x87, 3, 48]);
                assert!(report[5..].iter().all(|byte| *byte == 0));
                writes.push((ms, report[4]));
                64
            });
        }
        assert_eq!(writes, [(90, 0x18), (2090, 0x18), (2100, 0)]);
    }

    #[test]
    fn sensors_kept_on_by_somebody_else_are_never_written() {
        let start = Instant::now();
        let mut sensors = Sensors::default();
        for step in 0..1000u32 {
            let now = start + Duration::from_millis(u64::from(step) * 4);
            sensors.take(&report(0x42, step * 4000, [step as i16 + 1, 0, 0], [0; 3]), now);
            sensors.switch(now, step < 900, |_| panic!("written over somebody else's setting"));
        }
    }

    #[test]
    fn a_pad_that_refuses_the_setting_is_not_asked_at_every_report() {
        let start = Instant::now();
        let mut sensors = Sensors::default();
        let mut asked = 0;
        for ms in (0..20_000).step_by(4) { sensors.switch(start + Duration::from_millis(ms), true, |_| { asked += 1; -1 }); }
        sensors.switch(start + Duration::from_secs(21), false, |_| panic!("never turned on"));
        assert_eq!(asked, 1);
    }

    #[test]
    fn packets_have_the_length_and_the_checksum_of_the_protocol() {
        assert_eq!(crc32(b"123456789".iter().copied()), 0xcbf4_3926);
        let sample = Sample { accel: [0.0, -1.0, 0.5], gyro: [1.0, 2.0, 3.0], step: 4000 };
        let data = packet(ASK_DATA, &reading(&sample, 0x0102_0304_0506, 7));
        assert_eq!(data.len(), 100);
        assert_eq!(&data[..8], &[b'D', b'S', b'U', b'S', 0xe9, 0x03, 84, 0]);
        assert_eq!(&data[16..24], &[2, 0, 0x10, 0, 0, 2, 2, 1]);
        assert_eq!((data[31], &data[32..36]), (1, &[7, 0, 0, 0][..]));
        assert_eq!(&data[36..44], &[0, 0, 0, 0, 128, 128, 128, 128]);
        assert_eq!(&data[68..76], &0x0102_0304_0506u64.to_le_bytes());
        assert_eq!(&data[80..84], &(-1.0f32).to_le_bytes());
        assert_eq!(&data[96..100], &3.0f32.to_le_bytes());
        assert_eq!(data[8..12], checksum(&data).to_le_bytes());
        assert_eq!(packet(ASK_PADS, &[0; 12]).len(), 32);
        assert_eq!(packet(ASK_VERSION, &[0; 4]).len(), 24);
    }

    #[test]
    fn a_broken_request_is_not_answered() {
        let good = ask(ASK_DATA, &[1, 0, 0, 0, 0, 0, 0, 0]);
        assert_eq!(request(&good), Some((ASK_DATA, &[1, 0, 0, 0, 0, 0, 0, 0][..])));
        for count in 0..good.len() { assert_eq!(request(&good[..count]), None); }
        let mut wrong = good.clone();
        wrong[21] = 1;
        assert_eq!(request(&wrong), None);
        assert_eq!(request(&packet(ASK_DATA, &[0; 8])), None);
        assert_eq!(asked_pads(&[4, 0, 0, 0, 0, 1, 2, 9]), [0, 1, 2]);
        assert_eq!(asked_pads(&[255, 255, 255, 255, 0]), [0]);
        assert!(asked_pads(&[1, 0]).is_empty());
        assert!(asks_first_pad(&[0; 8]) && asks_first_pad(&[1, 0, 0, 0, 0, 0, 0, 0]) && asks_first_pad(&[2, 3, 0, 0, 0, 0, 0, 0]));
        assert!(!asks_first_pad(&[1, 1, 0, 0, 0, 0, 0, 0]) && !asks_first_pad(&[0; 7]));
    }

    #[test]
    fn an_emulator_that_asks_is_told_every_reading_until_it_stops_asking() {
        let now = Instant::now();
        // Any free port: the real one may be in use on the PC that runs this.
        let server = Server::open(0).unwrap();
        let emulator = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        emulator.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        let from = emulator.local_addr().unwrap();
        let mut data = [0; 128];
        let sample = Sample { accel: [0.0, -1.0, 0.0], gyro: [0.0; 3], step: 4000 };
        // No reading yet: no pad.
        server.hear(&ask(ASK_PADS, &[1, 0, 0, 0, 0]), from, now);
        assert_eq!(emulator.recv(&mut data).unwrap(), 32);
        assert_eq!(data[21], 0);
        server.tell(&sample, now);
        server.hear(&ask(ASK_PADS, &[1, 0, 0, 0, 0]), from, now);
        assert_eq!(emulator.recv(&mut data).unwrap(), 32);
        assert_eq!(data[21], 2);
        server.hear(&ask(ASK_DATA, &[0; 8]), from, now);
        for number in 2..=4u32 {
            server.tell(&sample, now);
            assert_eq!(emulator.recv(&mut data).unwrap(), 100);
            assert_eq!(data[32..36], number.to_le_bytes());
            assert_eq!(data[68..76], (u64::from(number) * 4000).to_le_bytes());
        }
        server.tell(&sample, now + LISTENS);
        assert!(server.told().clients.is_empty());
        // Stopped with its game and back: the numbers go on.
        server.hear(&ask(ASK_DATA, &[0; 8]), from, now);
        server.tell(&sample, now);
        assert_eq!(emulator.recv(&mut data).unwrap(), 100);
        assert_eq!(data[32..36], 6u32.to_le_bytes());
    }
}
