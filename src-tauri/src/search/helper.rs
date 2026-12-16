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

// ---------------------------------------------------------------- install (runs elevated)

// The elevated install and the helper only use folders that admins alone can change, and
// paths that the user cannot redirect. Reasons: docs/decisions/0006-elevated-search-helper.md

/// Program Files, from the shell. Environment variables are not used: the user can set them.
fn program_files() -> PathBuf {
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
fn system_exe(name: &str) -> PathBuf {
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
fn helper_dir() -> PathBuf {
    program_files().join("Column Explorer").join("Search helper")
}

/// Where the helper keeps its index: inside its admin-only folder.
fn helper_index_dir() -> PathBuf {
    helper_dir().join("index")
}

fn error_file() -> PathBuf {
    helper_dir().join("install-error.txt")
}

/// Holds the path of the app exe that installed the helper (written by the elevated install).
fn app_marker() -> PathBuf {
    helper_dir().join("app-path.txt")
}

/// True only if the app that installed the helper is certainly gone: its exe is missing while
/// its drive is there. Unknown cases (no marker, offline drive) keep the helper.
fn app_is_gone() -> bool {
    let Ok(text) = std::fs::read_to_string(app_marker()) else {
        return false;
    };
    app_missing(std::path::Path::new(text.trim()))
}

fn app_missing(exe: &std::path::Path) -> bool {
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
fn delete_at_restart(path: &std::path::Path) {
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_DELAY_UNTIL_REBOOT};
    // SAFETY: both strings live until the call returns; a null target means "delete".
    let _ = unsafe { MoveFileExW(&HSTRING::from(path.as_os_str()), None, MOVEFILE_DELAY_UNTIL_REBOOT) };
}

/// The app was uninstalled without turning instant search off: remove the task, the index
/// and, at the next restart, this exe and its folder.
fn remove_self() {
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
        remove_old_files_in(&super::index_dir());
    }
}

fn remove_old_files_in(dir: &std::path::Path) {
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

fn read_install_error() -> Option<String> {
    std::fs::read_to_string(error_file())
        .ok()
        .filter(|s| !s.trim().is_empty())
}

fn schtasks(args: &[&str]) -> Result<(), String> {
    let mut cmd = std::process::Command::new(system_exe("schtasks.exe"));
    cmd.args(args);
    crate::fs_ops::run(&mut cmd)
}

fn xml_escape(s: &str) -> String {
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
fn remove_if_empty(dir: Option<&std::path::Path>) {
    if let Some(dir) = dir {
        // `remove_dir` fails on a folder that is not empty, which is what we want.
        let _ = std::fs::remove_dir(dir);
    }
}

// ---------------------------------------------------------------- the helper itself

struct Drive {
    letter: char,
    state: Mutex<String>,
    index: RwLock<Option<NtfsIndex>>,
    dirty: AtomicBool,
}

static DRIVES: LazyLock<Mutex<Vec<Arc<Drive>>>> = LazyLock::new(Default::default);

fn index_file(letter: char) -> PathBuf {
    helper_index_dir().join(format!("ntfs-{letter}.bin"))
}

fn save(letter: char, index: &Index) {
    let path = index_file(letter);
    let _ = std::fs::create_dir_all(path.parent().unwrap());
    let tmp = path.with_extension("tmp");
    let ok = std::fs::File::create(&tmp)
        .map(std::io::BufWriter::new)
        .and_then(|mut w| {
            index.save(&mut w)?;
            w.flush()
        });
    if ok.is_ok() {
        let _ = std::fs::rename(&tmp, &path);
    }
}

fn save_all() {
    for d in DRIVES.lock().unwrap().iter() {
        if d.dirty.swap(false, Ordering::Relaxed) {
            if let Some(i) = d.index.read().unwrap().as_ref() {
                save(d.letter, &i.index);
            }
        }
    }
}

fn set_background(on: bool) {
    use windows::Win32::System::Threading::{
        GetCurrentThread, SetThreadPriority, THREAD_MODE_BACKGROUND_BEGIN, THREAD_MODE_BACKGROUND_END,
    };
    unsafe {
        let _ = SetThreadPriority(
            GetCurrentThread(),
            if on {
                THREAD_MODE_BACKGROUND_BEGIN
            } else {
                THREAD_MODE_BACKGROUND_END
            },
        );
    }
}

/// Load (or build) a drive's index, then follow its change journal until the drive goes away.
fn follow(drive: Arc<Drive>) {
    let set = |s: &str| *drive.state.lock().unwrap() = s.to_string();
    let vol = match Volume::open(drive.letter) {
        Ok(v) => v,
        Err(e) => {
            set(&e);
            return;
        }
    };
    let mut buf = vec![0u8; 256 << 10];
    let never = || false;
    let load = || -> Option<NtfsIndex> {
        let f = std::fs::File::open(index_file(drive.letter)).ok()?;
        let index = Index::load(&mut BufReader::new(f)).ok()?;
        let j = vol.journal().ok()?;
        if index.meta[0] != j.UsnJournalID {
            return None;
        }
        Some(NtfsIndex::from_saved(index))
    };
    loop {
        set("building");
        set_background(true);
        let loaded = load().and_then(|mut i| i.catch_up(&vol, &mut buf).ok().map(|_| i));
        let mut idx = match loaded {
            Some(i) => i,
            None => match NtfsIndex::build(&vol, drive.letter, &never) {
                Ok(i) => i,
                Err(e) => {
                    set_background(false);
                    set(&e);
                    return;
                }
            },
        };
        set_background(false);
        save(drive.letter, &idx.index);
        idx.dirty = false;
        let journal = idx.journal_id;
        *drive.index.write().unwrap() = Some(idx);
        set("ready");

        // Wait for changes (inside Windows: no CPU while idle), then gather a second's
        // worth before updating, so busy moments (installs, builds) cost little.
        loop {
            let next = match drive.index.read().unwrap().as_ref() {
                Some(i) => i.next_usn,
                None => break,
            };
            match NtfsIndex::read_changes(&vol, journal, next, true, &mut buf) {
                Ok((n, got)) => {
                    if let Some(i) = drive.index.write().unwrap().as_mut() {
                        i.apply_changes(n, &buf[..got.clamp(8, buf.len())]);
                    }
                    std::thread::sleep(Duration::from_secs(1));
                    let caught = drive
                        .index
                        .write()
                        .unwrap()
                        .as_mut()
                        .map(|i| i.catch_up(&vol, &mut buf));
                    if let Some(Err(_)) = caught {
                        break;
                    }
                    drive.dirty.store(true, Ordering::Relaxed);
                }
                Err(_) => break,
            }
        }
        // The journal was reset or the drive went away: start over if it's still there.
        *drive.index.write().unwrap() = None;
        if Volume::open(drive.letter).is_err() {
            set("offline");
            return;
        }
    }
}

/// Start following NTFS drives that aren't followed yet (checked every 30 seconds,
/// so external drives are picked up when plugged in).
fn watch_drives() {
    loop {
        for root in super::all_drives() {
            if let super::Drive::Ntfs(letter) = super::drive_kind(&root) {
                let mut drives = DRIVES.lock().unwrap();
                let known = drives.iter().position(|d| d.letter == letter);
                let restart = known.is_some_and(|i| drives[i].state.lock().unwrap().as_str() == "offline");
                if known.is_none() || restart {
                    let d = Arc::new(Drive {
                        letter,
                        state: Mutex::new("building".into()),
                        index: RwLock::new(None),
                        dirty: AtomicBool::new(false),
                    });
                    match known {
                        Some(i) => drives[i] = d.clone(),
                        None => drives.push(d.clone()),
                    }
                    std::thread::spawn(move || follow(d));
                }
            }
        }
        std::thread::sleep(Duration::from_secs(30));
    }
}

fn answer(req: &Value) -> Value {
    match req["op"].as_str() {
        Some("status") => {
            let drives: Vec<DriveStatus> = DRIVES
                .lock()
                .unwrap()
                .iter()
                .map(|d| DriveStatus {
                    letter: d.letter.to_string(),
                    state: d.state.lock().unwrap().clone(),
                    items: d.index.read().unwrap().as_ref().map(|i| i.index.len()).unwrap_or(0),
                })
                .collect();
            json!({ "version": VERSION, "drives": drives })
        }
        Some("search") => {
            let exts: Vec<String> = req["exts"]
                .as_array()
                .map(|a| a.iter().filter_map(|e| e.as_str().map(String::from)).collect())
                .unwrap_or_default();
            let q = Query::new(req["q"].as_str().unwrap_or(""))
                .with_only(Only::parse(req["only"].as_str().unwrap_or("all")))
                .with_exts(exts);
            let scope = req["scope"].as_str().map(str::to_lowercase);
            let hidden = req["hidden"].as_bool().unwrap_or(false);
            let limit = req["limit"].as_u64().unwrap_or(500).min(5000) as usize;
            let letter = req["drive"]
                .as_str()
                .and_then(|s| s.chars().next())
                .map(|c| c.to_ascii_uppercase());
            let drive = DRIVES
                .lock()
                .unwrap()
                .iter()
                .find(|d| Some(d.letter) == letter)
                .cloned();
            let Some(drive) = drive else {
                return json!({ "error": "That drive isn't indexed." });
            };
            let guard = drive.index.read().unwrap();
            let Some(idx) = guard.as_ref() else {
                return json!({ "error": "That drive is still being indexed." });
            };
            let (mut hits, total) = idx.index.search(&q, scope.as_deref(), hidden, limit, &|| false);
            sort_hits(&mut hits);
            json!({ "hits": hits, "total": total })
        }
        Some("quit") => {
            save_all();
            std::process::exit(0);
        }
        _ => json!({ "error": "Unknown request." }),
    }
}

/// Create the pipe so only this account (plus SYSTEM and admins) can use it, and so the
/// app, which runs without admin rights, can still write to it.
fn create_pipe(sid: &str, first: bool) -> Result<windows::Win32::Foundation::HANDLE, String> {
    use windows::core::HSTRING;
    use windows::Win32::Security::Authorization::{
        ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
    };
    use windows::Win32::Security::{PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES};
    use windows::Win32::Storage::FileSystem::{FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_ACCESS_DUPLEX};
    use windows::Win32::System::Pipes::{
        CreateNamedPipeW, PIPE_READMODE_BYTE, PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE, PIPE_WAIT,
    };
    let sddl = HSTRING::from(format!("D:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;GRGW;;;{sid})S:(ML;;NW;;;ME)"));
    let mut sd = PSECURITY_DESCRIPTOR::default();
    unsafe { ConvertStringSecurityDescriptorToSecurityDescriptorW(&sddl, SDDL_REVISION_1, &mut sd, None) }
        .map_err(|e| e.message())?;
    let sa = SECURITY_ATTRIBUTES {
        nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
        lpSecurityDescriptor: sd.0,
        bInheritHandle: false.into(),
    };
    let mode = if first {
        PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE
    } else {
        PIPE_ACCESS_DUPLEX
    };
    let h = unsafe {
        CreateNamedPipeW(
            &HSTRING::from(PIPE),
            mode,
            PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
            1,
            1 << 20,
            1 << 16,
            0,
            Some(&sa),
        )
    };
    if h.is_invalid() {
        return Err("Another search helper is already running.".into());
    }
    Ok(h)
}

/// `--search-helper`: index NTFS drives and answer searches until told to quit.
pub fn serve() {
    use std::os::windows::io::FromRawHandle;
    use windows::Win32::Storage::FileSystem::FlushFileBuffers;
    use windows::Win32::System::Pipes::{ConnectNamedPipe, DisconnectNamedPipe};
    use windows::Win32::System::Threading::{GetCurrentProcess, SetPriorityClass, BELOW_NORMAL_PRIORITY_CLASS};
    unsafe {
        let _ = windows::Win32::System::Console::FreeConsole();
        let _ = SetPriorityClass(GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS);
    }
    if app_is_gone() {
        remove_self();
        return;
    }
    let Ok(sid) = user_sid() else { return };
    let Ok(pipe) = create_pipe(&sid, true) else { return };
    std::thread::spawn(watch_drives);
    std::thread::spawn(|| loop {
        std::thread::sleep(Duration::from_secs(600));
        save_all();
    });
    loop {
        // Error 535 = a client connected between creating and waiting: that's fine.
        if let Err(e) = unsafe { ConnectNamedPipe(pipe, None) } {
            if e.code().0 as u32 & 0xFFFF != 535 {
                std::thread::sleep(Duration::from_millis(100));
                continue;
            }
        }
        // Borrow the pipe as a File for reading and writing (never closed here).
        let file = std::mem::ManuallyDrop::new(unsafe { std::fs::File::from_raw_handle(pipe.0) });
        let mut line = Vec::new();
        let mut byte = [0u8; 1];
        let mut reader: &std::fs::File = &file;
        while line.len() < 64 << 10 {
            match reader.read(&mut byte) {
                Ok(1) if byte[0] != b'\n' => line.push(byte[0]),
                _ => break,
            }
        }
        let reply = match serde_json::from_slice::<Value>(&line) {
            Ok(req) => answer(&req),
            Err(_) => json!({ "error": "Bad request." }),
        };
        let mut out = serde_json::to_vec(&reply).unwrap_or_default();
        out.push(b'\n');
        let mut writer: &std::fs::File = &file;
        let _ = writer.write_all(&out);
        unsafe {
            let _ = FlushFileBuffers(pipe);
            let _ = DisconnectNamedPipe(pipe);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn system_programs_use_the_system_folder() {
        let p = system_exe("schtasks.exe");
        assert!(p.is_absolute(), "{p:?}");
        assert!(
            p.to_string_lossy().to_lowercase().ends_with(r"\system32\schtasks.exe"),
            "{p:?}"
        );
        assert!(p.exists(), "{p:?}");
    }

    #[test]
    fn program_files_ignores_environment_variables() {
        // The shell answer must not follow a value that the user can set.
        let before = program_files();
        std::env::set_var("ProgramW6432", r"C:\Users\Public\not-program-files");
        std::env::set_var("ProgramFiles", r"C:\Users\Public\not-program-files");
        let after = program_files();
        assert_eq!(before, after);
        assert!(!after.to_string_lossy().contains("not-program-files"));
        assert!(helper_dir().starts_with(&after));
        assert!(index_file('C').starts_with(helper_dir()));
        assert!(error_file().starts_with(helper_dir()));
    }

    #[test]
    fn app_is_missing_only_when_its_drive_is_there() {
        let dir = std::env::temp_dir().join(format!("ce-helper-app-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let exe = dir.join("column-explorer.exe");
        std::fs::write(&exe, "x").unwrap();
        assert!(!app_missing(&exe), "exe present");
        std::fs::remove_file(&exe).unwrap();
        assert!(app_missing(&exe), "exe gone, drive present");
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(app_missing(&exe), "folder gone too (uninstall removes it)");
        // A drive letter that is not connected: unknown, so the helper stays.
        let offline = (b'D'..=b'Z')
            .map(|c| c as char)
            .find(|c| !std::path::Path::new(&format!("{c}:\\")).exists());
        if let Some(c) = offline {
            assert!(!app_missing(std::path::Path::new(&format!(
                "{c}:\\Apps\\column-explorer.exe"
            ))));
        }
        assert!(!app_missing(std::path::Path::new("")));
        assert!(!app_missing(std::path::Path::new(r"relative\column-explorer.exe")));
    }

    #[test]
    fn old_helper_files_are_removed_and_others_kept() {
        let dir = std::env::temp_dir().join(format!("ce-helper-old-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("ntfs-D.bin")).unwrap(); // a folder with that name stays
        for f in [
            "ntfs-C.bin",
            "ntfs-C.tmp",
            "helper-error.txt",
            "volume-0001ABCD.bin",
            "notes.txt",
        ] {
            std::fs::write(dir.join(f), "x").unwrap();
        }
        remove_old_files_in(&dir);
        let mut left: Vec<String> = std::fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        left.sort();
        assert_eq!(left, ["notes.txt", "ntfs-D.bin", "volume-0001ABCD.bin"]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn parent_folder_is_removed_only_when_empty() {
        let dir = std::env::temp_dir().join(format!("ce-helper-parent-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("column-explorer.exe"), "x").unwrap();
        remove_if_empty(Some(&dir));
        assert!(dir.join("column-explorer.exe").exists(), "an app installed here stays");
        std::fs::remove_file(dir.join("column-explorer.exe")).unwrap();
        remove_if_empty(Some(&dir));
        assert!(!dir.exists(), "an empty folder goes");
        remove_if_empty(None);
    }
}
