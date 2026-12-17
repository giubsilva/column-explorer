#![cfg_attr(not(windows), allow(dead_code))]
//! Fast search without Windows Search. The engine is picked per drive:
//! - NTFS drives, once instant search is on: the search helper's live index (instant).
//! - Other local drives (USB sticks, exFAT/FAT, ReFS): a cache built by a slow background
//!   crawl and kept current by a folder watcher.
//! - Network shares, or while a cache is still being built: a parallel walk of the folder
//!   that streams results as it finds them.
//!
//! Searching inside files: names as above, and the text inside files from Windows Search's
//! index where Windows indexes the folder (wsearch.rs: PDF, Office and more, in a moment);
//! elsewhere by reading text files (walk.rs), skipping build and cache folders.
//!
//! Every search can be cancelled, and results arrive as "search-hits" events.

mod drives;
pub mod instant;
pub(crate) use drives::all_drives;
pub use drives::{drive_kind, drive_root, index_dir, Drive};
pub use instant::{run_cli, DriveStatus, InstantStatus};
pub mod crawl;
pub mod docs;
#[cfg(windows)]
pub mod helper;
pub mod index;
pub mod matcher;
#[cfg(windows)]
pub mod ntfs;
pub mod walk;
#[cfg(windows)]
pub mod wsearch;

use index::{sort_hits, Hit};
use matcher::Query;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use tauri::{AppHandle, Emitter};

/// Most results sent for one search.
const LIMIT: usize = 1000;

static RUNNING: LazyLock<Mutex<HashMap<u64, Arc<AtomicBool>>>> = LazyLock::new(Default::default);

#[derive(Serialize, Clone)]
struct HitsEvent {
    id: u64,
    hits: Vec<Hit>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DoneEvent {
    id: u64,
    total: usize,
    /// How each searched place was searched: "index", "cache", "cache-updating" or "walk".
    engines: Vec<String>,
    ms: u64,
    stopped: bool,
    error: Option<String>,
}

/// Lower-cased folder prefix ending in `\`, for filtering index results.
fn scope_prefix(path: &str) -> String {
    let mut s = path.to_lowercase();
    if !s.ends_with('\\') && !s.ends_with('/') {
        s.push('\\');
    }
    s
}

/// Start a search. `kind`: "folder" (scope and below), "drive" (scope's whole drive)
/// or "all" (every local drive). Results come as events tagged with `id`.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn search_start(
    app: AppHandle,
    id: u64,
    query: String,
    scope: String,
    kind: String,
    only: Option<String>,
    exts: Option<Vec<String>>,
    contents: bool,
    show_hidden: bool,
) -> Result<(), String> {
    let q = Query::new(&query)
        .with_only(matcher::Only::parse(only.as_deref().unwrap_or("all")))
        .with_exts(exts.unwrap_or_default());
    if q.is_empty() {
        return Err("Type something to search for.".into());
    }
    let stop = Arc::new(AtomicBool::new(false));
    RUNNING.lock().unwrap().insert(id, stop.clone());
    std::thread::spawn(move || {
        let started = std::time::Instant::now();
        let places: Vec<(String, bool)> = match kind.as_str() {
            "all" => all_drives().into_iter().map(|r| (r, true)).collect(),
            "drive" => vec![(drive_root(&scope).unwrap_or(scope.clone()), true)],
            _ => vec![(scope.clone(), false)],
        };
        let mut total = 0;
        let mut engines = Vec::new();
        let mut error = None;
        let emit = |hits: Vec<Hit>| {
            if !hits.is_empty() && !stop.load(Ordering::Relaxed) {
                let _ = app.emit("search-hits", HitsEvent { id, hits });
            }
        };
        for (place, whole_drive) in places {
            if stop.load(Ordering::Relaxed) {
                break;
            }
            let prefix = if whole_drive { None } else { Some(scope_prefix(&place)) };
            let (used, n) = search_place(
                &place,
                prefix.as_deref(),
                &q,
                contents,
                show_hidden,
                &stop,
                &emit,
                &mut error,
            );
            total += n;
            for engine in used {
                if !engines.contains(&engine) {
                    engines.push(engine);
                }
            }
        }
        let stopped = stop.load(Ordering::Relaxed);
        RUNNING.lock().unwrap().remove(&id);
        let ms = started.elapsed().as_millis() as u64;
        let _ = app.emit(
            "search-done",
            DoneEvent {
                id,
                total,
                engines,
                ms,
                stopped,
                error,
            },
        );
    });
    Ok(())
}

/// Run `f` on its own thread and wait for it at most `limit` (for services that can hang).
fn within<T: Send + 'static>(limit: std::time::Duration, f: impl FnOnce() -> T + Send + 'static) -> Option<T> {
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(f());
    });
    rx.recv_timeout(limit).ok()
}

/// How long Windows Search gets to say whether it can help, before files are read instead.
const WINDOWS_SEARCH_WAIT: std::time::Duration = std::time::Duration::from_secs(3);

