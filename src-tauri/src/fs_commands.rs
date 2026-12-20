//! File-system commands called from the React UI through `invoke`.
//! Every command returns `Result<_, String>` so errors show up as readable
//! messages in the UI instead of crashing the app.

use serde::Serialize;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    name: String,
    path: String,
    is_dir: bool,
    size: u64,
    /// Milliseconds since the Unix epoch, if known.
    modified: Option<u64>,
    created: Option<u64>,
    hidden: bool,
    extension: Option<String>,
    /// Cloud sync state: "cloud" (online-only), "pinned" (always on this device),
    /// "local" (downloaded copy in a synced folder), or None outside synced folders.
    sync: Option<&'static str>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Place {
    label: String,
    path: String,
}

pub(crate) fn to_millis(t: std::io::Result<std::time::SystemTime>) -> Option<u64> {
    t.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
}

#[cfg(windows)]
fn is_hidden(name: &str, meta: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const HIDDEN: u32 = 0x2;
    const SYSTEM: u32 = 0x4;
    name.starts_with('.') || meta.file_attributes() & (HIDDEN | SYSTEM) != 0
}

#[cfg(not(windows))]
fn is_hidden(name: &str, _meta: &fs::Metadata) -> bool {
    name.starts_with('.')
}

/// Old Windows compatibility links such as "Application Data" or "My Documents":
/// hidden + system junctions that deny listing. Explorer never shows them, so
/// neither do we, even with hidden items turned on.
#[cfg(windows)]
fn is_legacy_junction(link_meta: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const HIDDEN: u32 = 0x2;
    const SYSTEM: u32 = 0x4;
    const REPARSE_POINT: u32 = 0x400;
    let a = link_meta.file_attributes();
    // A real link (junction or symlink), not another reparse point such as OneDrive's hidden
    // "OneDriveCloudTemp" folder: a folder listing reports those attributes for it too.
    a & (HIDDEN | SYSTEM | REPARSE_POINT) == (HIDDEN | SYSTEM | REPARSE_POINT) && link_meta.file_type().is_symlink()
}

#[cfg(not(windows))]
fn is_legacy_junction(_link_meta: &fs::Metadata) -> bool {
    false
}

#[cfg(windows)]
pub(crate) fn sync_state(meta: &fs::Metadata, in_root: bool) -> Option<&'static str> {
    use std::os::windows::fs::MetadataExt;
    const OFFLINE: u32 = 0x1000;
    const RECALL_ON_OPEN: u32 = 0x4_0000;
    const PINNED: u32 = 0x8_0000;
    const RECALL_ON_DATA_ACCESS: u32 = 0x40_0000;
    let a = meta.file_attributes();
    if a & (OFFLINE | RECALL_ON_DATA_ACCESS) != 0 || (meta.is_dir() && a & RECALL_ON_OPEN != 0) {
        Some("cloud")
    } else if a & PINNED != 0 {
        Some("pinned")
    } else if in_root {
        Some("local")
    } else {
        None
    }
}

#[cfg(not(windows))]
pub(crate) fn sync_state(_meta: &fs::Metadata, in_root: bool) -> Option<&'static str> {
    in_root.then_some("local")
}

fn entry_from(path: &Path, in_root: bool) -> Result<Entry, String> {
    let link_meta = fs::symlink_metadata(path).map_err(|e| format!("{}: {}", path.display(), e))?;
    entry_with(path, link_meta, in_root)
}

/// An entry from what is known about `path` itself (`link_meta`: a link's own details,
/// not its target's). Listing a folder already gives that for every item, so a folder
/// opens without asking Windows about each item again; only links get a second look.
fn entry_with(path: &Path, link_meta: fs::Metadata, in_root: bool) -> Result<Entry, String> {
    if is_legacy_junction(&link_meta) {
        return Err(format!("{}: compatibility link", path.display()));
    }
    // Follow links so folder links (e.g. OneDrive) open like normal folders, falling back if broken.
    let followed = if link_meta.file_type().is_symlink() {
        fs::metadata(path).ok()
    } else {
        None
    };
    let meta = followed.as_ref().unwrap_or(&link_meta);
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned());
    Ok(Entry {
        // The link's own attributes decide visibility, not its target's.
        hidden: is_hidden(&name, &link_meta) || is_hidden(&name, meta),
        sync: sync_state(meta, in_root),
        extension: if meta.is_dir() {
            None
        } else {
            path.extension().map(|e| e.to_string_lossy().to_lowercase())
        },
        name,
        path: path.to_string_lossy().into_owned(),
        is_dir: meta.is_dir(),
        size: if meta.is_dir() { 0 } else { meta.len() },
        modified: to_millis(meta.modified()),
        created: to_millis(meta.created()),
    })
}

