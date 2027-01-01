//! Core 4.1.0 (tour item 42): a download against RomM's fingerprint. RomM takes the fingerprint of a zipped game from the game
//! inside (its largest file; for an arcade set every file in turn; the archive itself when it can't read it), read from its
//! public code on 1 Jan 2027. Core took its own from the archive, so a good zip could never match and was thrown away, twice.
//!
//! Here: the file itself first, then, for a zip or a 7z, the largest file inside and all of them in turn. An archive Core
//! can't look into (a kind or a method it doesn't read, a password) is checked by its size. A damaged one is a mismatch.
//! No crate of Core's own is used here, so the tests run anywhere.

use sha1::{Digest, Sha1};
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;

/// How a file compares with RomM's fingerprint.
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub(crate) enum Check {
    Matched,
    Mismatch,
    /// RomM gave none.
    Unchecked,
    /// An archive Core can't look into: as large as RomM says it is.
    SizeOnly,
}

/// RomM's fingerprint, lower case hex: its SHA-1, else its CRC32.
#[derive(Clone, Debug)]
pub(crate) enum Want { Sha1(String), Crc(String) }

pub(crate) fn crc32_table() -> [u32; 256] {
    let mut table = [0u32; 256];
    for (index, entry) in table.iter_mut().enumerate() {
        let mut value = index as u32;
        for _ in 0..8 { value = if value & 1 != 0 { 0xEDB8_8320 ^ (value >> 1) } else { value >> 1 }; }
        *entry = value;
    }
    table
}

/// CRC32 (the zip one) of some bytes, continuing from `crc` (start with 0).
pub(crate) fn crc32_update(table: &[u32; 256], crc: u32, bytes: &[u8]) -> u32 {
    let mut value = !crc;
    for byte in bytes { value = table[((value ^ u32::from(*byte)) & 0xFF) as usize] ^ (value >> 8); }
    !value
}

/// One running fingerprint of the kind RomM gave.
enum Sum { Sha1(Sha1), Crc(u32, [u32; 256]) }
impl Sum {
    fn new(want: &Want) -> Sum { match want { Want::Sha1(_) => Sum::Sha1(Sha1::new()), Want::Crc(_) => Sum::Crc(0, crc32_table()) } }
    fn add(&mut self, bytes: &[u8]) { match self { Sum::Sha1(sha) => sha.update(bytes), Sum::Crc(crc, table) => *crc = crc32_update(table, *crc, bytes) } }
    fn is(self, want: &Want) -> bool {
        match (self, want) { (Sum::Sha1(sha), Want::Sha1(hex)) => format!("{:x}", sha.finalize()) == *hex, (Sum::Crc(crc, _), Want::Crc(hex)) => format!("{crc:08x}") == *hex, _ => false }
    }
}

/// What looking inside came to.
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
enum Inside { Same, Other, CantRead }

/// The whole check, blocking. `size`: what RomM says the file weighs.
pub(crate) fn check(path: &Path, want: &Want, size: Option<u64>) -> Result<Check, String> {
    let text = |error: io::Error| error.to_string();
    let mut file = File::open(path).map_err(text)?;
    let mut sum = Sum::new(want);
    pour(&mut file, &mut [&mut sum]).map_err(text)?;
    if sum.is(want) { return Ok(Check::Matched); }
    file.seek(SeekFrom::Start(0)).map_err(text)?;
    let mut start = [0u8; 262];
    let read = fill(&mut file, &mut start).map_err(text)?;
    file.seek(SeekFrom::Start(0)).map_err(text)?;
    let inside = match kind(&start[..read]) {
        Kind::Zip => zip_inside(file, want),
        Kind::SevenZ => sevenz_inside(file, want),
        Kind::Other => Inside::CantRead,
        Kind::None => Inside::Other,
    };
    Ok(match inside {
        Inside::Same => Check::Matched,
        Inside::Other => Check::Mismatch,
        Inside::CantRead => {
            let have = std::fs::metadata(path).map_err(text)?.len();
            if size.is_none_or(|size| size == have) { Check::SizeOnly } else { Check::Mismatch }
        }
    })
}

