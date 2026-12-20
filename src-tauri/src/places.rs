//! Sidebar sources: the same cloud/synced folders Windows Explorer shows in its
//! navigation pane (OneDrive, SharePoint libraries, iCloud, A360, ...), drives
//! with their labels, and WSL Linux distributions.
//!
//! Sync apps register their folders in the registry under
//! `...\Explorer\Desktop\NameSpace` (top level of the nav pane) or
//! `...\Explorer\MyComputer\NameSpace` (under This PC). Each entry is a CLSID whose
//! `Instance\InitPropertyBag` names the real folder on disk: `TargetFolderPath`, or
//! `TargetKnownFolder` (a Windows known folder, as the personal OneDrive uses, #100).

use serde::Serialize;

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct SidePlace {
    pub label: String,
    pub path: String,
    /// "cloud" | "drive" | "network" | "removable" | "linux"
    pub kind: String,
    /// Drives only (local and USB): size and free space in bytes, for the usage bar.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub free: Option<u64>,
    /// Network drives only: the shared folder the drive points to, such as `\\server\share`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub remote: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SidebarSources {
    pub cloud: Vec<SidePlace>,
    pub drives: Vec<SidePlace>,
    pub linux: Vec<SidePlace>,
}

/// Async: runs off the main thread, so a slow drive never freezes the window.
#[tauri::command]
pub async fn sidebar_sources() -> SidebarSources {
    SidebarSources {
        cloud: sync_roots().to_vec(),
        drives: drives(),
        linux: linux_distros(),
    }
}

/// Cloud folders, cached after the first lookup (they rarely change while running).
pub fn sync_roots() -> &'static [SidePlace] {
    static ROOTS: std::sync::OnceLock<Vec<SidePlace>> = std::sync::OnceLock::new();
    ROOTS.get_or_init(imp::cloud_places)
}

/// True if `path` is inside one of the cloud folders.
pub fn in_sync_root(path: &str) -> bool {
    let p = path.to_lowercase();
    sync_roots().iter().any(|r| {
        let root = r.path.to_lowercase();
        p == root || p.starts_with(&format!("{}\\", root.trim_end_matches('\\')))
    })
}

/// Rename a drive. A local or USB drive gets a new volume label: Windows asks for admin
/// rights for the Windows drive and most fixed drives. A network drive gets the name
/// Explorer keeps for it on this PC, so the server is never asked.
/// Async: an offline drive must not freeze the window.
#[tauri::command]
pub async fn set_drive_label(root: String, label: String) -> Result<(), String> {
    let letter = drive_letter(&root).ok_or("Not a drive.")?;
    tauri::async_runtime::spawn_blocking(move || imp::set_drive_label(letter, label.trim()))
        .await
        .map_err(|e| e.to_string())?
}

/// The letter of a drive root such as `D:\`. Anything else from the UI is refused.
fn drive_letter(root: &str) -> Option<char> {
    let mut c = root.chars();
    match (c.next(), c.next(), c.next(), c.next()) {
        (Some(l), Some(':'), Some('\\'), None) if l.is_ascii_alphabetic() => Some(l.to_ascii_uppercase()),
        _ => None,
    }
}

/// Where a navigation pane entry's folder is.
#[derive(Debug, PartialEq, Eq)]
enum Target {
    /// `TargetFolderPath`: a folder path (may hold %VARIABLES%).
    Path(String),
    /// `TargetKnownFolder`: the id of a Windows known folder, such as the personal OneDrive.
    KnownFolder(String),
}

/// The folder of a navigation pane entry. A folder path always counts. A known folder counts
/// only when the entry is pinned to the navigation pane (`System.IsPinnedToNameSpaceTree` = 1):
/// Windows' own entries (Documents, Downloads, This Device, ...) use known folders too, but are not pinned.
fn entry_target(folder_path: Option<String>, known_folder: Option<String>, pinned: Option<u32>) -> Option<Target> {
    match (folder_path, known_folder) {
        (Some(p), _) if !p.trim().is_empty() => Some(Target::Path(p)),
        (_, Some(id)) if pinned == Some(1) && !id.trim().is_empty() => Some(Target::KnownFolder(id)),
        _ => None,
    }
}

fn drives() -> Vec<SidePlace> {
    imp::drives()
}

fn linux_distros() -> Vec<SidePlace> {
    imp::linux_distros()
}

/// WSL distributions, for the terminal menu.
pub fn linux_list() -> Vec<SidePlace> {
    imp::linux_distros()
}

#[cfg(windows)]
mod network;

#[cfg(windows)]
mod imp {
    use super::network;
    use super::{SidePlace, Target};
    use std::path::Path;
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;

