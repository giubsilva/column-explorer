//! Text files for the editor tab: open and save (issue #4, decision 0014).
//! A save never leaves a half-written file. The new text goes into a temporary file in the
//! same folder first. Then Windows replaces the file with it in one step.

mod text;

use crate::fs_commands::{sync_state, to_millis};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
pub(crate) use text::{decode, encode, split_lines};

/// Size limits for the editor. Tests use smaller limits.
#[derive(Clone, Copy)]
pub(crate) struct Limits {
    /// Larger files open read-only, so the editor stays fast.
    pub read_only_over: u64,
    /// Larger files do not open in the editor.
    pub max_open: u64,
}

pub(crate) const LIMITS: Limits = Limits {
    read_only_over: 5 * 1024 * 1024,
    max_open: 50 * 1024 * 1024,
};

/// How the bytes of a file are stored. A save writes the file back the same way.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Encoding {
    Utf8,
    /// UTF-8 that starts with a byte order mark.
    Utf8Bom,
    Utf16Le,
    Utf16Be,
    /// The PC's old Windows code page. Opens read-only: a save could change characters.
    Ansi,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum LineEnding {
    Crlf,
    Lf,
}

/// Why a file opened read-only.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ReadOnlyReason {
    /// Larger than `Limits::read_only_over`.
    Large,
    /// The file has the Windows read-only attribute.
    Attribute,
    /// Old code page, or bytes that are not valid in the file's encoding.
    Encoding,
}

/// An open text file. Lines in `text` end with `\n` only.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TextFile {
    pub text: String,
    pub encoding: Encoding,
    pub line_ending: LineEnding,
    /// The file had both CRLF and LF. A save writes `line_ending` on every line.
    pub mixed_line_endings: bool,
    /// Size and change time when the file was read. A save compares them to find changes by other programs.
    pub size: u64,
    pub modified: Option<u64>,
    pub read_only: Option<ReadOnlyReason>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveRequest {
    pub path: String,
    pub text: String,
    pub encoding: Encoding,
    pub line_ending: LineEnding,
    /// `size` and `modified` from the last open or save.
    pub size: u64,
    pub modified: Option<u64>,
    /// The user chose to replace changes by another program, or to create the file again.
    pub overwrite: bool,
}

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    pub size: u64,
    pub modified: Option<u64>,
}

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum EditorError {
    /// An online-only cloud file. Reading it makes the sync app download it, so ask first.
    Cloud,
    TooLarge {
        size: u64,
    },
    /// Not text: it has NUL characters.
    Binary,
    /// A folder, a device or a relative path.
    NotFile,
    /// Save: the editor did not open this file in this session.
    NotOpened,
    ReadOnly,
    /// Save: another program changed the file after the editor read it.
    Changed,
    /// Save: the file is gone.
    Missing,
    Io {
        message: String,
    },
}

impl From<io::Error> for EditorError {
    fn from(e: io::Error) -> Self {
        EditorError::Io { message: e.to_string() }
    }
}

/// The files that the editor opened in this session. Only these can be saved,
/// so the UI cannot write to a path it never opened.
#[derive(Default, Clone)]
pub struct OpenedFiles(Arc<Mutex<HashSet<String>>>);

impl OpenedFiles {
    /// Windows compares paths without case.
    fn key(real: &Path) -> String {
        real.to_string_lossy().to_lowercase()
    }

    fn add(&self, real: &Path) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).insert(Self::key(real));
    }

    fn has(&self, real: &Path) -> bool {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .contains(&Self::key(real))
    }
}

/// Runs off the main thread: a large file or a slow network drive must not freeze the window.
#[tauri::command]
pub async fn read_text_file(
    opened: tauri::State<'_, OpenedFiles>,
    path: String,
    allow_download: bool,
) -> Result<TextFile, EditorError> {
    let opened = opened.inner().clone();
    tauri::async_runtime::spawn_blocking(move || open(&path, allow_download, &opened, LIMITS))
        .await
        .map_err(|e| EditorError::Io { message: e.to_string() })?
}

#[tauri::command]
pub async fn save_text_file(opened: tauri::State<'_, OpenedFiles>, request: SaveRequest) -> Result<Saved, EditorError> {
    let opened = opened.inner().clone();
    tauri::async_runtime::spawn_blocking(move || save(&request, &opened))
        .await
        .map_err(|e| EditorError::Io { message: e.to_string() })?
}

/// The real path of `path` (links resolved). For a file that is gone, its real folder plus its name.
fn resolve(path: &str) -> Result<PathBuf, EditorError> {
    let p = Path::new(path);
    let lower = path.replace('/', "\\").to_ascii_lowercase();
    if !p.is_absolute() || lower.starts_with(r"\\.\") || lower.starts_with(r"\\?\globalroot") {
        return Err(EditorError::NotFile);
    }
    match fs::canonicalize(p) {
        Ok(real) => Ok(real),
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            let (Some(parent), Some(name)) = (p.parent(), p.file_name()) else {
                return Err(EditorError::NotFile);
            };
            Ok(fs::canonicalize(parent).map_err(|_| EditorError::Missing)?.join(name))
        }
        Err(e) => Err(e.into()),
    }
}

