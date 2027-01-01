//! Reads a LevelDB database that belongs to another program, also while that program has it open.
//!
//! Nothing is written, no lock is taken and no copy is left on the disk. Only the entries asked for are kept.
//! A damaged or half-written file gives an error, never a panic: the caller then keeps what it knew.
//! Format: https://github.com/google/leveldb/blob/main/doc (log_format.md, table_format.md).
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::Path;
use std::time::Duration;

pub(crate) type Entries = BTreeMap<Vec<u8>, Vec<u8>>;

/// More than any launcher's library takes. A bigger database is left alone.
const MOST: u64 = 256 << 20;
const BLOCK: usize = 32 * 1024;
const MAGIC: u64 = 0xdb47_7524_8b80_fb57;

/// The entries whose key starts with one of `prefixes`. The program may be tidying its files up meanwhile:
/// the reading starts again when they changed under it.
pub(crate) fn read(dir: &Path, prefixes: &[&[u8]]) -> Result<Entries, String> {
    let mut last = String::new();
    for attempt in 0..4 {
        if attempt > 0 { std::thread::sleep(Duration::from_millis(200)); }
        match once(dir, prefixes) {
            Ok(entries) => return Ok(entries),
            Err(error) => last = error,
        }
    }
    Err(last)
}

fn once(dir: &Path, prefixes: &[&[u8]]) -> Result<Entries, String> {
    let mut left = MOST;
    let current = file(&dir.join("CURRENT"), &mut left)?;
    let name = std::str::from_utf8(&current).ok().map(str::trim)
        .filter(|name| name.strip_prefix("MANIFEST-").is_some_and(|number| !number.is_empty() && number.bytes().all(|b| b.is_ascii_digit())))
        .ok_or("no manifest named")?.to_owned();
    let manifest = file(&dir.join(&name), &mut left)?;
    let version = Version::parse(&manifest)?;
    let mut found: HashMap<Vec<u8>, (u64, Option<Vec<u8>>)> = HashMap::new();
    let mut keep = |key: &[u8], sequence: u64, value: Option<&[u8]>| {
        if !prefixes.iter().any(|prefix| key.starts_with(prefix)) { return; }
        if found.get(key).is_some_and(|(known, _)| *known > sequence) { return; }
        found.insert(key.to_vec(), (sequence, value.map(<[u8]>::to_vec)));
    };
    for ((_, number), (first, last)) in &version.tables {
        if !prefixes.iter().any(|prefix| last.as_slice() >= *prefix && (first.as_slice() <= *prefix || first.starts_with(prefix))) { continue; }
        // Older databases call them .sst.
        let table = match file(&dir.join(format!("{number:06}.ldb")), &mut left) {
            Ok(table) => table,
            Err(_) => file(&dir.join(format!("{number:06}.sst")), &mut left)?,
        };
        read_table(&table, &mut keep).ok_or_else(|| format!("table {number} is damaged"))?;
    }
    let mut logs = BTreeSet::new();
    for entry in std::fs::read_dir(dir).map_err(|error| error.to_string())? {
        let name = entry.map_err(|error| error.to_string())?.file_name();
        let number = name.to_str().and_then(|name| name.strip_suffix(".log")).and_then(|number| number.parse::<u64>().ok());
        logs.extend(number.filter(|number| *number >= version.log || (*number == version.previous_log && *number != 0)));
    }
    for number in logs {
        let log = file(&dir.join(format!("{number:06}.log")), &mut left)?;
        // The last record may be on its way to the disk: what comes before it is good.
        for record in records(&log).0 { read_batch(&record, &mut keep).ok_or_else(|| format!("log {number} is damaged"))?; }
    }
    let mut again = MOST;
    if file(&dir.join("CURRENT"), &mut again)? != current || file(&dir.join(&name), &mut again)? != manifest {
        return Err("the database changed while it was read".into());
    }
    Ok(found.into_iter().filter_map(|(key, (_, value))| Some((key, value?))).collect())
}

fn file(path: &Path, left: &mut u64) -> Result<Vec<u8>, String> {
    let told = |error: std::io::Error| format!("{}: {error}", path.file_name().unwrap_or_default().to_string_lossy());
    let size = std::fs::metadata(path).map_err(told)?.len();
    *left = left.checked_sub(size).ok_or("the database is too large")?;
    std::fs::read(path).map_err(told)
}

/// Bytes read from the front; every read past the end is None.
struct Cut<'a>(&'a [u8]);

impl<'a> Cut<'a> {
    fn take(&mut self, count: usize) -> Option<&'a [u8]> {
        if count > self.0.len() { return None; }
        let (taken, rest) = self.0.split_at(count);
        self.0 = rest;
        Some(taken)
    }
    fn byte(&mut self) -> Option<u8> { self.take(1).map(|bytes| bytes[0]) }
    fn varint(&mut self) -> Option<u64> {
        let mut value = 0u64;
        for shift in (0..64).step_by(7) {
            let byte = self.byte()?;
            value |= u64::from(byte & 0x7f) << shift;
            if byte & 0x80 == 0 { return Some(value); }
        }
        None
    }
    fn size(&mut self) -> Option<usize> { usize::try_from(self.varint()?).ok() }
    fn text(&mut self) -> Option<&'a [u8]> { let size = self.size()?; self.take(size) }
}

