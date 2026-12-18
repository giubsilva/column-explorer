//! Permanent delete (Shift+Delete). The UI asks the user before it calls this.
//! A folder link (junction or symbolic link) is never followed: only the link goes.

use std::fs;
use std::os::windows::fs::FileTypeExt;
use std::path::{Component, Path};

/// Deletes items for good, without the Recycle Bin. The UI asks the user first.
/// Runs off the main thread, so a large folder does not freeze the window.
#[tauri::command]
pub async fn delete_permanently(paths: Vec<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || delete_all(&paths))
        .await
        .map_err(|e| e.to_string())?
}

/// Deletes each item. One failure does not stop the rest: the error names every item that stayed.
pub(crate) fn delete_all(paths: &[String]) -> Result<(), String> {
    let failed: Vec<String> = paths.iter().filter_map(|p| delete_one(Path::new(p)).err()).collect();
    if failed.is_empty() {
        Ok(())
    } else {
        Err(failed.join("\n"))
    }
}

/// Deletes one item. A folder link loses only the link; the folder it points to stays.
pub(crate) fn delete_one(path: &Path) -> Result<(), String> {
    let err = |e: String| format!("{}: {e}", path.display());
    check_path(path).map_err(|e| err(e.to_string()))?;
    let meta = fs::symlink_metadata(path).map_err(|e| err(e.to_string()))?;
    let kind = meta.file_type();
    let res = if kind.is_symlink_dir() {
        // remove_dir on a junction or folder symlink removes the link, not its target.
        fs::remove_dir(path)
    } else if kind.is_dir() {
        // remove_dir_all removes links inside the folder and never follows them (Rust 1.58.1 and later).
        fs::remove_dir_all(path)
    } else {
        // Windows refuses to delete a read-only file; Explorer deletes it after the same question.
        let mut perms = meta.permissions();
        if !kind.is_symlink() && perms.readonly() {
            #[allow(
                clippy::permissions_set_readonly_false,
                reason = "on Windows this only clears the read-only attribute"
            )]
            perms.set_readonly(false);
            fs::set_permissions(path, perms).map_err(|e| err(e.to_string()))?;
        }
        fs::remove_file(path)
    };
    res.map_err(|e| err(e.to_string()))
}

/// Refuses a path that is not a full path, names a whole drive, or contains `..`.
pub(crate) fn check_path(path: &Path) -> Result<(), &'static str> {
    if !path.is_absolute() {
        return Err("not a full path");
    }
    if path.parent().is_none() {
        return Err("a whole drive cannot be deleted");
    }
    if path.components().any(|c| c == Component::ParentDir) {
        return Err("the path contains \"..\"");
    }
    Ok(())
}
