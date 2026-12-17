//! File operations behind the right-click menu and toolbar: paste (copy/move),
//! new file, compress to ZIP, "Always keep on this device" / "Free up space",
//! Open with, Properties, new window and external terminals.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

/// Run a helper program without flashing a console window on Windows.
pub(crate) fn quiet(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

pub(crate) fn run(cmd: &mut Command) -> Result<(), String> {
    let out = quiet(cmd).output().map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(())
    } else {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        Err(if err.is_empty() {
            "The command failed.".into()
        } else {
            err
        })
    }
}

/// "report.pdf" -> "report - Copy.pdf", then "report - Copy (2).pdf", ...
fn unique_copy_name(dir: &Path, name: &str, is_dir: bool) -> PathBuf {
    let (stem, ext) = match (is_dir, name.rfind('.')) {
        (false, Some(i)) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    let mut n = 1;
    loop {
        let candidate = if n == 1 {
            format!("{} - Copy{}", stem, ext)
        } else {
            format!("{} - Copy ({}){}", stem, n, ext)
        };
        let p = dir.join(candidate);
        if !taken(&p) {
            return p;
        }
        n += 1;
    }
}

/// True when something is at `p`, also a link whose target is gone.
fn taken(p: &Path) -> bool {
    fs::symlink_metadata(p).is_ok()
}

/// A copy stops with an error below this many nested folders (#31). Links are never followed,
/// so only a real folder this deep can reach it; the limit is a last guard.
pub(crate) const MAX_COPY_DEPTH: usize = 256;

/// Copy a file or a folder. Folder links (junctions) and symbolic links are copied as links
/// that point where the original points, like `robocopy /SJ /SL`. A copy never follows a
/// link: a link back to a folder above cannot repeat the copy, and a link to a large folder
/// copies only the link.
fn copy_tree(from: &Path, to: &Path) -> Result<(), String> {
    // A list of work instead of recursion: no folder depth can overflow the thread's stack.
    let mut todo = vec![(from.to_path_buf(), to.to_path_buf(), 0)];
    while let Some((from, to, depth)) = todo.pop() {
        if depth > MAX_COPY_DEPTH {
            return Err(format!("\"{}\" is inside too many folders to copy.", from.display()));
        }
        let meta = fs::symlink_metadata(&from).map_err(|e| e.to_string())?;
        if meta.file_type().is_symlink() {
            // On Windows this is true for junctions too.
            copy_link(&from, &to).map_err(|e| e.to_string())?;
        } else if meta.is_dir() {
            // create_dir, not create_dir_all: a copy never merges into a folder that is there.
            fs::create_dir(&to).map_err(|e| e.to_string())?;
            for entry in fs::read_dir(&from).map_err(|e| e.to_string())? {
                let entry = entry.map_err(|e| e.to_string())?;
                todo.push((entry.path(), to.join(entry.file_name()), depth + 1));
            }
        } else {
            fs::copy(&from, &to).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// Make a link at `to` with the same target as the link `from`.
#[cfg(windows)]
fn copy_link(from: &Path, to: &Path) -> std::io::Result<()> {
    use std::os::windows::fs::{symlink_dir, symlink_file, FileTypeExt};
    if junction::exists(from)? {
        return junction::create(junction::get_target(from)?, to);
    }
    let target = fs::read_link(from)?;
    let made = if fs::symlink_metadata(from)?.file_type().is_symlink_dir() {
        symlink_dir(&target, to)
    } else {
        symlink_file(&target, to)
    };
    // ERROR_PRIVILEGE_NOT_HELD: making a symbolic link needs Developer Mode or admin rights.
    made.map_err(|e| match e.raw_os_error() {
        Some(1314) => std::io::Error::other(format!(
            "Windows didn't let the app copy the symbolic link \"{}\". Turn on Developer Mode in Settings, or copy it in File Explorer.",
            from.display()
        )),
        _ => e,
    })
}

#[cfg(not(windows))]
fn copy_link(from: &Path, to: &Path) -> std::io::Result<()> {
    std::os::unix::fs::symlink(fs::read_link(from)?, to)
}

/// True when `child` is `parent` or inside it. Compares real locations: both paths are
/// resolved first, so another spelling of a folder (forward slashes, a short name such as
/// PROGRA~1, a folder link or a `subst` drive) is still found (#31). Windows ignores case.
fn is_inside(child: &Path, parent: &Path) -> bool {
    match (fs::canonicalize(child), fs::canonicalize(parent)) {
        (Ok(c), Ok(p)) => text_inside(&c, &p),
        // A path that can't be resolved: compare the text, the best we can do.
        _ => text_inside(child, parent),
    }
}

fn text_inside(child: &Path, parent: &Path) -> bool {
    let norm = |p: &Path| p.to_string_lossy().replace('/', "\\").to_lowercase();
    let (c, p) = (norm(child), norm(parent));
    let p = p.trim_end_matches('\\');
    c.trim_end_matches('\\') == p || c.starts_with(&format!("{p}\\"))
}

pub(crate) fn paste_one(src: &Path, dest_dir: &Path, cut: bool) -> Result<PathBuf, String> {
    let name = src
        .file_name()
        .ok_or("Can't copy a drive.")?
        .to_string_lossy()
        .into_owned();
    let is_dir = src.is_dir();
    // A link is copied or moved as a link, never followed, so it can go anywhere, even
    // into the folder it points to.
    let is_link = fs::symlink_metadata(src).is_ok_and(|m| m.file_type().is_symlink());
    if is_dir && !is_link && is_inside(dest_dir, src) {
        return Err(format!("Can't put \"{}\" inside itself.", name));
    }
    let same_folder = src
        .parent()
        .map(|p| is_inside(p, dest_dir) && is_inside(dest_dir, p))
        .unwrap_or(false);
    if cut && same_folder {
        return Ok(src.to_path_buf()); // moving into the folder it's already in
    }
    let mut target = dest_dir.join(&name);
    if taken(&target) {
        target = unique_copy_name(dest_dir, &name, is_dir);
    }
    if cut {
        // A rename is instant on the same drive; across drives fall back to copy + Recycle Bin.
        // The original goes to the Recycle Bin only after the whole copy succeeded.
        if fs::rename(src, &target).is_err() {
            copy_tree(src, &target)?;
            trash::delete(src).map_err(|e| e.to_string())?;
        }
    } else {
        copy_tree(src, &target)?;
    }
    Ok(target)
}

/// Paste files copied or cut in the app into `dest`. Runs off the UI thread.
#[tauri::command]
pub async fn paste_items(paths: Vec<String>, dest: String, cut: bool) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dest = PathBuf::from(dest);
        let mut out = Vec::new();
        for p in paths {
            out.push(paste_one(Path::new(&p), &dest, cut)?.to_string_lossy().into_owned());
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Create an empty file such as "New Text Document.txt"; returns its path.
#[tauri::command]
pub fn create_file(parent: String, name: String) -> Result<String, String> {
    crate::fs_commands::check_name(&name)?;
    let name = name.trim();
    let dir = Path::new(&parent);
    let mut target = dir.join(name);
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    let mut n = 2;
    while target.exists() {
        target = dir.join(format!("{} ({}){}", stem, n, ext));
        n += 1;
    }
    fs::File::create(&target).map_err(|e| e.to_string())?;
    Ok(target.to_string_lossy().into_owned())
}

fn ps_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

/// Compress files/folders into a ZIP next to the first item; returns the ZIP path.
#[tauri::command]
pub async fn compress_to_zip(paths: Vec<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let first = Path::new(paths.first().ok_or("Nothing selected.")?);
        let dir = first.parent().ok_or("Can't compress a drive.")?;
        let stem = first
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| "Archive".into());
        let mut zip = dir.join(format!("{}.zip", stem));
        let mut n = 2;
        while zip.exists() {
            zip = dir.join(format!("{} ({}).zip", stem, n));
            n += 1;
        }
        let list = paths.iter().map(|p| ps_quote(p)).collect::<Vec<_>>().join(",");
        let script = format!(
            "Compress-Archive -LiteralPath {} -DestinationPath {}",
            list,
            ps_quote(&zip.to_string_lossy())
        );
        run(Command::new("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", &script]))?;
        Ok(zip.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// OneDrive/SharePoint: `keep` = true pins (Always keep on this device),
/// false frees up space (back to online-only). Uses the same attributes as Explorer.
#[tauri::command]
pub async fn set_keep_on_device(path: String, keep: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let flags: [&str; 2] = if keep { ["+P", "-U"] } else { ["-P", "+U"] };
        run(Command::new("attrib").args([flags[0], flags[1], &path]))?;
        if Path::new(&path).is_dir() {
            let inner = format!("{}\\*", path.trim_end_matches('\\'));
            run(Command::new("attrib").args([flags[0], flags[1], &inner, "/S", "/D"]))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Show the Windows "Open with" app picker.
#[tauri::command]
pub fn open_with(path: String) -> Result<(), String> {
    Command::new("rundll32.exe")
        .arg(format!("shell32.dll,OpenAs_RunDLL {}", path))
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Show the Windows Properties dialog for a file or folder.
#[tauri::command]
pub fn show_properties(path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Shell::{SHObjectProperties, SHOP_FILEPATH};
        let wide: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
        let ok = unsafe {
            SHObjectProperties(
                std::ptr::null_mut(),
                SHOP_FILEPATH as _,
                wide.as_ptr(),
                std::ptr::null(),
            )
        };
        if ok == 0 {
            return Err("Windows couldn't open Properties for this item.".into());
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        Err("Properties is only available on Windows.".into())
    }
}

/// Open another Column Explorer window at `path` (in this same app, so it opens at once).
#[tauri::command]
pub fn open_new_window(app: tauri::AppHandle, path: String) -> Result<(), String> {
    crate::background::new_window(&app, Some(&path))
}

/// The folder passed on the command line (Win+E, "Open in Column Explorer").
#[tauri::command]
pub fn initial_path() -> Option<String> {
    crate::background::path_arg(&std::env::args().collect::<Vec<_>>())
}

/// Open Windows Terminal (outside the app) in `cwd`.
#[tauri::command]
pub fn open_windows_terminal(cwd: String) -> Result<(), String> {
    Command::new("wt.exe")
        .args(["-d", &cwd])
        .spawn()
        .map(|_| ())
        .map_err(|_| "Windows Terminal isn't installed. You can get it from the Microsoft Store.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copy_names() {
        let dir = std::env::temp_dir().join(format!("ce-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        assert_eq!(
            unique_copy_name(&dir, "a.txt", false).file_name().unwrap(),
            "a - Copy.txt"
        );
        fs::write(dir.join("a - Copy.txt"), "").unwrap();
        assert_eq!(
            unique_copy_name(&dir, "a.txt", false).file_name().unwrap(),
            "a - Copy (2).txt"
        );
        assert_eq!(unique_copy_name(&dir, "v1.2", true).file_name().unwrap(), "v1.2 - Copy");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn paste_copy_and_move() {
        let root = std::env::temp_dir().join(format!("ce-paste-{}", std::process::id()));
        let (a, b) = (root.join("a"), root.join("b"));
        fs::create_dir_all(a.join("sub")).unwrap();
        fs::create_dir_all(&b).unwrap();
        fs::write(a.join("sub").join("f.txt"), "hi").unwrap();
        // copy folder into b
        let copied = paste_one(&a.join("sub"), &b, false).unwrap();
        assert_eq!(fs::read_to_string(copied.join("f.txt")).unwrap(), "hi");
        // copy into same folder makes "- Copy"
        let dup = paste_one(&a.join("sub"), &a, false).unwrap();
        assert!(dup.ends_with("sub - Copy"));
        // can't paste a folder into itself
        assert!(paste_one(&a, &a.join("sub"), false).is_err());
        // move
        let moved = paste_one(&a.join("sub").join("f.txt"), &b, true).unwrap();
        assert!(moved.exists() && !a.join("sub").join("f.txt").exists());
        fs::remove_dir_all(&root).unwrap();
    }
}
