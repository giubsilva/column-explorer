//! Name cache for local drives that aren't NTFS (USB sticks, SD cards, exFAT/FAT, ReFS).
//! The first search on such a drive starts a slow, low-priority crawl; until it finishes,
//! searches walk the folder as usual. After that, a folder watcher keeps the cache
//! current and it's saved by volume serial, so when the drive comes back the old cache
//! answers instantly while a fresh crawl runs in the background.

use super::index::{Hit, Index, DIR};
use super::matcher::Query;
use super::walk::flags_from_attrs;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, RwLock};
use std::time::{Duration, Instant};

pub struct Data {
    pub index: Index,
    /// Children of each folder, for applying watcher changes.
    children: HashMap<u32, Vec<u32>>,
}

pub struct Cache {
    pub data: RwLock<Option<Data>>,
    /// The data matches the drive (crawl finished and the watcher is running).
    pub fresh: AtomicBool,
}

static CACHES: LazyLock<Mutex<HashMap<u32, Arc<Cache>>>> = LazyLock::new(Default::default);

fn file_for(serial: u32) -> PathBuf {
    super::index_dir().join(format!("volume-{serial:08X}.bin"))
}

/// Search the cache, if there is one. Returns (hits, total, fresh).
pub fn search(
    serial: u32,
    root: &str,
    q: &Query,
    scope: Option<&str>,
    show_hidden: bool,
    limit: usize,
    stop: &dyn Fn() -> bool,
) -> Option<(Vec<Hit>, usize, bool)> {
    // A drive seen before gets its saved cache loaded (and refreshed in the background).
    ensure(serial, root);
    let cache = CACHES.lock().unwrap().get(&serial).cloned()?;
    let data = cache.data.read().unwrap();
    let data = data.as_ref()?;
    let (hits, total) = data.index.search(q, scope, show_hidden, limit, stop);
    Some((hits, total, cache.fresh.load(Ordering::Relaxed)))
}

/// Make sure a cache exists (or is being built) for this drive.
pub fn ensure(serial: u32, root: &str) {
    let mut caches = CACHES.lock().unwrap();
    if caches.contains_key(&serial) {
        return;
    }
    let saved = std::fs::File::open(file_for(serial))
        .ok()
        .and_then(|f| Index::load(&mut std::io::BufReader::new(f)).ok())
        .filter(|i| i.root.eq_ignore_ascii_case(&with_slash(root)))
        .map(|index| Data {
            children: children_of(&index),
            index,
        });
    let cache = Arc::new(Cache {
        data: RwLock::new(saved),
        fresh: AtomicBool::new(false),
    });
    caches.insert(serial, cache.clone());
    drop(caches);
    let root = PathBuf::from(root);
    std::thread::spawn(move || {
        run(serial, &root, &cache);
        // The drive went away (or the crawl failed): forget it so it starts over next time.
        CACHES.lock().unwrap().remove(&serial);
    });
}

fn with_slash(root: &str) -> String {
    let mut r = root.to_string();
    if !r.ends_with('\\') && !r.ends_with('/') {
        r.push(std::path::MAIN_SEPARATOR);
    }
    r
}

fn children_of(index: &Index) -> HashMap<u32, Vec<u32>> {
    index.children_map()
}

