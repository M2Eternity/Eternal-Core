// Throwaway: boot_report.rs alone, against a running Core (bootcheck <pid>), and its tests.
mod tauri { pub struct AppHandle; impl AppHandle { pub fn package_info(&self) -> P2 { P2 { version: "0" } } } pub struct P2 { pub version: &'static str } }
mod log { pub fn info(_: &str) {} pub fn run_start(_: &std::path::Path) -> Option<u64> { None } }
mod paths { pub struct Paths; impl Paths { pub fn logs(&self) -> &std::path::Path { std::path::Path::new(".") } } pub fn get() -> Paths { Paths } }
mod eternal {
    pub mod procs { pub fn core_in_front() -> bool { false } }
    pub mod tour_report { pub fn median(v: &[f64]) -> Option<f64> { v.first().copied() } }
    pub mod boot_report { include!(concat!(env!("OUT_DIR"), "/boot_report.rs")); pub fn look(pid: u32) -> Cost { native::cost(pid) } }
}
fn main() {
    let c = eternal::boot_report::look(std::env::args().nth(1).unwrap().parse().unwrap());
    println!("{{\"procs\":{},\"private_ws\":{},\"commit\":{},\"threads\":{},\"handles\":{},\"cpu_s\":{}}}", c.procs, c.private, c.commit, c.threads, c.handles, c.cpu_ms as f64 / 1000.0);
}
