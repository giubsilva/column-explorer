//! Start-up timing and memory use, shown in Settings next to "Keep ready in the background".
//!
//! - Cold start: from the moment Windows created the process to the first folder drawn.
//! - Warm open: from a request to show the hidden window (tray, Win+E, shortcut) to the
//!   window drawn again.
//!
//! Set the environment variable COLUMN_EXPLORER_PERF_LOG to a file path to also append
//! each measurement to that file (used to compare versions).

use serde::Serialize;
use std::sync::Mutex;
use std::time::Instant;

/// When the hidden window was last asked to show (for the warm-open time).
static SHOW_REQUESTED: Mutex<Option<Instant>> = Mutex::new(None);

pub fn mark_show_requested() {
    *SHOW_REQUESTED.lock().unwrap() = Some(Instant::now());
}

/// Milliseconds since Windows created this process.
fn process_age_ms() -> f64 {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::Foundation::FILETIME;
        use windows::Win32::System::SystemInformation::GetSystemTimeAsFileTime;
        use windows::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes};
        let (mut created, mut exit, mut kernel, mut user) = (
            FILETIME::default(),
            FILETIME::default(),
            FILETIME::default(),
            FILETIME::default(),
        );
        if GetProcessTimes(GetCurrentProcess(), &mut created, &mut exit, &mut kernel, &mut user).is_ok() {
            let now = GetSystemTimeAsFileTime();
            let t = |f: FILETIME| ((f.dwHighDateTime as u64) << 32) | f.dwLowDateTime as u64;
            // FILETIME counts 100-nanosecond steps.
            return t(now).saturating_sub(t(created)) as f64 / 10_000.0;
        }
    }
    0.0
}

fn log(kind: &str, ms: f64) {
    if let Some(path) = std::env::var_os("COLUMN_EXPLORER_PERF_LOG") {
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(f, "{kind}\t{ms:.0}\t{}", env!("CARGO_PKG_VERSION"));
        }
    }
}

/// Called by the page once its first folder is on screen. Returns the cold-start time in
/// ms, or None when the app started hidden at sign-in (nobody was waiting for it).
#[tauri::command]
pub fn startup_done() -> Option<f64> {
    if crate::background::started_hidden() {
        return None;
    }
    let ms = process_age_ms();
    log("cold", ms);
    Some(ms)
}

/// Called by the page after it is drawn again following a show request. Returns the
/// warm-open time in ms (None if no show was pending).
#[tauri::command]
pub fn shown_done() -> Option<f64> {
    let at = SHOW_REQUESTED.lock().unwrap().take()?;
    let ms = at.elapsed().as_secs_f64() * 1000.0;
    log("warm", ms);
    Some(ms)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryUse {
    /// Private memory of the app and its WebView2 (Edge) helper processes, in bytes.
    pub bytes: u64,
    pub processes: u32,
}

/// Memory the app uses now, its web view helper processes included.
#[tauri::command]
pub fn memory_use() -> MemoryUse {
    #[cfg(windows)]
    {
        windows_memory()
    }
    #[cfg(not(windows))]
    {
        MemoryUse { bytes: 0, processes: 0 }
    }
}

#[cfg(windows)]
fn windows_memory() -> MemoryUse {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::ProcessStatus::{
        GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS, PROCESS_MEMORY_COUNTERS_EX,
    };
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};

    let me = std::process::id();
    let mut pairs: Vec<(u32, u32, String)> = vec![];
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return MemoryUse { bytes: 0, processes: 0 };
        };
        let mut e = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snap, &mut e).is_ok() {
            loop {
                let len = e.szExeFile.iter().position(|&c| c == 0).unwrap_or(e.szExeFile.len());
                let name = String::from_utf16_lossy(&e.szExeFile[..len]).to_lowercase();
                pairs.push((e.th32ParentProcessID, e.th32ProcessID, name));
                if Process32NextW(snap, &mut e).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }
    // The app and the web view processes below it (not terminals' shells and programs).
    let mut found = vec![me];
    let mut frontier = vec![me];
    while let Some(p) = frontier.pop() {
        for (parent, child, name) in &pairs {
            if *parent == p && *child != 0 && !found.contains(child) && name.starts_with("msedgewebview2") {
                found.push(*child);
                frontier.push(*child);
            }
        }
    }
    let mut bytes = 0u64;
    for pid in &found {
        unsafe {
            if let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, *pid) {
                let mut c = PROCESS_MEMORY_COUNTERS_EX {
                    cb: std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32,
                    ..Default::default()
                };
                if GetProcessMemoryInfo(h, &mut c as *mut _ as *mut PROCESS_MEMORY_COUNTERS, c.cb).is_ok() {
                    bytes += c.PrivateUsage as u64;
                }
                let _ = CloseHandle(h);
            }
        }
    }
    MemoryUse {
        bytes,
        processes: found.len() as u32,
    }
}