/// Crawl, then follow changes until the drive disappears.
fn run(serial: u32, root: &Path, cache: &Cache) {
    background(true);
    let Some(index) = crawl(root, true) else { return };
    background(false);
    *cache.data.write().unwrap() = Some(Data {
        children: children_of(&index),
        index,
    });
    save(serial, cache);

    // Follow changes. Events are gathered and applied a couple of seconds later in one go.
    let pending: Arc<Mutex<HashSet<PathBuf>>> = Default::default();
    let sink = pending.clone();
    let watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(ev) = res {
            sink.lock().unwrap().extend(ev.paths);
        }
    });
    let Ok(mut watcher) = watcher else { return };
    use notify::Watcher;
    if watcher.watch(root, notify::RecursiveMode::Recursive).is_err() {
        return;
    }
    cache.fresh.store(true, Ordering::Relaxed);
    let mut dirty = false;
    let mut last_save = Instant::now();
    loop {
        std::thread::sleep(Duration::from_secs(2));
        if !root.exists() {
            if dirty {
                save(serial, cache);
            }
            return;
        }
        let changed: Vec<PathBuf> = pending.lock().unwrap().drain().collect();
        if !changed.is_empty() {
            let folders: HashSet<PathBuf> = changed
                .iter()
                .filter_map(|p| p.parent().map(Path::to_path_buf))
                .collect();
            let mut guard = cache.data.write().unwrap();
            if let Some(data) = guard.as_mut() {
                for f in folders {
                    refresh(data, root, &f);
                }
                if data.index.needs_compact() {
                    data.index.compact();
                    data.children = children_of(&data.index);
                }
            }
            dirty = true;
        }
        if dirty && last_save.elapsed() > Duration::from_secs(300) {
            save(serial, cache);
            dirty = false;
            last_save = Instant::now();
        }
    }
}

fn save(serial: u32, cache: &Cache) {
    let guard = cache.data.read().unwrap();
    let Some(data) = guard.as_ref() else { return };
    let path = file_for(serial);
    let _ = std::fs::create_dir_all(path.parent().unwrap());
    let tmp = path.with_extension("tmp");
    let ok = std::fs::File::create(&tmp)
        .map(std::io::BufWriter::new)
        .and_then(|mut w| {
            data.index.save(&mut w)?;
            std::io::Write::flush(&mut w)
        });
    if ok.is_ok() {
        let _ = std::fs::rename(&tmp, &path);
    }
}

/// Lower this thread's CPU and disk priority while crawling.
pub(crate) fn background(on: bool) {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::System::Threading::{
            GetCurrentThread, SetThreadPriority, THREAD_MODE_BACKGROUND_BEGIN, THREAD_MODE_BACKGROUND_END,
        };
        let _ = SetThreadPriority(
            GetCurrentThread(),
            if on {
                THREAD_MODE_BACKGROUND_BEGIN
            } else {
                THREAD_MODE_BACKGROUND_END
            },
        );
    }
    #[cfg(not(windows))]
    let _ = on;
}

#[cfg(windows)]
fn attrs_of(meta: &std::fs::Metadata) -> u32 {
    use std::os::windows::fs::MetadataExt;
    meta.file_attributes()
}
#[cfg(not(windows))]
fn attrs_of(_meta: &std::fs::Metadata) -> u32 {
    0
}

/// Read one folder: (name, flags, is a folder to go into).
fn list(dir: &Path) -> Option<Vec<(String, u16, bool)>> {
    let rd = std::fs::read_dir(dir).ok()?;
    let mut out = Vec::new();
    for e in rd.flatten() {
        let Ok(ft) = e.file_type() else { continue };
        let a = e.metadata().map(|m| attrs_of(&m)).unwrap_or(0);
        let is_dir = ft.is_dir();
        // Never follow links or junctions (they can loop or point to other drives).
        let enter = is_dir && !ft.is_symlink() && a & 0x400 == 0;
        out.push((
            e.file_name().to_string_lossy().into_owned(),
            flags_from_attrs(a, is_dir),
            enter,
        ));
    }
    Some(out)
}

/// Read a whole tree into a new index. `throttle` adds short pauses so the drive stays responsive.
pub fn crawl(root: &Path, throttle: bool) -> Option<Index> {
    let mut index = Index::new(&root.to_string_lossy());
    list(root)?;
    add_tree(&mut index, 0, root, throttle);
    Some(index)
}

fn add_tree(index: &mut Index, top: u32, dir: &Path, throttle: bool) {
    let mut queue = std::collections::VecDeque::from([(top, dir.to_path_buf())]);
    let mut n = 0u32;
    while let Some((id, path)) = queue.pop_front() {
        let Some(items) = list(&path) else { continue };
        for (name, flags, enter) in items {
            let child = index.add(id, &name, flags, 0);
            if enter {
                queue.push_back((child, path.join(&name)));
            }
        }
        n += 1;
        if throttle && n.is_multiple_of(32) {
            std::thread::sleep(Duration::from_millis(2));
        }
    }
}

