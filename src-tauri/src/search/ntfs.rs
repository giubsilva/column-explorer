//! Instant whole-drive name search on NTFS, the way Everything does it: read the
//! drive's master file table once through the USN journal API (a few seconds for a
//! million files), keep a compact copy in memory, then follow the journal to stay up
//! to date. Waiting for the journal blocks inside Windows, so an idle drive costs no CPU.
//! Needs admin rights, so it runs inside the search helper (see helper.rs).

use super::index::{Index, CLOUD, DIR, HIDDEN, SYSTEM};
use std::collections::HashMap;
use windows::core::HSTRING;
use windows::Win32::Foundation::{CloseHandle, ERROR_HANDLE_EOF, ERROR_JOURNAL_NOT_ACTIVE, HANDLE};
use windows::Win32::Storage::FileSystem::{
    CreateFileW, FILE_FLAGS_AND_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
};
use windows::Win32::System::Ioctl::{
    CREATE_USN_JOURNAL_DATA, FSCTL_CREATE_USN_JOURNAL, FSCTL_ENUM_USN_DATA, FSCTL_QUERY_USN_JOURNAL,
    FSCTL_READ_USN_JOURNAL, MFT_ENUM_DATA_V0, READ_USN_JOURNAL_DATA_V0, USN_JOURNAL_DATA_V0,
};
use windows::Win32::System::IO::DeviceIoControl;

const GENERIC_READ: u32 = 0x8000_0000;
const REASON_CREATE: u32 = 0x100;
const REASON_DELETE: u32 = 0x200;
const REASON_RENAME_OLD: u32 = 0x1000;
const REASON_RENAME_NEW: u32 = 0x2000;
const REASON_BASIC_INFO: u32 = 0x8000;
const ATTR_DIR: u32 = 0x10;

/// The low 48 bits of a file reference number are the MFT record; record 5 is the root folder.
const fn record(frn: u64) -> u64 {
    frn & 0x0000_FFFF_FFFF_FFFF
}

/// An open handle to a drive (`\\.\C:`), closed when dropped.
pub struct Volume(HANDLE);
unsafe impl Send for Volume {}
unsafe impl Sync for Volume {}
impl Drop for Volume {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

impl Volume {
    pub fn open(letter: char) -> Result<Self, String> {
        let path = HSTRING::from(format!(r"\\.\{letter}:"));
        let h = unsafe {
            CreateFileW(
                &path,
                GENERIC_READ,
                FILE_SHARE_READ | FILE_SHARE_WRITE,
                None,
                OPEN_EXISTING,
                FILE_FLAGS_AND_ATTRIBUTES(0),
                None,
            )
        }
        .map_err(|e| format!("Can't open drive {letter}: {}", e.message()))?;
        Ok(Volume(h))
    }

    fn ioctl<I>(&self, code: u32, input: Option<&I>, out: &mut [u8]) -> Result<usize, windows::core::Error> {
        let mut got = 0u32;
        unsafe {
            DeviceIoControl(
                self.0,
                code,
                input.map(|i| i as *const I as *const _),
                input.map(|_| std::mem::size_of::<I>() as u32).unwrap_or(0),
                Some(out.as_mut_ptr() as *mut _),
                out.len() as u32,
                Some(&mut got),
                None,
            )?;
        }
        Ok(got as usize)
    }

    /// The drive's change journal (created if the drive doesn't have one yet).
    pub fn journal(&self) -> Result<USN_JOURNAL_DATA_V0, String> {
        let mut out = vec![0u8; std::mem::size_of::<USN_JOURNAL_DATA_V0>()];
        match self.ioctl::<u8>(FSCTL_QUERY_USN_JOURNAL, None, &mut out) {
            Ok(_) => {}
            Err(e) if e.code() == ERROR_JOURNAL_NOT_ACTIVE.to_hresult() => {
                let create = CREATE_USN_JOURNAL_DATA {
                    MaximumSize: 32 << 20,
                    AllocationDelta: 8 << 20,
                };
                self.ioctl(FSCTL_CREATE_USN_JOURNAL, Some(&create), &mut [])
                    .map_err(|e| format!("Couldn't turn on the change journal: {}", e.message()))?;
                self.ioctl::<u8>(FSCTL_QUERY_USN_JOURNAL, None, &mut out)
                    .map_err(|e| e.message())?;
            }
            Err(e) => return Err(e.message()),
        }
        Ok(unsafe { std::ptr::read_unaligned(out.as_ptr() as *const USN_JOURNAL_DATA_V0) })
    }
}

/// One record from the journal or the file table.
struct Rec<'a> {
    frn: u64,
    parent: u64,
    usn: i64,
    reason: u32,
    attrs: u32,
    name: &'a [u16],
}