    const NS_DESKTOP: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\Desktop\NameSpace";
    const NS_THIS_PC: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\MyComputer\NameSpace";

    /// Replace %VAR% with environment values (registry paths are often REG_EXPAND_SZ).
    fn expand(s: &str) -> String {
        let mut out = String::new();
        let mut rest = s;
        while let Some(start) = rest.find('%') {
            out.push_str(&rest[..start]);
            let after = &rest[start + 1..];
            match after.find('%') {
                Some(end) => {
                    let name = &after[..end];
                    out.push_str(&std::env::var(name).unwrap_or_else(|_| format!("%{}%", name)));
                    rest = &after[end + 1..];
                }
                None => {
                    out.push_str(&rest[start..]);
                    rest = "";
                }
            }
        }
        out.push_str(rest);
        out
    }

    /// The path of a Windows known folder, from its id (with or without braces).
    /// None if the id is not valid or the folder does not exist.
    pub(super) fn known_folder_path(id: &str) -> Option<String> {
        use windows::core::GUID;
        use windows::Win32::System::Com::CoTaskMemFree;
        use windows::Win32::UI::Shell::{SHGetKnownFolderPath, KF_FLAG_DEFAULT};
        let guid = GUID::try_from(id.trim().trim_matches(['{', '}'])).ok()?;
        // SAFETY: on success the shell returns a string allocated with CoTaskMemAlloc. It is
        // copied, then freed exactly once.
        unsafe {
            let p = SHGetKnownFolderPath(&guid, KF_FLAG_DEFAULT, None).ok()?;
            let s = p.to_string().ok();
            CoTaskMemFree(Some(p.0 as *const _));
            s.filter(|s| !s.is_empty())
        }
    }

