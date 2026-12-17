//! Install and uninstall of the search helper. These run elevated: see decision 0006.
use super::*;

// The elevated install and the helper only use folders that admins alone can change, and
// paths that the user cannot redirect. Reasons: docs/decisions/0006-elevated-search-helper.md

/// Program Files, from the shell. Environment variables are not used: the user can set them.
pub(super) fn program_files() -> PathBuf {
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{FOLDERID_ProgramFiles, SHGetKnownFolderPath, KF_FLAG_DEFAULT};
    // SAFETY: on success the shell returns a string allocated with CoTaskMemAlloc. It is
    // copied, then freed exactly once.
    unsafe {
        match SHGetKnownFolderPath(&FOLDERID_ProgramFiles, KF_FLAG_DEFAULT, None) {
            Ok(p) => {
                let s = p.to_string().unwrap_or_default();
                CoTaskMemFree(Some(p.0 as *const _));
                if s.is_empty() {
                    PathBuf::from(r"C:\Program Files")
                } else {
                    PathBuf::from(s)
                }
            }
            Err(_) => PathBuf::from(r"C:\Program Files"),
        }
    }
}

/// A program in the Windows system folder, by full path. A bare name would also be looked
/// up in this app's own folder, which the user can write to.
pub(super) fn system_exe(name: &str) -> PathBuf {
    use windows::Win32::System::SystemInformation::GetSystemDirectoryW;
    let mut buf = [0u16; 260];
    // SAFETY: the buffer is valid for its whole length, and the API writes at most that many
    // characters. It returns the length written, or 0 on failure.
    let n = unsafe { GetSystemDirectoryW(Some(&mut buf)) } as usize;
    let dir = if n > 0 && n < buf.len() {
        String::from_utf16_lossy(&buf[..n])
    } else {
        r"C:\Windows\System32".to_string()
    };
    PathBuf::from(dir).join(name)
}

/// The helper's own folder. Created by the elevated install, so only admins can change it.
pub(super) fn helper_dir() -> PathBuf {
    program_files().join("Column Explorer").join("Search helper")
}

/// Where the helper keeps its index: inside its admin-only folder.
pub(super) fn helper_index_dir() -> PathBuf {
    helper_dir().join("index")
}

pub(super) fn error_file() -> PathBuf {
    helper_dir().join("install-error.txt")
}

/// Holds the path of the app exe that installed the helper (written by the elevated install).
pub(super) fn app_marker() -> PathBuf {
    helper_dir().join("app-path.txt")
}

/// True only if the app that installed the helper is certainly gone: its exe is missing while
/// its drive is there. Unknown cases (no marker, offline drive) keep the helper.
pub(super) fn app_is_gone() -> bool {
    let Ok(text) = std::fs::read_to_string(app_marker()) else {
        return false;
    };
    app_missing(std::path::Path::new(text.trim()))
}

pub(super) fn app_missing(exe: &std::path::Path) -> bool {
    if exe.as_os_str().is_empty() || exe.exists() {
        return false;
    }
    match exe.components().next() {
        Some(std::path::Component::Prefix(p)) => {
            PathBuf::from(format!("{}\\", p.as_os_str().to_string_lossy())).exists()
        }
        _ => false,
    }
}

/// Ask Windows to delete a file or empty folder at the next restart.
pub(super) fn delete_at_restart(path: &std::path::Path) {
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_DELAY_UNTIL_REBOOT};
    // SAFETY: both strings live until the call returns; a null target means "delete".
    let _ = unsafe { MoveFileExW(&HSTRING::from(path.as_os_str()), None, MOVEFILE_DELAY_UNTIL_REBOOT) };
}

/// The app was uninstalled without turning instant search off: remove the task, the index
/// and, at the next restart, this exe and its folder.
pub(super) fn remove_self() {
    let _ = schtasks(&["/Delete", "/TN", TASK, "/F"]);
    let _ = std::fs::remove_dir_all(helper_index_dir());
    let _ = std::fs::remove_file(app_marker());
    let _ = std::fs::remove_file(error_file());
    let dir = helper_dir();
    if let Ok(me) = std::env::current_exe() {
        delete_at_restart(&me);
    }
    delete_at_restart(&dir);
    if let Some(parent) = dir.parent() {
        delete_at_restart(parent);
    }
}

/// Called by the elevated install when it fails. The app reads the file afterwards.
pub fn write_install_error(e: &str) {
    let _ = std::fs::create_dir_all(helper_dir());
    let _ = std::fs::write(error_file(), e);
}