pub(crate) fn open(
    path: &str,
    allow_download: bool,
    opened: &OpenedFiles,
    limits: Limits,
) -> Result<TextFile, EditorError> {
    let real = resolve(path)?;
    let meta = fs::metadata(&real).map_err(|e| match e.kind() {
        io::ErrorKind::NotFound => EditorError::Missing,
        _ => e.into(),
    })?;
    if !meta.is_file() {
        return Err(EditorError::NotFile);
    }
    if !allow_download && sync_state(&meta, false) == Some("cloud") {
        return Err(EditorError::Cloud);
    }
    if meta.len() > limits.max_open {
        return Err(EditorError::TooLarge { size: meta.len() });
    }
    let file = fs::File::open(&real)?;
    // Read size and time before the bytes: a change during the read then shows as a change at save.
    let meta = file.metadata()?;
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    (&file).take(limits.max_open + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limits.max_open {
        return Err(EditorError::TooLarge {
            size: bytes.len() as u64,
        });
    }
    let decoded = decode(&bytes)?;
    let (text, line_ending, mixed_line_endings) = split_lines(&decoded.text);
    let read_only = if meta.permissions().readonly() {
        Some(ReadOnlyReason::Attribute)
    } else if decoded.encoding == Encoding::Ansi || decoded.lossy {
        Some(ReadOnlyReason::Encoding)
    } else if meta.len() > limits.read_only_over {
        Some(ReadOnlyReason::Large)
    } else {
        None
    };
    opened.add(&real);
    Ok(TextFile {
        text,
        encoding: decoded.encoding,
        line_ending,
        mixed_line_endings,
        size: meta.len(),
        modified: to_millis(meta.modified()),
        read_only,
    })
}

pub(crate) fn save(req: &SaveRequest, opened: &OpenedFiles) -> Result<Saved, EditorError> {
    let real = resolve(&req.path)?;
    if !opened.has(&real) {
        return Err(EditorError::NotOpened);
    }
    let bytes = encode(&req.text, req.encoding, req.line_ending)?;
    match fs::metadata(&real) {
        Ok(meta) => {
            if !meta.is_file() {
                return Err(EditorError::NotFile);
            }
            if meta.permissions().readonly() {
                return Err(EditorError::ReadOnly);
            }
            let changed = meta.len() != req.size || to_millis(meta.modified()) != req.modified;
            if changed && !req.overwrite {
                return Err(EditorError::Changed);
            }
            replace_file(&real, &bytes)?;
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            if !req.overwrite {
                return Err(EditorError::Missing);
            }
            let tmp = write_temp(&real, &bytes)?;
            fs::rename(&tmp, &real).inspect_err(|_| {
                let _ = fs::remove_file(&tmp);
            })?;
        }
        Err(e) => return Err(e.into()),
    }
    let meta = fs::metadata(&real)?;
    Ok(Saved {
        size: meta.len(),
        modified: to_millis(meta.modified()),
    })
}

/// Write `bytes` to a new file next to `real`. The name starts with a dot, so file lists hide it.
fn write_temp(real: &Path, bytes: &[u8]) -> io::Result<PathBuf> {
    let dir = real
        .parent()
        .ok_or_else(|| io::Error::other("The file has no folder."))?;
    let name = real.file_name().unwrap_or_default().to_string_lossy();
    for i in 0..100 {
        let tmp = dir.join(format!(".{name}.{i}.ce-save"));
        match fs::OpenOptions::new().write(true).create_new(true).open(&tmp) {
            Ok(mut f) => {
                // sync_all: the text is on the disk before the old file goes.
                let done = f.write_all(bytes).and_then(|()| f.sync_all());
                drop(f);
                return match done {
                    Ok(()) => Ok(tmp),
                    Err(e) => {
                        let _ = fs::remove_file(&tmp);
                        Err(e)
                    }
                };
            }
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(io::Error::other("Could not make a temporary file next to the file."))
}

/// Replace `real` with new bytes in one step. ReplaceFileW keeps the file's attributes,
/// permissions, creation time and alternate data streams.
#[cfg(windows)]
fn replace_file(real: &Path, bytes: &[u8]) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::ERROR_UNABLE_TO_MOVE_REPLACEMENT;
    use windows_sys::Win32::Storage::FileSystem::{
        ReplaceFileW, REPLACEFILE_IGNORE_ACL_ERRORS, REPLACEFILE_IGNORE_MERGE_ERRORS,
    };
    let tmp = write_temp(real, bytes)?;
    let wide = |p: &Path| -> Vec<u16> { p.as_os_str().encode_wide().chain(Some(0)).collect() };
    let (target, replacement) = (wide(real), wide(&tmp));
    // SAFETY: both strings end with NUL and live until the call returns. The other pointers may be null.
    let ok = unsafe {
        ReplaceFileW(
            target.as_ptr(),
            replacement.as_ptr(),
            std::ptr::null(),
            REPLACEFILE_IGNORE_MERGE_ERRORS | REPLACEFILE_IGNORE_ACL_ERRORS,
            std::ptr::null(),
            std::ptr::null(),
        )
    } != 0;
    if ok {
        return Ok(());
    }
    let err = io::Error::last_os_error();
    if err.raw_os_error() == Some(ERROR_UNABLE_TO_MOVE_REPLACEMENT as i32) && !real.exists() {
        // Windows removed the old file but did not rename the new one. Finish the rename.
        // Never remove the temporary file here: it holds the only copy of the text.
        return fs::rename(&tmp, real);
    }
    let _ = fs::remove_file(&tmp);
    Err(err)
}

#[cfg(not(windows))]
fn replace_file(real: &Path, bytes: &[u8]) -> io::Result<()> {
    let tmp = write_temp(real, bytes)?;
    fs::rename(&tmp, real).inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })
}
