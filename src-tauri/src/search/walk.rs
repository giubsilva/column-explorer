//! Search without an index: walk the folder tree on several threads, sending matches
//! as they are found. Works on any drive, including network shares and USB sticks.
//! Content search reads small text files, and Word, Excel, PowerPoint and PDF files (docs.rs);
//! it never opens online-only cloud files. It
//! runs at background priority, so the PC stays responsive, and skips folders full of
//! generated files (node_modules, .git, build output, caches): see [`is_build_or_cache`].

use super::index::{Hit, CLOUD};
use super::matcher::{find_in_text, Query, CONTENT_LIMIT, TEXT_EXTENSIONS};
use ignore::{WalkBuilder, WalkState};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

pub struct WalkOptions {
    pub show_hidden: bool,
    /// Match names. Off when the names come from an index and only the contents are wanted.
    pub names: bool,
    pub contents: bool,
    /// Stop after this many results.
    pub limit: usize,
}

#[allow(dead_code)]
pub struct WalkReport {
    pub total: usize,
    pub folders: usize,
    pub stopped: bool,
}

/// Attribute bits that mean "the data is in the cloud, opening it downloads it".
#[cfg(windows)]
fn attrs(meta: &std::fs::Metadata) -> u32 {
    use std::os::windows::fs::MetadataExt;
    meta.file_attributes()
}
#[cfg(not(windows))]
fn attrs(_meta: &std::fs::Metadata) -> u32 {
    0
}
const HIDDEN_ATTR: u32 = 0x2;
const SYSTEM_ATTR: u32 = 0x4;
const OFFLINE: u32 = 0x1000;
const RECALL_ON_OPEN: u32 = 0x4_0000;
const RECALL_ON_DATA_ACCESS: u32 = 0x40_0000;

pub fn is_cloud_only(a: u32) -> bool {
    a & (OFFLINE | RECALL_ON_DATA_ACCESS | RECALL_ON_OPEN) != 0
}

/// Walk `root`, calling `emit` with batches of hits. `stop` is checked often.
pub fn walk(
    root: &Path,
    q: &Query,
    opts: &WalkOptions,
    stop: Arc<AtomicBool>,
    emit: impl Fn(Vec<Hit>) + Send + Sync,
) -> WalkReport {
    let total = AtomicUsize::new(0);
    let folders = AtomicUsize::new(0);
    let emit = &emit;
    let batch = Mutex::new((Vec::<Hit>::new(), std::time::Instant::now()));
    let flush = |force: bool| {
        let mut b = batch.lock().unwrap();
        if !b.0.is_empty() && (force || b.0.len() >= 200 || b.1.elapsed().as_millis() >= 120) {
            let out = std::mem::take(&mut b.0);
            b.1 = std::time::Instant::now();
            drop(b);
            emit(out);
        }
    };

    let threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
        .clamp(2, 8);
    thread_local!(static BACKGROUND: std::cell::Cell<bool> = const { std::cell::Cell::new(false) });
    WalkBuilder::new(root)
        .standard_filters(false)
        .hidden(false)
        .follow_links(false)
        .threads(threads)
        .build_parallel()
        .run(|| {
            let total = &total;
            let folders = &folders;
            let stop = stop.clone();
            let batch = &batch;
            let flush = &flush;
            Box::new(move |res| {
                if stop.load(Ordering::Relaxed) || total.load(Ordering::Relaxed) >= opts.limit {
                    return WalkState::Quit;
                }
                // Reading file contents is long work: give the rest of the PC priority.
                if opts.contents && !BACKGROUND.get() {
                    BACKGROUND.set(true);
                    super::crawl::background(true);
                }
                let Ok(entry) = res else { return WalkState::Continue };
                if entry.depth() == 0 {
                    return WalkState::Continue;
                }
                let Some(ft) = entry.file_type() else {
                    return WalkState::Continue;
                };
                let is_dir = ft.is_dir();
                let meta = entry.metadata().ok();
                let a = meta.as_ref().map(attrs).unwrap_or(0);
                let hidden =
                    a & (HIDDEN_ATTR | SYSTEM_ATTR) != 0 || entry.file_name().to_string_lossy().starts_with('.');
                if hidden && !opts.show_hidden {
                    return if is_dir { WalkState::Skip } else { WalkState::Continue };
                }
                if is_dir {
                    folders.fetch_add(1, Ordering::Relaxed);
                }
                let name = entry.file_name().to_string_lossy();
                let cloud = is_cloud_only(a);
                let mut line = None;
                // The folder itself can still match by name; what's inside isn't searched.
                let next = if is_dir && opts.contents && is_build_or_cache(&name, entry.path()) {
                    WalkState::Skip
                } else {
                    WalkState::Continue
                };
                if !q.wants_item(is_dir, &name) {
                    return next;
                }
                let name_hit = q.matches_name(&name);
                if name_hit && !opts.names {
                    // Found by name already (from an index): only text matches are wanted here.
                    return next;
                }
                let mut hit = name_hit;
                if !hit && opts.contents && !is_dir && !cloud && ft.is_file() {
                    line = search_contents(entry.path(), meta.as_ref(), q);
                    hit = line.is_some();
                }
                if hit {
                    let n = total.fetch_add(1, Ordering::Relaxed);
                    if n < opts.limit {
                        let h = Hit {
                            rank: q.rank(&name) + if line.is_some() { -300 } else { 0 },
                            path: entry.path().to_string_lossy().into_owned(),
                            name: name.into_owned(),
                            is_dir,
                            hidden,
                            cloud,
                            line,
                        };
                        batch.lock().unwrap().0.push(h);
                        flush(false);
                    }
                }
                next
            })
        });
    flush(true);
    let t = total.load(Ordering::Relaxed);
    WalkReport {
        total: t.min(opts.limit),
        folders: folders.load(Ordering::Relaxed),
        stopped: stop.load(Ordering::Relaxed) || t >= opts.limit,
    }
}

