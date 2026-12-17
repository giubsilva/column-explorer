//! Keeping the app current with changes made outside it.
//! - Folders: each pane tells us the folders it has open; those (not their subfolders)
//!   are watched, and "dir-changed" names a folder whose contents changed: a download
//!   finished, another app saved or deleted a file. Bursts are merged, so a download
//!   that writes many times a second reloads its folder a few times, not hundreds.
//! - Drives: "drives-changed" when a drive letter comes or goes (a USB stick plugged in).

use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

/// Quiet time before changes are sent, and the longest a busy folder waits.
const QUIET: Duration = Duration::from_millis(300);
const MAX_WAIT: Duration = Duration::from_millis(1000);

#[derive(Default)]
pub struct Watches(Mutex<Option<Inner>>);

struct Inner {
    watcher: RecommendedWatcher,
    /// The folders each pane has open.
    panes: HashMap<String, HashSet<String>>,
    /// Folders being watched (every pane's together), by lower-case path.
    watched: HashMap<String, PathBuf>,
}

fn key(p: &str) -> String {
    p.trim_end_matches(['\\', '/']).to_lowercase()
}

/// Start the watcher, and the thread that merges its bursts into "dir-changed" events.
fn start(app: AppHandle) -> Option<RecommendedWatcher> {
    let (tx, rx) = mpsc::channel::<PathBuf>();
    std::thread::spawn(move || {
        while let Ok(first) = rx.recv() {
            let mut dirs = HashSet::from([first]);
            let started = Instant::now();
            loop {
                match rx.recv_timeout(QUIET) {
                    Ok(d) => {
                        dirs.insert(d);
                        if started.elapsed() >= MAX_WAIT {
                            break;
                        }
                    }
                    Err(RecvTimeoutError::Timeout) => break,
                    Err(RecvTimeoutError::Disconnected) => return,
                }
            }
            for d in dirs {
                let _ = app.emit("dir-changed", d.to_string_lossy().into_owned());
            }
        }
    });
    notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        let Ok(ev) = res else { return };
        if matches!(ev.kind, EventKind::Access(_)) {
            return;
        }
        // The watch isn't recursive, so a changed item's parent is the open folder.
        for p in ev.paths {
            if let Some(dir) = p.parent() {
                let _ = tx.send(dir.to_path_buf());
            }
        }
    })
    .ok()
}

/// The folders `pane` has open now (an empty list when the pane closes).
#[tauri::command]
pub fn watch_folders(app: AppHandle, state: tauri::State<Watches>, pane: String, paths: Vec<String>) {
    let mut guard = state.0.lock().unwrap();
    if guard.is_none() {
        let Some(watcher) = start(app) else { return };
        *guard = Some(Inner {
            watcher,
            panes: HashMap::new(),
            watched: HashMap::new(),
        });
    }
    let inner = guard.as_mut().unwrap();
    let wanted: HashSet<String> = paths.into_iter().filter(|p| Path::new(p).is_dir()).collect();
    if wanted.is_empty() {
        inner.panes.remove(&pane);
    } else {
        inner.panes.insert(pane, wanted);
    }
    let all: HashMap<String, PathBuf> = inner
        .panes
        .values()
        .flatten()
        .map(|p| (key(p), PathBuf::from(p)))
        .collect();
    let gone: Vec<String> = inner
        .watched
        .keys()
        .filter(|k| !all.contains_key(*k))
        .cloned()
        .collect();
    for k in gone {
        if let Some(p) = inner.watched.remove(&k) {
            let _ = inner.watcher.unwatch(&p);
        }
    }
    for (k, p) in all {
        if !inner.watched.contains_key(&k) && inner.watcher.watch(&p, RecursiveMode::NonRecursive).is_ok() {
            inner.watched.insert(k, p);
        }
    }
}

/// Check the drive letters every two seconds and say when they change.
pub fn watch_drives(app: AppHandle) {
    #[cfg(windows)]
    std::thread::spawn(move || {
        use windows_sys::Win32::Storage::FileSystem::GetLogicalDrives;
        let mut last = unsafe { GetLogicalDrives() };
        loop {
            std::thread::sleep(Duration::from_secs(2));
            let now = unsafe { GetLogicalDrives() };
            if now != last {
                last = now;
                let _ = app.emit("drives-changed", ());
            }
        }
    });
    #[cfg(not(windows))]
    let _ = app;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_ignore_case_and_trailing_slash() {
        assert_eq!(key(r"C:\Users\Me\Downloads\"), key(r"c:\users\me\downloads"));
        assert_ne!(key(r"C:\A"), key(r"C:\B"));
    }
}