/// List a folder: folders first, then files, each sorted naturally by name.
#[tauri::command]
pub async fn list_dir(path: String, show_hidden: bool) -> Result<Vec<Entry>, String> {
    let read = fs::read_dir(&path).map_err(|e| {
        if e.kind() == std::io::ErrorKind::PermissionDenied {
            format!("You don't have permission to open {}", path)
        } else {
            format!("Can't open {}: {}", path, e)
        }
    })?;
    let in_root = crate::places::in_sync_root(&path);
    // A directory entry's metadata comes with the listing (no extra call per item on Windows).
    let mut entries: Vec<(String, Entry)> = read
        .filter_map(|r| r.ok())
        .filter_map(|d| entry_with(&d.path(), d.metadata().ok()?, in_root).ok())
        .filter(|e| show_hidden || !e.hidden)
        .map(|e| (e.name.to_lowercase(), e))
        .collect();
    // Folders first, then names in natural order (each name lower-cased once, not per comparison).
    entries.sort_by(|(ka, a), (kb, b)| b.is_dir.cmp(&a.is_dir).then_with(|| natural_cmp(ka, kb)));
    Ok(entries.into_iter().map(|(_, e)| e).collect())
}

/// Compare strings so that "file2" sorts before "file10".
pub(crate) fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    use std::cmp::Ordering;
    let (mut ai, mut bi) = (a.chars().peekable(), b.chars().peekable());
    loop {
        match (ai.peek().copied(), bi.peek().copied()) {
            (None, None) => return Ordering::Equal,
            (None, Some(_)) => return Ordering::Less,
            (Some(_), None) => return Ordering::Greater,
            (Some(x), Some(y)) if x.is_ascii_digit() && y.is_ascii_digit() => {
                let mut na = String::new();
                while let Some(c) = ai.peek().copied().filter(|c| c.is_ascii_digit()) {
                    na.push(c);
                    ai.next();
                }
                let mut nb = String::new();
                while let Some(c) = bi.peek().copied().filter(|c| c.is_ascii_digit()) {
                    nb.push(c);
                    bi.next();
                }
                let (ta, tb) = (na.trim_start_matches('0'), nb.trim_start_matches('0'));
                let ord = ta.len().cmp(&tb.len()).then_with(|| ta.cmp(tb));
                if ord != Ordering::Equal {
                    return ord;
                }
            }
            (Some(x), Some(y)) => {
                if x != y {
                    return x.cmp(&y);
                }
                ai.next();
                bi.next();
            }
        }
    }
}

/// Common user folders for the sidebar, skipping any that don't exist.
#[tauri::command]
pub async fn quick_access() -> Vec<Place> {
    let home = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .unwrap_or_default();
    if home.is_empty() {
        return vec![];
    }
    let home = PathBuf::from(home);
    let mut places = vec![Place {
        label: "Home".into(),
        path: home.to_string_lossy().into_owned(),
    }];
    for name in ["Desktop", "Documents", "Downloads", "Pictures", "Music", "Videos"] {
        let p = home.join(name);
        if p.is_dir() {
            places.push(Place {
                label: name.into(),
                path: p.to_string_lossy().into_owned(),
            });
        }
    }
    places
}

#[tauri::command]
pub async fn file_info(path: String) -> Result<Entry, String> {
    entry_from(Path::new(&path), crate::places::in_sync_root(&path))
}

/// First `max_bytes` of a file as text, or None if it looks binary.
#[tauri::command]
pub async fn read_text_preview(path: String, max_bytes: usize) -> Result<Option<String>, String> {
    // Reading an online-only file would make the sync app download it; skip those.
    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    if sync_state(&meta, false) == Some("cloud") {
        return Ok(None);
    }
    let mut file = fs::File::open(&path).map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; max_bytes.min(64 * 1024)];
    let n = file.read(&mut buf).map_err(|e| e.to_string())?;
    buf.truncate(n);
    if buf.contains(&0) {
        return Ok(None);
    }
    Ok(Some(String::from_utf8_lossy(&buf).into_owned()))
}