/// Walk the USN_RECORD_V2 entries in a buffer (after its leading 8-byte cursor).
fn records(buf: &[u8], mut f: impl FnMut(Rec)) {
    let mut at = 8;
    while at + 60 <= buf.len() {
        let rd = |o: usize, n: usize| &buf[at + o..at + o + n];
        let len = u32::from_le_bytes(rd(0, 4).try_into().unwrap()) as usize;
        if len < 60 || at + len > buf.len() {
            break;
        }
        let major = u16::from_le_bytes(rd(4, 2).try_into().unwrap());
        if major == 2 {
            let name_len = u16::from_le_bytes(rd(56, 2).try_into().unwrap()) as usize;
            let name_off = u16::from_le_bytes(rd(58, 2).try_into().unwrap()) as usize;
            if name_off + name_len <= len {
                let bytes = &buf[at + name_off..at + name_off + name_len];
                // Names are UTF-16 and 2-byte aligned inside the record.
                let name = unsafe { std::slice::from_raw_parts(bytes.as_ptr() as *const u16, name_len / 2) };
                f(Rec {
                    frn: u64::from_le_bytes(rd(8, 8).try_into().unwrap()),
                    parent: u64::from_le_bytes(rd(16, 8).try_into().unwrap()),
                    usn: i64::from_le_bytes(rd(24, 8).try_into().unwrap()),
                    reason: u32::from_le_bytes(rd(40, 4).try_into().unwrap()),
                    attrs: u32::from_le_bytes(rd(52, 4).try_into().unwrap()),
                    name,
                });
            }
        }
        at += len;
    }
}

fn flags(attrs: u32) -> u16 {
    super::walk::flags_from_attrs(attrs, attrs & ATTR_DIR != 0) & (DIR | HIDDEN | SYSTEM | CLOUD)
}

/// A drive's index plus what's needed to keep it current.
pub struct NtfsIndex {
    pub index: Index,
    frn: HashMap<u64, u32>,
    pub journal_id: u64,
    pub next_usn: i64,
    pub dirty: bool,
}

impl NtfsIndex {
    fn id_of(&self, frn: u64) -> Option<u32> {
        if record(frn) == 5 {
            return Some(0);
        }
        self.frn.get(&frn).copied()
    }

    /// Read the whole file table. `stop` lets the helper give up early.
    pub fn build(vol: &Volume, letter: char, stop: &dyn Fn() -> bool) -> Result<Self, String> {
        let j = vol.journal()?;
        let mut index = Index::new(&format!("{letter}:\\"));
        let mut frn = HashMap::with_capacity(1 << 20);
        let mut parents: Vec<u64> = vec![0];
        let mut input = MFT_ENUM_DATA_V0 {
            StartFileReferenceNumber: 0,
            LowUsn: 0,
            HighUsn: j.NextUsn,
        };
        let mut buf = vec![0u8; 1 << 20];
        loop {
            if stop() {
                return Err("stopped".into());
            }
            let got = match vol.ioctl(FSCTL_ENUM_USN_DATA, Some(&input), &mut buf) {
                Ok(n) => n,
                Err(e) if e.code() == ERROR_HANDLE_EOF.to_hresult() => break,
                Err(e) => return Err(format!("Reading the file table failed: {}", e.message())),
            };
            if got <= 8 {
                break;
            }
            input.StartFileReferenceNumber = u64::from_le_bytes(buf[0..8].try_into().unwrap());
            records(&buf[..got], |r| {
                let name = String::from_utf16_lossy(r.name);
                // Skip NTFS's own $-files at the top of the drive.
                if record(r.parent) == 5 && name.starts_with('$') {
                    return;
                }
                let id = index.add(0, &name, flags(r.attrs), r.frn);
                frn.insert(r.frn, id);
                parents.push(r.parent);
            });
        }
        // Second pass: link every item to its folder.
        for (id, p) in parents.iter().enumerate().skip(1) {
            let pid = if record(*p) == 5 {
                0
            } else {
                frn.get(p).copied().unwrap_or(0)
            };
            index.set_parent(id as u32, pid);
        }
        index.meta = [j.UsnJournalID, j.NextUsn as u64, 0, 0];
        Ok(NtfsIndex {
            index,
            frn,
            journal_id: j.UsnJournalID,
            next_usn: j.NextUsn,
            dirty: true,
        })
    }