/// Folders full of generated files that content search doesn't read inside: package and
/// tool folders by name, and folders marked as a cache (`CACHEDIR.TAG`, which Rust's
/// `target` and other build tools write) or holding a Python environment (`pyvenv.cfg`).
pub fn is_build_or_cache(name: &str, path: &Path) -> bool {
    const NAMES: &[&str] = &[
        "node_modules",
        "bower_components",
        ".git",
        ".svn",
        ".hg",
        "__pycache__",
        ".venv",
        ".tox",
        ".gradle",
        ".next",
        ".nuxt",
        ".cache",
        ".pnpm-store",
        ".yarn",
    ];
    NAMES.iter().any(|n| name.eq_ignore_ascii_case(n))
        || path.join("CACHEDIR.TAG").is_file()
        || path.join("pyvenv.cfg").is_file()
}

/// Look for the query inside a file: text files, and Word, Excel, PowerPoint and PDF files
/// (docs.rs). Returns (line, or a PDF's page, or 0; the matching text). Never called for
/// cloud-only files.
pub fn search_contents(path: &Path, meta: Option<&std::fs::Metadata>, q: &Query) -> Option<(usize, String)> {
    let size = meta.map(|m| m.len()).unwrap_or(u64::MAX);
    let name = path.file_name()?.to_string_lossy().to_lowercase();
    if let Some((_, ext)) = name.rsplit_once('.') {
        if super::docs::DOC_EXTENSIONS.contains(&ext) {
            return (size > 0 && size <= super::docs::DOC_LIMIT)
                .then(|| super::docs::find_in_document(path, ext, q))
                .flatten();
        }
    }
    search_text(path, meta, q)
}

/// Read a small text file and look for the query (quick: no documents).
/// Files with no extension (README, LICENSE) are read too; binary ones are skipped by `find_in_text`.
pub fn search_text(path: &Path, meta: Option<&std::fs::Metadata>, q: &Query) -> Option<(usize, String)> {
    let size = meta.map(|m| m.len()).unwrap_or(u64::MAX);
    if size == 0 || size > CONTENT_LIMIT {
        return None;
    }
    let name = path.file_name()?.to_string_lossy().to_lowercase();
    if let Some((_, ext)) = name.rsplit_once('.') {
        if !TEXT_EXTENSIONS.contains(&ext) {
            return None;
        }
    }
    let bytes = std::fs::read(path).ok()?;
    find_in_text(&bytes, q)
}

