//! The search helper: a copy of this app started with `--search-helper` at sign-in by a
//! Task Scheduler task with admin rights (installed once, with one admin prompt). It
//! keeps an index of every NTFS drive (see ntfs.rs) and answers name searches over a
//! named pipe that only the signed-in user can use. While nothing changes on disk it
//! waits inside Windows and uses no CPU.

use super::index::{sort_hits, Hit, Index};
use super::matcher::{Only, Query};
use super::ntfs::{NtfsIndex, Volume};
use super::{DriveStatus, InstantStatus};
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Read, Write};
use std::os::windows::fs::OpenOptionsExt;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, RwLock};
use std::time::Duration;

const PIPE: &str = r"\\.\pipe\ColumnExplorerSearch";
const TASK: &str = "Column Explorer Search";
/// Bumped when the helper changes, so the app can offer to update an older one.
const VERSION: u64 = 4;

// ---------------------------------------------------------------- app side

/// Send one request to the helper and read its one-line answer.
fn request(req: &Value) -> Result<Value, String> {
    let mut pipe = None;
    for _ in 0..25 {
        // Identification only: if another program ever owned this pipe name, it could not act
        // with this process's rights (this also runs inside the elevated install).
        match std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .security_qos_flags(windows::Win32::Storage::FileSystem::SECURITY_IDENTIFICATION.0)
            .open(PIPE)
        {
            Ok(p) => {
                pipe = Some(p);
                break;
            }
            // 231 = pipe busy (another search is being answered): try again shortly.
            Err(e) if e.raw_os_error() == Some(231) => std::thread::sleep(Duration::from_millis(20)),
            Err(_) => return Err("The search helper isn't running.".into()),
        }
    }
    let mut pipe = pipe.ok_or("The search helper is busy.")?;
    let mut line = serde_json::to_vec(req).map_err(|e| e.to_string())?;
    line.push(b'\n');
    pipe.write_all(&line).map_err(|e| e.to_string())?;
    let mut answer = String::new();
    BufReader::new(pipe).read_line(&mut answer).map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(&answer).map_err(|e| e.to_string())?;
    match v.get("error").and_then(Value::as_str) {
        Some(e) => Err(e.to_string()),
        None => Ok(v),
    }
}

/// Name search on one drive. Fails if the helper isn't running or that drive isn't ready,
/// so the caller can fall back to walking.
pub fn query(
    q: &Query,
    scope: Option<&str>,
    letter: char,
    hidden: bool,
    limit: usize,
) -> Result<(Vec<Hit>, usize), String> {
    let v = request(
        &json!({ "op": "search", "q": q.phrase, "only": q.only.as_str(), "exts": q.exts, "scope": scope, "drive": letter.to_string(), "hidden": hidden, "limit": limit }),
    )?;
    let hits: Vec<Hit> = serde_json::from_value(v["hits"].clone()).map_err(|e| e.to_string())?;
    Ok((hits, v["total"].as_u64().unwrap_or(0) as usize))
}

fn task_exists() -> bool {
    let mut cmd = std::process::Command::new(system_exe("schtasks.exe"));
    cmd.args(["/Query", "/TN", TASK]);
    crate::fs_ops::quiet(&mut cmd)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

pub fn status() -> InstantStatus {
    match request(&json!({ "op": "status" })) {
        Ok(v) => {
            let drives: Vec<DriveStatus> = serde_json::from_value(v["drives"].clone()).unwrap_or_default();
            let ready = !drives.is_empty() && drives.iter().all(|d| d.state == "ready" || d.state == "offline");
            InstantStatus {
                state: if ready { "ready" } else { "starting" }.into(),
                installed: true,
                outdated: v["version"].as_u64() != Some(VERSION),
                drives,
                message: None,
            }
        }
        Err(_) => {
            let installed = task_exists();
            InstantStatus {
                state: if installed { "starting" } else { "off" }.into(),
                installed,
                message: if installed { read_install_error() } else { None },
                ..Default::default()
            }
        }
    }
}

/// This user's account id (SID), from `whoami`.
fn user_sid() -> Result<String, String> {
    let mut cmd = std::process::Command::new(system_exe("whoami.exe"));
    cmd.args(["/user", "/fo", "csv", "/nh"]);
    let out = crate::fs_ops::quiet(&mut cmd).output().map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&out.stdout);
    let sid = text
        .trim()
        .rsplit(',')
        .next()
        .unwrap_or("")
        .trim_matches('"')
        .to_string();
    if sid.starts_with("S-1-") && sid.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        Ok(sid)
    } else {
        Err("Couldn't read your Windows account id.".into())
    }
}

/// Run this exe with admin rights (Windows shows its admin prompt) and wait for it.
fn run_elevated(args: &str) -> Result<(), String> {
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject, INFINITE};
    use windows::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
    use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let (verb, file, params) = (
        HSTRING::from("runas"),
        HSTRING::from(exe.as_os_str()),
        HSTRING::from(args),
    );
    let mut info = SHELLEXECUTEINFOW {
        cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS,
        lpVerb: PCWSTR(verb.as_ptr()),
        lpFile: PCWSTR(file.as_ptr()),
        lpParameters: PCWSTR(params.as_ptr()),
        nShow: SW_HIDE.0,
        ..Default::default()
    };
    unsafe { ShellExecuteExW(&mut info) }
        .map_err(|_| "Instant search wasn't turned on (the admin prompt was declined).".to_string())?;
    if info.hProcess.is_invalid() {
        return Ok(());
    }
    let mut code = 1u32;
    unsafe {
        WaitForSingleObject(info.hProcess, INFINITE);
        let _ = GetExitCodeProcess(info.hProcess, &mut code);
        let _ = CloseHandle(info.hProcess);
    }
    if code == 0 {
        Ok(())
    } else {
        Err(read_install_error().unwrap_or_else(|| "Setting up instant search failed.".into()))
    }
}

pub fn enable() -> Result<(), String> {
    let sid = user_sid()?;
    run_elevated(&format!("--install-search-helper {sid}"))?;
    // Give the helper a moment to open its pipe.
    for _ in 0..50 {
        if request(&json!({ "op": "status" })).is_ok() {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    Ok(())
}

pub fn disable() -> Result<(), String> {
    run_elevated("--uninstall-search-helper")
}

mod install;
mod service;
#[cfg(test)]
mod tests;

use install::*;
pub use install::{install, remove_old_user_files, uninstall, write_install_error};
pub use service::serve;