fn fixed32(bytes: &[u8]) -> Option<u32> { Some(u32::from_le_bytes(bytes.get(..4)?.try_into().ok()?)) }
fn fixed64(bytes: &[u8]) -> Option<u64> { Some(u64::from_le_bytes(bytes.get(..8)?.try_into().ok()?)) }

/// A key as the files store it: the key itself, then when it was written and whether it was deleted.
fn stored_key(key: &[u8]) -> Option<(&[u8], u64, bool)> {
    let (own, tag) = key.split_at(key.len().checked_sub(8)?);
    let tag = fixed64(tag)?;
    Some((own, tag >> 8, tag & 0xff == 1))
}

/// The files in use, as the manifest tells them.
#[derive(Default)]
struct Version {
    log: u64,
    previous_log: u64,
    /// (level, number) -> first and last key.
    tables: BTreeMap<(u64, u64), (Vec<u8>, Vec<u8>)>,
}

impl Version {
    fn parse(manifest: &[u8]) -> Result<Self, String> {
        let mut version = Version::default();
        let (edits, whole) = records(manifest);
        if edits.is_empty() || !whole { return Err("the manifest is not whole".into()); }
        for edit in edits { version.apply(&edit).ok_or("the manifest is damaged")?; }
        Ok(version)
    }

    fn apply(&mut self, edit: &[u8]) -> Option<()> {
        let mut edit = Cut(edit);
        let mut added = Vec::new();
        while !edit.0.is_empty() {
            match edit.varint()? {
                1 => { edit.text()?; }
                2 => self.log = edit.varint()?,
                3 | 4 => { edit.varint()?; }
                5 => { edit.varint()?; edit.text()?; }
                6 => { let table = (edit.varint()?, edit.varint()?); self.tables.remove(&table); }
                7 => {
                    let table = (edit.varint()?, edit.varint()?);
                    edit.varint()?;
                    let (first, last) = (stored_key(edit.text()?)?.0, stored_key(edit.text()?)?.0);
                    added.push((table, (first.to_vec(), last.to_vec())));
                }
                9 => self.previous_log = edit.varint()?,
                _ => return None,
            }
        }
        self.tables.extend(added);
        Some(())
    }
}

/// The records of a log or a manifest, and whether it was read to its end.
fn records(log: &[u8]) -> (Vec<Vec<u8>>, bool) {
    let mut out = Vec::new();
    let mut open: Option<Vec<u8>> = None;
    for block in log.chunks(BLOCK) {
        let mut rest = Cut(block);
        while rest.0.len() >= 7 {
            let Some(head) = rest.take(7) else { return (out, false) };
            let (size, kind) = (usize::from(u16::from_le_bytes([head[4], head[5]])), head[6]);
            // Room set aside and not written yet.
            if kind == 0 && size == 0 { break; }
            let Some(part) = rest.take(size) else { return (out, false) };
            if fixed32(head) != Some(checksum(kind, part)) { return (out, false); }
            match (kind, open.take()) {
                (1, _) => out.push(part.to_vec()),
                (2, _) => open = Some(part.to_vec()),
                (3, Some(mut begun)) => { begun.extend_from_slice(part); open = Some(begun); }
                (4, Some(mut begun)) => { begun.extend_from_slice(part); out.push(begun); }
                _ => return (out, false),
            }
        }
    }
    (out, open.is_none())
}

/// CRC-32C of a record's kind and bytes, masked as LevelDB keeps it.
fn checksum(kind: u8, part: &[u8]) -> u32 {
    const TABLE: [u32; 256] = {
        let mut table = [0u32; 256];
        let mut at = 0;
        while at < 256 {
            let (mut value, mut bit) = (at as u32, 0);
            while bit < 8 { value = if value & 1 == 1 { (value >> 1) ^ 0x82f6_3b78 } else { value >> 1 }; bit += 1; }
            table[at] = value;
            at += 1;
        }
        table
    };
    let crc = !std::iter::once(&kind).chain(part)
        .fold(!0u32, |crc, byte| (crc >> 8) ^ TABLE[usize::from((crc as u8) ^ byte)]);
    crc.rotate_right(15).wrapping_add(0xa282_ead8)
}

fn read_batch(batch: &[u8], keep: &mut impl FnMut(&[u8], u64, Option<&[u8]>)) -> Option<()> {
    let mut batch = Cut(batch);
    let first = fixed64(batch.take(8)?)?;
    let count = u64::from(fixed32(batch.take(4)?)?);
    for at in 0..count {
        let sequence = first.checked_add(at)?;
        match batch.byte()? {
            0 => keep(batch.text()?, sequence, None),
            1 => { let key = batch.text()?; keep(key, sequence, Some(batch.text()?)); }
            _ => return None,
        }
    }
    Some(())
}