/// Flags for an index from file attributes.
pub fn flags_from_attrs(a: u32, is_dir: bool) -> u16 {
    let mut f = 0;
    if is_dir {
        f |= super::index::DIR;
    }
    if a & HIDDEN_ATTR != 0 {
        f |= super::index::HIDDEN;
    }
    if a & SYSTEM_ATTR != 0 {
        f |= super::index::SYSTEM;
    }
    if is_cloud_only(a) {
        f |= CLOUD;
    }
    f
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn walks_names_and_contents() {
        let dir = std::env::temp_dir().join(format!("ce-walk-{}", std::process::id()));
        let sub = dir.join("Projects").join("Harbour");
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::write(sub.join("budget.csv"), "item,cost\nconcrete,12000\n").unwrap();
        std::fs::write(sub.join("notes.txt"), "Call the Concrete supplier\n").unwrap();
        std::fs::write(sub.join("photo.bin"), b"concrete\0\0").unwrap();
        std::fs::write(sub.join("README"), "Concrete\n").unwrap();
        std::fs::write(sub.join("DATA"), b"concrete\0\0").unwrap();
        std::fs::write(dir.join(".hidden-budget.txt"), "x").unwrap();

        let stop = Arc::new(AtomicBool::new(false));
        let found = Mutex::new(Vec::new());
        let opts = WalkOptions {
            show_hidden: false,
            names: true,
            contents: false,
            limit: 100,
        };
        let r = walk(&dir, &Query::new("budget"), &opts, stop.clone(), |b| {
            found.lock().unwrap().extend(b)
        });
        let names: Vec<String> = found.lock().unwrap().iter().map(|h| h.name.clone()).collect();
        assert_eq!(names, vec!["budget.csv"]);
        assert_eq!(r.total, 1);

        let found = Mutex::new(Vec::new());
        let opts = WalkOptions {
            show_hidden: false,
            names: true,
            contents: true,
            limit: 100,
        };
        walk(&dir, &Query::new("concrete"), &opts, stop, |b| {
            found.lock().unwrap().extend(b)
        });
        let mut hits = found.into_inner().unwrap();
        hits.sort_by(|a, b| a.name.cmp(&b.name));
        let names: Vec<&str> = hits.iter().map(|h| h.name.as_str()).collect();
        assert_eq!(
            names,
            vec!["README", "budget.csv", "notes.txt"],
            "text files, also with no extension; no binaries"
        );
        assert_eq!(hits[2].line, Some((1, "Call the Concrete supplier".into())));

        // Folders only / files only.
        use crate::search::matcher::Only;
        let opts = WalkOptions {
            show_hidden: false,
            names: true,
            contents: false,
            limit: 100,
        };
        let found = Mutex::new(Vec::new());
        walk(
            &dir,
            &Query::new("o").with_only(Only::Folders),
            &opts,
            Arc::new(AtomicBool::new(false)),
            |b| found.lock().unwrap().extend(b),
        );
        let mut names: Vec<String> = found.into_inner().unwrap().into_iter().map(|h| h.name).collect();
        names.sort();
        assert_eq!(names, vec!["Harbour", "Projects"]);
        let found = Mutex::new(Vec::new());
        walk(
            &dir,
            &Query::new("o").with_only(Only::Files),
            &opts,
            Arc::new(AtomicBool::new(false)),
            |b| found.lock().unwrap().extend(b),
        );
        assert!(found.into_inner().unwrap().iter().all(|h| !h.is_dir));
        std::fs::remove_dir_all(&dir).unwrap();
    }
    #[test]
    fn content_search_skips_build_folders() {
        let dir = std::env::temp_dir().join(format!("ce-skip-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        for (sub, file) in [
            ("src", "a.txt"),
            ("node_modules/pkg", "b.txt"),
            ("target/debug", "c.txt"),
            ("Target-plan", "d.txt"),
        ] {
            std::fs::create_dir_all(dir.join(sub)).unwrap();
            std::fs::write(dir.join(sub).join(file), "pour the concrete\n").unwrap();
        }
        std::fs::write(
            dir.join("target").join("CACHEDIR.TAG"),
            "Signature: 8a477f597d28d172789f06886806bc55",
        )
        .unwrap();
        let run = |names: bool, q: &str| {
            let found = Mutex::new(Vec::new());
            let opts = WalkOptions {
                show_hidden: false,
                names,
                contents: true,
                limit: 100,
            };
            walk(&dir, &Query::new(q), &opts, Arc::new(AtomicBool::new(false)), |b| {
                found.lock().unwrap().extend(b)
            });
            let mut v: Vec<String> = found.into_inner().unwrap().into_iter().map(|h| h.name).collect();
            v.sort();
            v
        };
        // Inside node_modules and a cache-marked target: not read. A folder merely named like one: read.
        assert_eq!(run(true, "concrete"), vec!["a.txt", "d.txt"]);
        // The skipped folders themselves still match by name.
        assert_eq!(run(true, "node_modules"), vec!["node_modules"]);
        // Contents only: names aren't matched (they come from an index instead).
        assert_eq!(run(false, "node_modules"), Vec::<String>::new());
        assert_eq!(run(false, "a.txt concrete"), Vec::<String>::new());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
