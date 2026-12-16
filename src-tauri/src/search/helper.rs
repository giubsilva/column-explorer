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
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, RwLock};
use std::time::Duration;

const PIPE: &str = r"\\.\pipe\ColumnExplorerSearch";
const TASK: &str = "Column Explorer Search";
/// Bumped when the helper changes, so the app can offer to update an older one.
const VERSION: u64 = 3;

// ---------------------------------------------------------------- app side

/// Send one request to the helper and read its one-line answer.
fn request(req: &Value) -> Result<Value, String> {
    let mut pipe = None;
    for _ in 0..25 {
        match std::fs::OpenOptions::new().read(true).write(true).open(PIPE) {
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
    let mut cmd = std::process::Command::new("schtasks");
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
    let mut cmd = std::process::Command::new("whoami");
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
    let _ = std::fs::remove_file(error_file());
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

fn helper_dir() -> PathBuf {
    let pf = std::env::var_os("ProgramW6432")
        .or_else(|| std::env::var_os("ProgramFiles"))
        .unwrap_or_else(|| r"C:\Program Files".into());
    PathBuf::from(pf).join("Column Explorer").join("Search helper")
}

fn error_file() -> PathBuf {
    super::index_dir().join("helper-error.txt")
}

pub fn write_install_error(e: &str) {
    let _ = std::fs::create_dir_all(super::index_dir());
    let _ = std::fs::write(error_file(), e);
}

fn read_install_error() -> Option<String> {
    std::fs::read_to_string(error_file())
        .ok()
        .filter(|s| !s.trim().is_empty())
}

fn schtasks(args: &[&str]) -> Result<(), String> {
    let mut cmd = std::process::Command::new("schtasks");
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
    let xml_path = std::env::temp_dir().join("column-explorer-search-task.xml");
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
    let _ = std::fs::remove_file(helper_dir().join("column-explorer-search.exe"));
    let _ = std::fs::remove_dir(helper_dir());
    result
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
    super::index_dir().join(format!("ntfs-{letter}.bin"))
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