fn read_table(table: &[u8], keep: &mut impl FnMut(&[u8], u64, Option<&[u8]>)) -> Option<()> {
    let footer = &table[table.len().checked_sub(48)?..];
    if fixed64(&footer[40..])? != MAGIC { return None; }
    let mut handles = Cut(footer);
    handles.varint()?;
    handles.varint()?;
    let index = block(table, &mut handles)?;
    let mut blocks = Vec::new();
    entries(&index, |_, handle| { blocks.push(block(table, &mut Cut(handle))?); Some(()) })?;
    for data in blocks {
        entries(&data, |key, value| {
            let (key, sequence, written) = stored_key(key)?;
            keep(key, sequence, written.then_some(value));
            Some(())
        })?;
    }
    Some(())
}

fn block(table: &[u8], handle: &mut Cut) -> Option<Vec<u8>> {
    let (at, size) = (handle.size()?, handle.size()?);
    let end = at.checked_add(size)?;
    let bytes = table.get(at..end)?;
    match table.get(end)? {
        0 => Some(bytes.to_vec()),
        1 => unsnap(bytes),
        _ => None,
    }
}

/// Each key repeats only what differs from the one before it.
fn entries(block: &[u8], mut each: impl FnMut(&[u8], &[u8]) -> Option<()>) -> Option<()> {
    let restarts = usize::try_from(fixed32(&block[block.len().checked_sub(4)?..])?).ok()?;
    let end = block.len().checked_sub(restarts.checked_mul(4)?.checked_add(4)?)?;
    let mut rest = Cut(&block[..end]);
    let mut key: Vec<u8> = Vec::new();
    while !rest.0.is_empty() {
        let (shared, own, value) = (rest.size()?, rest.size()?, rest.size()?);
        if shared > key.len() { return None; }
        key.truncate(shared);
        key.extend_from_slice(rest.take(own)?);
        each(&key, rest.take(value)?)?;
    }
    Some(())
}

/// Snappy, the compression LevelDB uses (https://github.com/google/snappy/blob/main/format_description.txt).
fn unsnap(bytes: &[u8]) -> Option<Vec<u8>> {
    let mut rest = Cut(bytes);
    let size = rest.size().filter(|size| *size as u64 <= MOST)?;
    let mut out: Vec<u8> = Vec::new();
    while !rest.0.is_empty() {
        let tag = rest.byte()?;
        let high = usize::from(tag >> 2);
        let number = |bytes: &[u8]| bytes.iter().rev().fold(0usize, |value, byte| (value << 8) | usize::from(*byte));
        let (back, length) = match tag & 3 {
            0 => {
                let length = if high < 60 { high } else { number(rest.take(high - 59)?) };
                out.extend_from_slice(rest.take(length.checked_add(1)?)?);
                if out.len() > size { return None; }
                continue;
            }
            1 => ((high >> 3) << 8 | usize::from(rest.byte()?), (high & 7) + 4),
            2 => (number(rest.take(2)?), high + 1),
            _ => (number(rest.take(4)?), high + 1),
        };
        if back == 0 || back > out.len() || out.len() + length > size { return None; }
        // The copy may run into what it is writing.
        for _ in 0..length { out.push(out[out.len() - back]); }
    }
    (out.len() == size).then_some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unsnaps_literals_and_overlapping_copies() {
        // «ab» then a copy of 6 from 2 back.
        assert_eq!(unsnap(&[8, 0b0000_0100, b'a', b'b', 0b0000_1001, 2]).as_deref(), Some(b"abababab".as_slice()));
        for bad in [&[8u8, 0b0000_0100, b'a'][..], &[8, 0b0000_1001, 2], &[1, 0b0000_0100, b'a', b'b'], &[0xff; 12], &[]] {
            assert_eq!(unsnap(bad), None);
        }
    }

    #[test]
    fn a_checksum_is_leveldbs() {
        // CRC-32C of «123456789» is 0xe3069283.
        assert_eq!(checksum(b'1', b"23456789"), 0xe306_9283u32.rotate_right(15).wrapping_add(0xa282_ead8));
    }

    #[test]
    fn damaged_bytes_are_an_error_and_never_a_panic() {
        let mut bytes = Vec::new();
        let mut seed = 7u32;
        for size in 0..600usize {
            bytes.clear();
            for _ in 0..size { seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345); bytes.push((seed >> 16) as u8); }
            let mut keep = |_: &[u8], _: u64, _: Option<&[u8]>| {};
            let _ = (read_table(&bytes, &mut keep), read_batch(&bytes, &mut keep), unsnap(&bytes), records(&bytes));
            let _ = entries(&bytes, |_, _| Some(()));
            assert!(Version::parse(&bytes).is_err());
        }
    }
}
