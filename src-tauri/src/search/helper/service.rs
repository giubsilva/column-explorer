//! The search helper itself: it indexes each NTFS drive, follows its changes and answers
//! searches over the pipe.
use super::*;

pub(super) struct Drive {
    letter: char,
    state: Mutex<String>,
    index: RwLock<Option<NtfsIndex>>,
    dirty: AtomicBool,
}

pub(super) static DRIVES: LazyLock<Mutex<Vec<Arc<Drive>>>> = LazyLock::new(Default::default);

pub(super) fn index_file(letter: char) -> PathBuf {
    helper_index_dir().join(format!("ntfs-{letter}.bin"))
}

pub(super) fn save(letter: char, index: &Index) {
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

pub(super) fn save_all() {
    for d in DRIVES.lock().unwrap().iter() {
        if d.dirty.swap(false, Ordering::Relaxed) {
            if let Some(i) = d.index.read().unwrap().as_ref() {
                save(d.letter, &i.index);
            }
        }
    }
}

pub(super) fn set_background(on: bool) {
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
pub(super) fn follow(drive: Arc<Drive>) {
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
pub(super) fn watch_drives() {
    loop {
        for root in super::super::all_drives() {
            if let super::super::Drive::Ntfs(letter) = super::super::drive_kind(&root) {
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

pub(super) fn answer(req: &Value) -> Value {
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
pub(super) fn create_pipe(sid: &str, first: bool) -> Result<windows::Win32::Foundation::HANDLE, String> {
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