    /// Rebuild the lookup table after loading a saved index.
    pub fn from_saved(index: Index) -> Self {
        let mut frn = HashMap::with_capacity(index.len());
        for (i, k) in index.keys.iter().enumerate().skip(1) {
            if index.alive(i as u32) {
                frn.insert(*k, i as u32);
            }
        }
        let journal_id = index.meta[0];
        let next_usn = index.meta[1] as i64;
        NtfsIndex {
            index,
            frn,
            journal_id,
            next_usn,
            dirty: false,
        }
    }

    /// Apply journal records. Returns the number of changes.
    fn apply(&mut self, buf: &[u8]) -> usize {
        let mut changes = 0;
        let mut updates = Vec::new();
        records(buf, |r| {
            updates.push((
                r.frn,
                r.parent,
                r.reason,
                r.attrs,
                String::from_utf16_lossy(r.name),
                r.usn,
            ))
        });
        for (frn, parent, reason, attrs, name, _usn) in updates {
            if reason & REASON_DELETE != 0 {
                if let Some(id) = self.frn.remove(&frn) {
                    self.index.remove(id);
                    changes += 1;
                }
                continue;
            }
            if reason & (REASON_CREATE | REASON_RENAME_NEW) != 0 {
                let Some(pid) = self.id_of(parent) else { continue };
                if pid == 0 && name.starts_with('$') {
                    continue;
                }
                match self.frn.get(&frn).copied() {
                    Some(id) => self.index.rename(id, pid, &name, flags(attrs)),
                    None => {
                        let id = self.index.add(pid, &name, flags(attrs), frn);
                        self.frn.insert(frn, id);
                    }
                }
                changes += 1;
            } else if reason & (REASON_BASIC_INFO | REASON_RENAME_OLD) == REASON_BASIC_INFO {
                if let Some(id) = self.frn.get(&frn).copied() {
                    self.index.set_flags(id, flags(attrs));
                    changes += 1;
                }
            }
        }
        changes
    }

    /// Read journal entries after `next_usn`. With `wait`, blocks inside Windows until
    /// something changes (no CPU used while waiting). Returns Ok(changes) or Err if the
    /// journal moved on and the index must be rebuilt.
    pub fn read_changes(
        vol: &Volume,
        journal_id: u64,
        next_usn: i64,
        wait: bool,
        buf: &mut [u8],
    ) -> Result<(i64, usize), String> {
        let input = READ_USN_JOURNAL_DATA_V0 {
            StartUsn: next_usn,
            ReasonMask: REASON_CREATE | REASON_DELETE | REASON_RENAME_NEW | REASON_RENAME_OLD | REASON_BASIC_INFO,
            ReturnOnlyOnClose: 0,
            Timeout: 0,
            BytesToWaitFor: if wait { 1 } else { 0 },
            UsnJournalID: journal_id,
        };
        let got = vol
            .ioctl(FSCTL_READ_USN_JOURNAL, Some(&input), buf)
            .map_err(|e| e.message())?;
        if got < 8 {
            return Ok((next_usn, 0));
        }
        let next = i64::from_le_bytes(buf[0..8].try_into().unwrap());
        Ok((next, got))
    }

    /// Apply what `read_changes` returned (`got` bytes of `buf`, next cursor `next`).
    /// Split from reading so the helper can wait for changes without holding a lock.
    pub fn apply_changes(&mut self, next: i64, buf: &[u8]) -> usize {
        let n = if buf.len() > 8 { self.apply(buf) } else { 0 };
        self.next_usn = next;
        self.index.meta[1] = next as u64;
        if n > 0 {
            self.dirty = true;
        }
        if self.index.needs_compact() {
            let map = self.index.compact();
            for v in self.frn.values_mut() {
                *v = map[*v as usize];
            }
            self.frn.retain(|_, v| *v != u32::MAX);
        }
        n
    }

    /// Catch up with everything that changed since the index was saved.
    pub fn catch_up(&mut self, vol: &Volume, buf: &mut [u8]) -> Result<usize, String> {
        let mut total = 0;
        loop {
            let before = self.next_usn;
            let (next, got) = Self::read_changes(vol, self.journal_id, before, false, buf)?;
            total += self.apply_changes(next, &buf[..got.clamp(8, buf.len())]);
            if got <= 8 || next == before {
                return Ok(total);
            }
        }
    }
}