#[derive(Debug, PartialEq, Eq)]
enum Kind { Zip, SevenZ, Other, None }

/// Pure: what a file is, from its first bytes (a .zip that is really a 7z is read as one, as RomM does).
fn kind(start: &[u8]) -> Kind {
    if start.starts_with(b"PK\x03\x04") || start.starts_with(b"PK\x05\x06") { Kind::Zip }
    else if start.starts_with(b"7z\xbc\xaf\x27\x1c") { Kind::SevenZ }
    // RAR, gzip, bzip2, xz and tar: RomM looks inside these too.
    else if start.starts_with(b"Rar!\x1a\x07") || start.starts_with(b"\x1f\x8b\x08") || start.starts_with(b"BZh") || start.starts_with(b"\xfd7zXZ\0")
        || start.get(257..262) == Some(b"ustar".as_slice()) { Kind::Other }
    else { Kind::None }
}

fn fill(reader: &mut impl Read, buffer: &mut [u8]) -> io::Result<usize> {
    let mut have = 0;
    while have < buffer.len() {
        match reader.read(&mut buffer[have..])? { 0 => break, read => have += read }
    }
    Ok(have)
}

fn pour(reader: &mut dyn Read, sums: &mut [&mut Sum]) -> io::Result<()> {
    let mut buffer = vec![0u8; 1 << 20];
    loop {
        let read = reader.read(&mut buffer)?;
        if read == 0 { return Ok(()); }
        for sum in sums.iter_mut() { sum.add(&buffer[..read]); }
    }
}

fn zip_inside(file: File, want: &Want) -> Inside {
    use zip::result::ZipError;
    let why = |error: ZipError| match error { ZipError::Io(_) | ZipError::InvalidArchive(_) | ZipError::FileNotFound => Inside::Other, _ => Inside::CantRead };
    let mut archive = match zip::ZipArchive::new(io::BufReader::new(file)) { Ok(archive) => archive, Err(error) => return why(error) };
    let mut largest: Option<(usize, u64)> = None;
    for index in 0..archive.len() {
        let entry = match archive.by_index_raw(index) { Ok(entry) => entry, Err(error) => return why(error) };
        if !entry.is_dir() && largest.is_none_or(|(_, size)| entry.size() > size) { largest = Some((index, entry.size())); }
    }
    let Some((largest, _)) = largest else { return Inside::Other };
    let (mut one, mut all) = (Sum::new(want), Sum::new(want));
    for index in 0..archive.len() {
        let mut entry = match archive.by_index(index) { Ok(entry) => entry, Err(error) => return why(error) };
        if entry.is_dir() { continue; }
        // A file inside that doesn't match its own checksum: damaged.
        let read = if index == largest { pour(&mut entry, &mut [&mut one, &mut all]) } else { pour(&mut entry, &mut [&mut all]) };
        if read.is_err() { return Inside::Other; }
    }
    if one.is(want) || all.is(want) { Inside::Same } else { Inside::Other }
}

