//! Drives: what kind each one is (which search engine it gets), the list of drives, and
//! where the indexes are saved.
use std::path::PathBuf;

/// Where indexes are saved between runs.
pub fn index_dir() -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("Column Explorer").join("index")
}

/// What kind of drive a path is on.
#[derive(Debug, Clone, PartialEq)]
pub enum Drive {
    Ntfs(char),
    /// Another local file system; the number is the volume serial (stable across reconnects).
    Local(u32),
    /// Network share, optical drive, or unknown: walk only.
    Other,
}

/// The drive root of a path (`C:\`), if it's on a lettered drive.
pub fn drive_root(path: &str) -> Option<String> {
    let b = path.as_bytes();
    if b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':' {
        Some(format!("{}:\\", (b[0] as char).to_ascii_uppercase()))
    } else {
        None
    }
}

#[cfg(windows)]
pub fn drive_kind(root: &str) -> Drive {
    use windows_sys::Win32::Storage::FileSystem::{GetDriveTypeW, GetVolumeInformationW};
    const DRIVE_REMOVABLE: u32 = 2;
    const DRIVE_FIXED: u32 = 3;
    let Some(root) = drive_root(root) else {
        return Drive::Other;
    };
    let w: Vec<u16> = root.encode_utf16().chain(std::iter::once(0)).collect();
    let kind = unsafe { GetDriveTypeW(w.as_ptr()) };
    if kind != DRIVE_FIXED && kind != DRIVE_REMOVABLE {
        return Drive::Other;
    }
    let mut fs = [0u16; 32];
    let mut serial = 0u32;
    let ok = unsafe {
        GetVolumeInformationW(
            w.as_ptr(),
            std::ptr::null_mut(),
            0,
            &mut serial,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            fs.as_mut_ptr(),
            fs.len() as u32,
        )
    };
    if ok == 0 {
        return Drive::Other;
    }
    let len = fs.iter().position(|&c| c == 0).unwrap_or(0);
    let fs = String::from_utf16_lossy(&fs[..len]);
    if fs.eq_ignore_ascii_case("NTFS") && kind == DRIVE_FIXED {
        Drive::Ntfs(root.chars().next().unwrap())
    } else {
        Drive::Local(serial)
    }
}

#[cfg(not(windows))]
pub fn drive_kind(_root: &str) -> Drive {
    Drive::Other
}

/// Lettered drives worth searching for "Everywhere" (no network or DVD drives).
#[cfg(windows)]
pub(crate) fn all_drives() -> Vec<String> {
    use windows_sys::Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives};
    let mask = unsafe { GetLogicalDrives() };
    (0..26u32)
        .filter(|i| mask & (1 << i) != 0)
        .map(|i| format!("{}:\\", (b'A' + i as u8) as char))
        .filter(|r| {
            let w: Vec<u16> = r.encode_utf16().chain(std::iter::once(0)).collect();
            matches!(unsafe { GetDriveTypeW(w.as_ptr()) }, 2 | 3)
        })
        .collect()
}
#[cfg(not(windows))]
pub(crate) fn all_drives() -> Vec<String> {
    vec!["/".into()]
}