/// Find a folder's id by path, matching names without regard to case.
fn find(data: &Data, root: &Path, path: &Path) -> Option<u32> {
    let rel = path.strip_prefix(root).ok()?;
    let mut id = 0u32;
    for part in rel.components() {
        let name = part.as_os_str().to_string_lossy();
        id = *data
            .children
            .get(&id)?
            .iter()
            .find(|&&c| data.index.alive(c) && data.index.name(c).eq_ignore_ascii_case(&name))?;
    }
    Some(id)
}

/// Re-read one folder's direct contents (new folders are read in full).
fn refresh(data: &mut Data, root: &Path, folder: &Path) {
    // If the folder itself is new, refresh the closest folder above it that we know.
    let mut folder = folder.to_path_buf();
    let id = loop {
        match find(data, root, &folder) {
            Some(id) => break id,
            None => match folder.parent() {
                Some(p) if p.starts_with(root) => folder = p.to_path_buf(),
                _ => return,
            },
        }
    };
    let Some(items) = list(&folder) else { return };
    let old: Vec<u32> = data
        .children
        .get(&id)
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter(|&c| data.index.alive(c))
        .collect();
    let mut keep = Vec::new();
    let seen: HashMap<String, (u16, bool)> = items.into_iter().map(|(n, f, e)| (n, (f, e))).collect();
    let mut known = HashSet::new();
    for c in old {
        let name = data.index.name(c).to_string();
        match seen.get(&name) {
            Some((flags, _)) if (flags & DIR) == (data.index.flags(c) & DIR) => {
                data.index.set_flags(c, *flags);
                keep.push(c);
                known.insert(name);
            }
            _ => data.index.remove(c),
        }
    }
    let mut new_dirs = Vec::new();
    for (name, (flags, enter)) in seen {
        if known.contains(&name) {
            continue;
        }
        let c = data.index.add(id, &name, flags, 0);
        keep.push(c);
        if enter {
            new_dirs.push((c, folder.join(&name)));
        }
    }
    data.children.insert(id, keep);
    if !new_dirs.is_empty() {
        let first_new = data.index.len() as u32;
        for (c, path) in new_dirs {
            add_tree(&mut data.index, c, &path, false);
        }
        for i in first_new..data.index.len() as u32 {
            data.children.entry(data.index.parent(i)).or_default().push(i);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crawl_and_refresh() {
        let dir = std::env::temp_dir().join(format!("cx-crawl-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("a/b")).unwrap();
        std::fs::write(dir.join("a/b/report.txt"), "x").unwrap();
        std::fs::write(dir.join("notes.md"), "x").unwrap();
        let index = crawl(&dir, false).unwrap();
        let mut data = Data {
            children: children_of(&index),
            index,
        };
        let q = Query::new("report");
        let (hits, total) = data.index.search(&q, None, true, 10, &|| false);
        assert_eq!(total, 1);
        assert!(hits[0].path.ends_with("report.txt"));

        // A new folder with a file inside, and a deleted file.
        std::fs::create_dir_all(dir.join("a/new/deep")).unwrap();
        std::fs::write(dir.join("a/new/deep/report2.txt"), "x").unwrap();
        std::fs::remove_file(dir.join("a/b/report.txt")).unwrap();
        refresh(&mut data, &dir, &dir.join("a"));
        refresh(&mut data, &dir, &dir.join("a/b"));
        let (hits, total) = data.index.search(&q, None, true, 10, &|| false);
        assert_eq!(total, 1, "{hits:?}");
        assert!(hits[0].path.ends_with("report2.txt"));
        // Refreshing a folder that's gone falls back to the closest known parent.
        std::fs::remove_dir_all(dir.join("a/new")).unwrap();
        refresh(&mut data, &dir, &dir.join("a/new/deep"));
        assert_eq!(
            data.index.search(&q, None, true, 10, &|| false).1,
            1,
            "parent not refreshed yet"
        );
        refresh(&mut data, &dir, &dir.join("a"));
        assert_eq!(data.index.search(&q, None, true, 10, &|| false).1, 0);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