fn sevenz_inside(file: File, want: &Want) -> Inside {
    use sevenz_rust2::{ArchiveReader, Error, Password};
    fn why(error: &Error) -> Inside {
        match error {
            Error::ExternalUnsupported | Error::UnsupportedCompressionMethod(_) | Error::Unsupported(_) | Error::UnsupportedVersion { .. }
                | Error::MaxMemLimited { .. } | Error::PasswordRequired | Error::MaybeBadPassword(_) => Inside::CantRead,
            _ => Inside::Other,
        }
    }
    let mut archive = match ArchiveReader::new(io::BufReader::new(file), Password::empty()) { Ok(archive) => archive, Err(error) => return why(&error) };
    let mut largest: Option<(String, u64)> = None;
    for entry in archive.archive().files.iter().filter(|entry| !entry.is_directory()) {
        if largest.as_ref().is_none_or(|(_, size)| entry.size() > *size) { largest = Some((entry.name().to_owned(), entry.size())); }
    }
    let Some((largest, _)) = largest else { return Inside::Other };
    let (mut one, mut all) = (Sum::new(want), Sum::new(want));
    let read = archive.for_each_entries(|entry, reader| {
        if !entry.is_directory() {
            if entry.name() == largest { pour(reader, &mut [&mut one, &mut all])?; } else { pour(reader, &mut [&mut all])?; }
        }
        Ok(true)
    });
    if let Err(error) = read { return why(&error); }
    if one.is(want) || all.is(want) { Inside::Same } else { Inside::Other }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::path::PathBuf;

    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Folder {
            let path = std::env::temp_dir().join(format!("core-romm-hash-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&path);
            std::fs::create_dir_all(&path).unwrap();
            Folder(path)
        }
        fn put(&self, name: &str, bytes: &[u8]) -> PathBuf { let path = self.0.join(name); std::fs::write(&path, bytes).unwrap(); path }
    }
    impl Drop for Folder { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); } }

    const NOTE: &[u8] = b"Notes that came with the game.\r\n";
    fn game() -> Vec<u8> {
        let mut one = b"NINTENDO DS CARTRIDGE ".to_vec();
        one.extend(0..=255u8);
        one.repeat(6)
    }
    fn sha(bytes: &[u8]) -> Want { Want::Sha1(format!("{:x}", Sha1::digest(bytes))) }
    fn crc(bytes: &[u8]) -> Want { Want::Crc(format!("{:08x}", crc32_update(&crc32_table(), 0, bytes))) }

    fn zip_of(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut out = zip::ZipWriter::new(io::Cursor::new(Vec::new()));
        for (name, bytes) in files {
            out.start_file(*name, zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated)).unwrap();
            out.write_all(bytes).unwrap();
        }
        out.finish().unwrap().into_inner()
    }

    /// An LZMA2 7z with `readme.txt` (NOTE) and `Mario Kart DS (USA).nds` (`game()`) in one block, as 7-Zip writes one.
    const SEVENZ: &str = "377abcaf271c0004c8707f4b2a0100000000000074000000000000001624f0e4e006a301225d00271bca866798db35af978b5e1af10388e0122d922b442de2c960151e72f5902273524db176a99e643ed8b64ace7fbb37738745079b2d6480b309c1d3fa2a382a2e302a5c0bc76cd39f9480c6b9b55436c63fbe052d168ac2dcd9c5e1451135e70f9de62822e7879d6c2b66cba18828b20f2f848203fc7d91ccb65705b0c29a5cd9f672d8bf5c50181ff403529a4cdd123ecdde402b6bb600fc7a5a7fd5c15009edbf9f84f7be537d9df122c1ca10583c05dfcf50655f4473997529275a8dcdb8bd371ea4fe013a5063f9cef6561ea9226fb6527c7bd3b19747d156a45632a96863205712cc53d933786b506359d653e368e0ae46fe31633cb9a336068ca8af8e14fe3248775c2c0493a4caaabec469d36b6d90a1467842f46d3bb5c63ac4d266b90000010406000109812a00070b010001212101080c86a400080d0209200a013d090cd6900773330000050211470072006500610064006d0065002e0074007800740000004d006100720069006f0020004b006100720074002000440053002000280055005300410029002e006e006400730000000000";
    fn sevenz() -> Vec<u8> { (0..SEVENZ.len()).step_by(2).map(|at| u8::from_str_radix(&SEVENZ[at..at + 2], 16).unwrap()).collect() }

    #[test]
    fn a_zipped_game_matches_the_fingerprint_of_the_game_inside() {
        let folder = Folder::new("zip");
        let bytes = zip_of(&[("readme.txt", NOTE), ("Mario Kart DS (USA).nds", &game())]);
        let path = folder.put("Mario Kart DS (USA).zip", &bytes);
        let size = Some(bytes.len() as u64);
        assert_eq!(check(&path, &sha(&game()), size), Ok(Check::Matched));
        assert_eq!(check(&path, &crc(&game()), size), Ok(Check::Matched));
        // RomM keeps the archive's own when it can't look inside, and every file in turn for an arcade set.
        assert_eq!(check(&path, &sha(&bytes), size), Ok(Check::Matched));
        assert_eq!(check(&path, &sha(&[NOTE, &game()].concat()), size), Ok(Check::Matched));
        assert_eq!(check(&path, &sha(b"another game"), size), Ok(Check::Mismatch));
        assert_eq!(check(&path, &sha(NOTE), size), Ok(Check::Mismatch), "the note beside it isn't the game");
    }

    #[test]
    fn a_damaged_zip_is_still_a_mismatch() {
        let folder = Folder::new("zip-bad");
        let mut bytes = zip_of(&[("Mario Kart DS (USA).nds", &game())]);
        bytes[80] ^= 0x55;
        let path = folder.put("game.zip", &bytes);
        assert_eq!(check(&path, &sha(&game()), Some(bytes.len() as u64)), Ok(Check::Mismatch));
        let cut = folder.put("cut.zip", &bytes[..bytes.len() - 30]);
        assert_eq!(check(&cut, &sha(&game()), Some(bytes.len() as u64)), Ok(Check::Mismatch));
    }

    #[test]
    fn a_7z_matches_the_same_way_and_a_damaged_one_doesnt() {
        let folder = Folder::new("7z");
        let bytes = sevenz();
        let size = Some(bytes.len() as u64);
        // Named .zip by mistake: still read as what it is.
        let path = folder.put("Mario Kart DS (USA).zip", &bytes);
        assert_eq!(check(&path, &sha(&game()), size), Ok(Check::Matched));
        assert_eq!(check(&path, &crc(&game()), size), Ok(Check::Matched));
        assert_eq!(check(&path, &sha(b"another game"), size), Ok(Check::Mismatch));
        let mut bad = bytes.clone();
        bad[120] ^= 0x55;
        assert_eq!(check(&folder.put("bad.7z", &bad), &sha(&game()), size), Ok(Check::Mismatch));
    }

    #[test]
    fn an_archive_core_cant_look_into_goes_by_its_size() {
        let folder = Folder::new("cant");
        // A 7z packed with PPMd (03 04 01), which Core doesn't read.
        let mut ppmd = sevenz();
        let at = ppmd.windows(4).position(|part| part == [0x21, 0x21, 1, 8]).unwrap();
        ppmd.splice(at..at + 4, [0x23, 3, 4, 1, 5, 6, 0, 0, 1, 0]);
        let header = 32 + u64::from_le_bytes(ppmd[12..20].try_into().unwrap()) as usize;
        let length = ppmd.len() - header;
        ppmd[20..28].copy_from_slice(&(length as u64).to_le_bytes());
        let sum = crc32_update(&crc32_table(), 0, &ppmd[header..]);
        ppmd[28..32].copy_from_slice(&sum.to_le_bytes());
        let sum = crc32_update(&crc32_table(), 0, &ppmd[12..32]);
        ppmd[8..12].copy_from_slice(&sum.to_le_bytes());
        for (name, bytes) in [("ppmd.7z", ppmd), ("game.rar", [b"Rar!\x1a\x07\x01\x00".as_slice(), &[7; 60]].concat())] {
            let size = bytes.len() as u64;
            let path = folder.put(name, &bytes);
            assert_eq!(check(&path, &sha(&game()), Some(size)), Ok(Check::SizeOnly), "{name}");
            assert_eq!(check(&path, &sha(&game()), Some(size + 1)), Ok(Check::Mismatch), "{name}, not all there");
        }
    }

    #[test]
    fn a_plain_game_is_checked_as_before() {
        let folder = Folder::new("plain");
        let path = folder.put("game.nds", &game());
        assert_eq!(check(&path, &sha(&game()), None), Ok(Check::Matched));
        assert_eq!(check(&path, &sha(b"x"), None), Ok(Check::Mismatch));
    }
}