/// Before helper version 4 the helper kept its index in the user's folder. The app removes
/// those files without admin rights; the helper builds a new index in its own folder.
pub fn remove_old_user_files() {
    // An older helper that still runs keeps writing there; leave its files until it is updated.
    let current = match request(&json!({ "op": "status" })) {
        Ok(v) => v["version"].as_u64() == Some(VERSION),
        Err(_) => !task_exists(),
    };
    if current {
        remove_old_files_in(&super::super::index_dir());
    }
}

pub(super) fn remove_old_files_in(dir: &std::path::Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for e in entries.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        let old = (name.starts_with("ntfs-") && (name.ends_with(".bin") || name.ends_with(".tmp")))
            || name == "helper-error.txt";
        if old && e.file_type().map(|t| t.is_file()).unwrap_or(false) {
            let _ = std::fs::remove_file(e.path());
        }
    }
}

pub(super) fn read_install_error() -> Option<String> {
    std::fs::read_to_string(error_file())
        .ok()
        .filter(|s| !s.trim().is_empty())
}

pub(super) fn schtasks(args: &[&str]) -> Result<(), String> {
    let mut cmd = std::process::Command::new(system_exe("schtasks.exe"));
    cmd.args(args);
    crate::fs_ops::run(&mut cmd)
}

pub(super) fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Copy this exe somewhere only admins can change (so the admin task can't be hijacked),
/// register the sign-in task, and start it now.
pub fn install(sid: &str) -> Result<(), String> {
    if !sid.starts_with("S-1-") || !sid.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("Missing account id.".into());
    }
    // Stop a running helper so its file can be replaced.
    let _ = request(&json!({ "op": "quit" }));
    let _ = schtasks(&["/End", "/TN", TASK]);
    std::thread::sleep(Duration::from_millis(500));

    let dir = helper_dir();
    std::fs::create_dir_all(&dir).map_err(|e| format!("Couldn't create {}: {e}", dir.display()))?;
    let _ = std::fs::remove_file(error_file());
    let exe = dir.join("column-explorer-search.exe");
    let me = std::env::current_exe().map_err(|e| e.to_string())?;
    let mut copied = false;
    for _ in 0..10 {
        if std::fs::copy(&me, &exe).is_ok() {
            copied = true;
            break;
        }
        std::thread::sleep(Duration::from_millis(300));
    }
    if !copied {
        return Err(format!("Couldn't copy the search helper to {}.", dir.display()));
    }

    let xml = format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Keeps Column Explorer's instant file search up to date.</Description></RegistrationInfo>
  <Triggers><LogonTrigger><Enabled>true</Enabled><UserId>{sid}</UserId></LogonTrigger></Triggers>
  <Principals><Principal id="Author"><UserId>{sid}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>HighestAvailable</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>true</Hidden>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author"><Exec><Command>{}</Command><Arguments>--search-helper</Arguments></Exec></Actions>
</Task>
"#,
        xml_escape(&exe.to_string_lossy())
    );
    // Task Scheduler wants the XML as UTF-16 with a byte order mark.
    let mut bytes = vec![0xFF, 0xFE];
    for u in xml.encode_utf16() {
        bytes.extend_from_slice(&u.to_le_bytes());
    }
    // In the admin-only helper folder: a program without admin rights can't swap the file
    // between this write and the read by Task Scheduler.
    let xml_path = dir.join("task.xml");
    std::fs::write(app_marker(), me.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
    std::fs::write(&xml_path, bytes).map_err(|e| e.to_string())?;
    let created = schtasks(&["/Create", "/TN", TASK, "/XML", &xml_path.to_string_lossy(), "/F"]);
    let _ = std::fs::remove_file(&xml_path);
    created.map_err(|e| format!("Couldn't register the search task: {e}"))?;
    schtasks(&["/Run", "/TN", TASK]).map_err(|e| format!("Couldn't start the search helper: {e}"))
}

pub fn uninstall() -> Result<(), String> {
    let _ = request(&json!({ "op": "quit" }));
    let _ = schtasks(&["/End", "/TN", TASK]);
    let result = schtasks(&["/Delete", "/TN", TASK, "/F"]);
    std::thread::sleep(Duration::from_millis(500));
    // The whole admin-only folder: the exe, its index and any error file.
    let dir = helper_dir();
    let _ = std::fs::remove_dir_all(&dir);
    remove_if_empty(dir.parent());
    result
}

/// Remove `Program Files\Column Explorer` only when nothing else is in it. A machine-wide
/// install of the app uses the same folder, so `remove_dir_all` would be wrong here.
pub(super) fn remove_if_empty(dir: Option<&std::path::Path>) {
    if let Some(dir) = dir {
        // `remove_dir` fails on a folder that is not empty, which is what we want.
        let _ = std::fs::remove_dir(dir);
    }
}