    fn clsid_info(clsid: &str) -> Option<(String, String, u32)> {
        for hive in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
            let Ok(key) = RegKey::predef(hive).open_subkey(format!(r"Software\Classes\CLSID\{}", clsid)) else {
                continue;
            };
            let Ok(bag) = key.open_subkey(r"Instance\InitPropertyBag") else {
                continue;
            };
            let pinned = key.get_value::<u32, _>("System.IsPinnedToNameSpaceTree").ok();
            let target = match super::entry_target(
                bag.get_value::<String, _>("TargetFolderPath").ok(),
                bag.get_value::<String, _>("TargetKnownFolder").ok(),
                pinned,
            ) {
                Some(Target::Path(p)) => expand(&p),
                Some(Target::KnownFolder(id)) => match known_folder_path(&id) {
                    Some(p) => p,
                    None => continue,
                },
                None => continue,
            };
            if !Path::new(&target).is_dir() {
                continue;
            }
            // Hidden entries (e.g. legacy OneDrive copies) set this to 0.
            if pinned == Some(0) {
                return None;
            }
            let name = key.get_value::<String, _>("").unwrap_or_default();
            let order = key.get_value::<u32, _>("SortOrderIndex").unwrap_or(0x40);
            return Some((name, target, order));
        }
        None
    }

    pub fn cloud_places() -> Vec<SidePlace> {
        let mut found: Vec<(u32, SidePlace)> = Vec::new();
        for hive in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
            for ns in [NS_DESKTOP, NS_THIS_PC] {
                let Ok(key) = RegKey::predef(hive).open_subkey(ns) else {
                    continue;
                };
                for clsid in key.enum_keys().flatten() {
                    let Some((name, target, order)) = clsid_info(&clsid) else {
                        continue;
                    };
                    if found.iter().any(|(_, p)| p.path.eq_ignore_ascii_case(&target)) {
                        continue;
                    }
                    let label = if name.is_empty() {
                        Path::new(&target)
                            .file_name()
                            .map(|n| n.to_string_lossy().into_owned())
                            .unwrap_or(target.clone())
                    } else {
                        name
                    };
                    found.push((
                        order,
                        SidePlace {
                            label,
                            path: target,
                            kind: "cloud".into(),
                            ..Default::default()
                        },
                    ));
                }
            }
        }
        found.sort_by(|a, b| {
            a.0.cmp(&b.0)
                .then_with(|| a.1.label.to_lowercase().cmp(&b.1.label.to_lowercase()))
        });
        found.into_iter().map(|(_, p)| p).collect()
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub fn drives() -> Vec<SidePlace> {
        use windows_sys::Win32::Storage::FileSystem::GetLogicalDrives;

        // SAFETY: GetLogicalDrives takes no arguments and only returns a bit mask.
        let mask = unsafe { GetLogicalDrives() };
        // Each drive is asked on its own thread: a slow or sleeping drive (USB, card
        // reader, disconnected network drive) must not hold up the others. A drive that
        // hasn't answered in time is listed without its name and size.
        let (tx, rx) = std::sync::mpsc::channel();
        let mut letters = Vec::new();
        for i in 0..26u32 {
            if mask & (1 << i) == 0 {
                continue;
            }
            let letter = (b'A' + i as u8) as char;
            letters.push(letter);
            let tx = tx.clone();
            std::thread::spawn(move || {
                let _ = tx.send((letter, one_drive(letter)));
            });
        }
        drop(tx);
        let deadline = std::time::Instant::now() + DRIVE_WAIT;
        let mut got: std::collections::HashMap<char, SidePlace> = std::collections::HashMap::new();
        while got.len() < letters.len() {
            let left = deadline.saturating_duration_since(std::time::Instant::now());
            match rx.recv_timeout(left) {
                Ok((l, p)) => {
                    got.insert(l, p);
                }
                Err(_) => break,
            }
        }
        letters
            .into_iter()
            .map(|l| {
                got.remove(&l).unwrap_or_else(|| SidePlace {
                    label: format!("Drive ({}:)", l),
                    path: format!("{}:\\", l),
                    kind: "drive".into(),
                    ..Default::default()
                })
            })
            .collect()
    }

    /// How long the sidebar waits for each drive before listing it without details.
    const DRIVE_WAIT: std::time::Duration = std::time::Duration::from_millis(1500);

    // Drive types from GetDriveTypeW.
    const DRIVE_REMOVABLE: u32 = 2;
    const DRIVE_FIXED: u32 = 3;
    const DRIVE_REMOTE: u32 = 4;
    const DRIVE_CDROM: u32 = 5;

    fn drive_type(root: &[u16]) -> u32 {
        use windows_sys::Win32::Storage::FileSystem::GetDriveTypeW;
        // SAFETY: `root` is a NUL-terminated UTF-16 string that lives for the call.
        unsafe { GetDriveTypeW(root.as_ptr()) }
    }

    fn one_drive(letter: char) -> SidePlace {
        use windows_sys::Win32::Storage::FileSystem::{GetDiskFreeSpaceExW, GetVolumeInformationW};
        {
            let root = format!("{}:\\", letter);
            let w = wide(&root);
            let kind = drive_type(&w);
            // Only ask fixed/removable drives for a label: network ones can hang if offline.
            let mut label = String::new();
            // A network drive's name comes from this PC, never from the server.
            let remote = if kind == DRIVE_REMOTE {
                network::remote_path(letter)
            } else {
                None
            };
            if let Some(name) = remote.as_deref().and_then(network::name) {
                label = name;
            }
            if kind == DRIVE_FIXED || kind == DRIVE_REMOVABLE {
                let mut buf = [0u16; 261];
                // SAFETY: `w` is a NUL-terminated UTF-16 string, `buf` has `buf.len()` writable
                // u16s, and the optional out-pointers are null, which the API allows.
                let ok = unsafe {
                    GetVolumeInformationW(
                        w.as_ptr(),
                        buf.as_mut_ptr(),
                        buf.len() as u32,
                        std::ptr::null_mut(),
                        std::ptr::null_mut(),
                        std::ptr::null_mut(),
                        std::ptr::null_mut(),
                        0,
                    )
                };
                if ok != 0 {
                    let len = buf.iter().position(|&c| c == 0).unwrap_or(0);
                    label = String::from_utf16_lossy(&buf[..len]);
                }
            }
            let (default, k) = match kind {
                DRIVE_REMOTE => ("Network drive", "network"),
                DRIVE_REMOVABLE => ("USB drive", "removable"),
                DRIVE_CDROM => ("DVD drive", "removable"),
                _ => ("Local disk", "drive"),
            };
            let name = if label.is_empty() { default.to_string() } else { label };
            // Space only for local and USB drives: asking a network drive can hang if it's offline.
            let (mut total, mut free) = (None, None);
            if kind == DRIVE_FIXED || kind == DRIVE_REMOVABLE {
                let (mut t, mut f) = (0u64, 0u64);
                // SAFETY: `w` is a NUL-terminated UTF-16 string; `t` and `f` are valid u64s for
                // the call; the optional caller-free-bytes pointer is null, which the API allows.
                if unsafe { GetDiskFreeSpaceExW(w.as_ptr(), std::ptr::null_mut(), &mut t, &mut f) } != 0 && t > 0 {
                    (total, free) = (Some(t), Some(f));
                }
            }
            SidePlace {
                label: format!("{} ({}:)", name, letter),
                path: root,
                kind: k.into(),
                total,
                free,
                remote,
            }
        }
    }

    pub fn set_drive_label(letter: char, label: &str) -> Result<(), String> {
        use windows_sys::Win32::Storage::FileSystem::SetVolumeLabelW;
        let r = wide(&format!("{letter}:\\"));
        // A network drive's volume is on the server: keep Explorer's name on this PC instead.
        if drive_type(&r) == DRIVE_REMOTE {
            return network::set_name(letter, label);
        }
        let l = wide(label);
        // SAFETY: `r` and `l` are NUL-terminated UTF-16 strings that live for the call.
        if unsafe { SetVolumeLabelW(r.as_ptr(), l.as_ptr()) } != 0 {
            return Ok(());
        }
        let err = std::io::Error::last_os_error();
        Err(match err.raw_os_error() {
            Some(5) => {
                "Windows needs administrator rights to rename this drive. Open Properties to rename it there.".into()
            }
            Some(123) => "That name has a character drives can't use.".into(),
            _ => format!("Couldn't rename the drive: {err}"),
        })
    }

    pub fn linux_distros() -> Vec<SidePlace> {
        let Ok(lxss) = RegKey::predef(HKEY_CURRENT_USER).open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Lxss")
        else {
            return vec![];
        };
        lxss.enum_keys()
            .flatten()
            .filter_map(|id| lxss.open_subkey(&id).ok())
            .filter_map(|k| k.get_value::<String, _>("DistributionName").ok())
            .filter(|name| !name.starts_with("docker-desktop"))
            .map(|name| SidePlace {
                path: format!(r"\\wsl.localhost\{}\", name),
                label: name,
                kind: "linux".into(),
                ..Default::default()
            })
            .collect()
    }
}