/// Names from the drive's instant index or cache; None where there's neither yet.
fn fast_names(
    place: &str,
    prefix: Option<&str>,
    q: &Query,
    show_hidden: bool,
    stop: &Arc<AtomicBool>,
    emit: &(dyn Fn(Vec<Hit>) + Sync),
) -> Option<(String, usize)> {
    let stopped = || stop.load(Ordering::Relaxed);
    match drive_kind(place) {
        #[cfg(windows)]
        Drive::Ntfs(letter) => {
            let (mut hits, mut total) = helper::query(q, prefix, letter, show_hidden, LIMIT).ok()?;
            // The helper is asked without quotes (an older one would look for the quote marks),
            // and one from before file types existed ignores them: check its answer here.
            let before = hits.len();
            hits.retain(|h| q.wants_item(h.is_dir, &h.name) && q.matches_name(&h.name));
            if hits.len() != before {
                total = hits.len();
            }
            emit(hits);
            Some(("index".into(), total))
        }
        Drive::Local(serial) => {
            let root = drive_root(place).unwrap_or_else(|| place.to_string());
            // None: no cache yet (crawl::search has started one for next time).
            let (mut hits, total, fresh) = crawl::search(serial, &root, q, prefix, show_hidden, LIMIT, &stopped)?;
            sort_hits(&mut hits);
            emit(hits);
            Some((if fresh { "cache" } else { "cache-updating" }.into(), total))
        }
        _ => None,
    }
}

/// Search one folder or drive with the best engines available. Returns (engines, matches).
#[allow(clippy::too_many_arguments)]
fn search_place(
    place: &str,
    prefix: Option<&str>,
    q: &Query,
    contents: bool,
    show_hidden: bool,
    stop: &Arc<AtomicBool>,
    emit: &(dyn Fn(Vec<Hit>) + Sync),
    error: &mut Option<String>,
) -> (Vec<String>, usize) {
    let root = Path::new(place);
    let walk_with = |names: bool, contents: bool| {
        let opts = walk::WalkOptions {
            show_hidden,
            names,
            contents,
            limit: LIMIT,
        };
        walk::walk(root, q, &opts, stop.clone(), emit).total
    };
    if !contents {
        if let Some((engine, n)) = fast_names(place, prefix, q, show_hidden, stop, emit) {
            return (vec![engine], n);
        }
        if !root.exists() {
            *error = Some(format!("{place} isn't available."));
            return (vec!["walk".into()], 0);
        }
        return (vec!["walk".into()], walk_with(true, false));
    }
    if !root.exists() {
        *error = Some(format!("{place} isn't available."));
        return (vec!["walk".into()], 0);
    }

    // Inside files. Names first, remembered so the text search doesn't send them twice.
    let seen = Mutex::new(HashSet::new());
    let remember = |hits: Vec<Hit>| {
        seen.lock().unwrap().extend(hits.iter().map(|h| h.path.to_lowercase()));
        emit(hits);
    };

    #[cfg(windows)]
    {
        let folder = place.to_string();
        let whole_drive = prefix.is_none();
        let indexed = within(WINDOWS_SEARCH_WAIT, move || {
            if whole_drive {
                wsearch::available()
            } else {
                wsearch::is_indexed(&folder)
            }
        });
        if indexed == Some(true) {
            let (name_engine, names) =
                fast_names(place, prefix, q, show_hidden, stop, &remember).unwrap_or_else(|| {
                    (
                        "walk".into(),
                        walk::walk(
                            root,
                            q,
                            &walk::WalkOptions {
                                show_hidden,
                                names: true,
                                contents: false,
                                limit: LIMIT,
                            },
                            stop.clone(),
                            remember,
                        )
                        .total,
                    )
                });
            let stopped = || stop.load(Ordering::Relaxed);
            let keep = |p: &Path| !seen.lock().unwrap().contains(&p.to_string_lossy().to_lowercase());
            let mut send = |hits: Vec<Hit>| emit(hits);
            match wsearch::search(
                place,
                q,
                show_hidden,
                LIMIT.saturating_sub(names),
                &stopped,
                &keep,
                &mut send,
            ) {
                Ok(n) => return (vec![name_engine, "windows-search".into()], names + n),
                Err(_) => {
                    *error = Some("Windows Search didn't answer, so text files were read instead.".into());
                    let n = walk_with(false, true);
                    return (vec![name_engine, "walk".into()], names + n);
                }
            }
        }
    }

    // Not indexed by Windows: names from the drive's index if it has one, and the text
    // inside files by reading them; with no index, one walk does both.
    match fast_names(place, prefix, q, show_hidden, stop, &remember) {
        Some((engine, names)) => (vec![engine, "walk".into()], names + walk_with(false, true)),
        None => (vec!["walk".into()], walk_with(true, true)),
    }
}

#[tauri::command]
pub fn search_cancel(id: u64) {
    if let Some(stop) = RUNNING.lock().unwrap().get(&id) {
        stop.store(true, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roots_and_scopes() {
        assert_eq!(drive_root(r"c:\Users\me").as_deref(), Some(r"C:\"));
        assert_eq!(drive_root(r"\\server\share"), None);
        assert_eq!(scope_prefix(r"C:\Users\Me"), r"c:\users\me\");
        assert_eq!(scope_prefix(r"C:\"), r"c:\");
    }
}