/// Check a new file or folder name typed by the user. Callers use `name.trim()`.
/// A name must stay inside its folder (no separators, no `..`) and be one Windows accepts.
pub(crate) fn check_name(name: &str) -> Result<(), String> {
    const BAD: &[char] = &['\\', '/', ':', '*', '?', '"', '<', '>', '|'];
    /// Device names: Windows treats "CON" or "CON.txt" as the device, not a file.
    const RESERVED: &[&str] = &[
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1",
        "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return Err("Please enter a name.".into());
    }
    if trimmed.contains(BAD) || trimmed.chars().any(|c| c.is_control()) {
        return Err("A name can't contain \\ / : * ? \" < > |".into());
    }
    if trimmed.ends_with('.') {
        return Err("A name can't end with a dot.".into());
    }
    let stem = trimmed.split('.').next().unwrap_or("").trim_end();
    if RESERVED.iter().any(|r| r.eq_ignore_ascii_case(stem)) {
        return Err(format!("\"{stem}\" is reserved by Windows. Choose another name."));
    }
    Ok(())
}

/// Create "New folder" (or "New folder (2)", ...) inside `parent`; returns its path.
#[tauri::command]
pub fn create_folder(parent: String, name: String) -> Result<String, String> {
    check_name(&name)?;
    let base = Path::new(&parent);
    let mut candidate = base.join(name.trim());
    let mut n = 2;
    while candidate.exists() {
        candidate = base.join(format!("{} ({})", name.trim(), n));
        n += 1;
    }
    fs::create_dir(&candidate).map_err(|e| e.to_string())?;
    Ok(candidate.to_string_lossy().into_owned())
}

/// Rename a file or folder in place; returns the new path.
#[tauri::command]
pub fn rename_path(path: String, new_name: String) -> Result<String, String> {
    check_name(&new_name)?;
    let from = Path::new(&path);
    let parent = from.parent().ok_or("Can't rename a drive.")?;
    let to = parent.join(new_name.trim());
    // Allow case-only renames ("readme" -> "README") on case-insensitive disks.
    let same_file = to.to_string_lossy().to_lowercase() == from.to_string_lossy().to_lowercase();
    if to.exists() && !same_file {
        return Err(format!("\"{}\" already exists here.", new_name.trim()));
    }
    fs::rename(from, &to).map_err(|e| e.to_string())?;
    Ok(to.to_string_lossy().into_owned())
}

/// Move items to the Recycle Bin (never a permanent delete).
/// Runs off the main thread: a large folder takes long to recycle, and the window must not freeze.
#[tauri::command]
pub async fn delete_to_trash(paths: Vec<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || trash_items(paths))
        .await
        .map_err(|e| e.to_string())?
}

/// `delete_to_trash` on the calling thread. The `trash` crate starts COM on each thread it runs on.
pub(crate) fn trash_items(paths: Vec<String>) -> Result<(), String> {
    // Practice-folder items are deleted for real, so the tutorial never fills the Recycle Bin.
    let (practice, real): (Vec<String>, Vec<String>) =
        paths.into_iter().partition(|p| crate::tutorial::contains(Path::new(p)));
    for p in &practice {
        let path = Path::new(p);
        let res = if path.is_dir() {
            fs::remove_dir_all(path)
        } else {
            fs::remove_file(path)
        };
        res.map_err(|e| format!("{}: {}", path.display(), e))?;
    }
    if real.is_empty() {
        return Ok(());
    }
    trash::delete_all(&real).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::{check_name, natural_cmp};
    use std::cmp::Ordering;

    #[test]
    fn numbers_sort_naturally() {
        assert_eq!(natural_cmp("file2", "file10"), Ordering::Less);
        assert_eq!(natural_cmp("file10", "file2"), Ordering::Greater);
        assert_eq!(natural_cmp("a", "b"), Ordering::Less);
        assert_eq!(natural_cmp("img007", "img7"), Ordering::Equal);
    }

    #[test]
    fn names_that_windows_accepts_pass() {
        for ok in [
            "Report.docx",
            "New Text Document.txt",
            ".gitignore",
            "a b",
            "  padded  ",
            "CONSOLE.txt",
            "com10",
        ] {
            assert!(check_name(ok).is_ok(), "{ok:?} should pass");
        }
    }

    #[test]
    fn names_that_leave_the_folder_fail() {
        for bad in ["..", ".", "", "   ", "..\\x", "../x", "a\\b", "a/b", "C:x"] {
            assert!(check_name(bad).is_err(), "{bad:?} should fail");
        }
    }

    #[test]
    fn names_that_windows_rejects_fail() {
        for bad in [
            "CON",
            "con.txt",
            "Nul",
            "COM1.log",
            "lpt9",
            "AUX .txt",
            "name.",
            "a*b",
            "tab\there",
        ] {
            assert!(check_name(bad).is_err(), "{bad:?} should fail");
        }
    }
}