#[cfg(not(windows))]
mod imp {
    use super::SidePlace;
    pub fn cloud_places() -> Vec<SidePlace> {
        vec![]
    }
    pub fn drives() -> Vec<SidePlace> {
        vec![SidePlace {
            label: "Root".into(),
            path: "/".into(),
            kind: "drive".into(),
            ..Default::default()
        }]
    }
    pub fn linux_distros() -> Vec<SidePlace> {
        vec![]
    }
    pub fn set_drive_label(_letter: char, _label: &str) -> Result<(), String> {
        Err("Only available on Windows.".into())
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn drive_letter_takes_only_a_drive_root() {
        assert_eq!(super::drive_letter(r"d:\"), Some('D'));
        for bad in [r"D:", r"D:\x", r"\\nas\photos", r"1:\", "", r"D:/"] {
            assert_eq!(super::drive_letter(bad), None, "{bad}");
        }
    }

    use super::{entry_target, Target};
    const SKYDRIVE: &str = "{a52bba46-e9e1-435f-b3d9-28daa648c0f6}";

    #[test]
    fn a_folder_path_always_counts() {
        let path = || Some(r"C:\Users\Sam\iCloudDrive".to_string());
        for pinned in [None, Some(0), Some(1)] {
            assert_eq!(entry_target(path(), None, pinned), Some(Target::Path(path().unwrap())));
        }
    }

    #[test]
    fn a_known_folder_counts_only_when_pinned_to_the_navigation_pane() {
        // The personal OneDrive (#100): pinned, with a known folder and no folder path.
        assert_eq!(
            entry_target(None, Some(SKYDRIVE.into()), Some(1)),
            Some(Target::KnownFolder(SKYDRIVE.into()))
        );
        // Windows' own entries (Documents, This Device, ...): known folder, not pinned.
        assert_eq!(entry_target(None, Some(SKYDRIVE.into()), None), None);
        assert_eq!(entry_target(None, Some(SKYDRIVE.into()), Some(0)), None);
    }

    #[test]
    fn an_entry_without_a_folder_is_skipped() {
        assert_eq!(entry_target(None, None, Some(1)), None);
        assert_eq!(entry_target(Some("  ".into()), Some(String::new()), Some(1)), None);
    }

    /// Documents exists on every Windows PC, also on CI; the personal OneDrive may not.
    #[cfg(windows)]
    #[test]
    fn known_folder_ids_resolve_with_or_without_braces() {
        use super::imp::known_folder_path;
        const DOCUMENTS: &str = "{FDD39AD0-238F-46AF-ADB4-6C85480369C7}";
        let with = known_folder_path(DOCUMENTS);
        assert!(
            with.as_deref().is_some_and(|p| std::path::Path::new(p).is_dir()),
            "{with:?}"
        );
        assert_eq!(with, known_folder_path(DOCUMENTS.trim_matches(['{', '}'])));
        assert_eq!(known_folder_path("not a guid"), None);
    }
}
