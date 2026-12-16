//! A compact in-memory list of every file and folder on a drive, for instant name search.
//! About 12 bytes per item plus its name (and an 8-byte key), so a million files fit in
//! roughly 40-60 MB. Used by the NTFS index (key = file reference number) and by the
//! cache for USB / non-NTFS drives (key = folder modified time).

use super::matcher::Query;
use serde::{Deserialize, Serialize};
use std::io::{self, Read, Write};

pub const DIR: u16 = 1;
pub const HIDDEN: u16 = 2;
pub const SYSTEM: u16 = 4;
/// Online-only cloud file (OneDrive etc.): never opened by search.
pub const CLOUD: u16 = 8;
const DEAD: u16 = 0x8000;

#[derive(Clone, Copy, Debug)]
#[repr(C)]
struct Node {
    parent: u32,
    name_off: u32,
    name_len: u16,
    flags: u16,
}

/// One search result.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Hit {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub hidden: bool,
    /// Online-only: shown by name only, never opened or previewed by search.
    pub cloud: bool,
    /// For content search: line number and text of the first match.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<(usize, String)>,
    #[serde(skip)]
    pub rank: i32,
}

pub struct Index {
    /// The drive root, e.g. `C:\`.
    pub root: String,
    nodes: Vec<Node>,
    names: String,
    /// Per item: NTFS file reference number, or a folder's modified time.
    pub keys: Vec<u64>,
    garbage: usize,
    /// Free-form numbers saved with the index (journal id, next USN, volume serial...).
    pub meta: [u64; 4],
}

impl Index {
    pub fn new(root: &str) -> Self {
        let mut root = root.to_string();
        if !root.ends_with('\\') && !root.ends_with('/') {
            root.push('\\');
        }
        Index {
            root,
            nodes: vec![Node {
                parent: 0,
                name_off: 0,
                name_len: 0,
                flags: DIR,
            }],
            names: String::new(),
            keys: vec![0],
            garbage: 0,
            meta: [0; 4],
        }
    }

    pub fn len(&self) -> usize {
        self.nodes.len()
    }

    /// Add an item under `parent`; returns its id.
    pub fn add(&mut self, parent: u32, name: &str, flags: u16, key: u64) -> u32 {
        let name = truncate(name);
        let id = self.nodes.len() as u32;
        self.nodes.push(Node {
            parent,
            name_off: self.names.len() as u32,
            name_len: name.len() as u16,
            flags,
        });
        self.names.push_str(name);
        self.keys.push(key);
        id
    }

    /// Point an item at a (possibly new) parent; used once all items are loaded.
    pub fn set_parent(&mut self, id: u32, parent: u32) {
        if let Some(n) = self.nodes.get_mut(id as usize) {
            n.parent = parent;
        }
    }

    pub fn rename(&mut self, id: u32, parent: u32, name: &str, flags: u16) {
        let name = truncate(name);
        let off = self.names.len() as u32;
        if let Some(n) = self.nodes.get_mut(id as usize) {
            self.garbage += n.name_len as usize;
            *n = Node {
                parent,
                name_off: off,
                name_len: name.len() as u16,
                flags,
            };
            self.names.push_str(name);
        }
    }

    pub fn set_flags(&mut self, id: u32, flags: u16) {
        if let Some(n) = self.nodes.get_mut(id as usize) {
            n.flags = (n.flags & DEAD) | flags;
        }
    }

    pub fn remove(&mut self, id: u32) {
        if id == 0 {
            return;
        }
        if let Some(n) = self.nodes.get_mut(id as usize) {
            if n.flags & DEAD == 0 {
                n.flags |= DEAD;
                self.garbage += n.name_len as usize + 16;
            }
        }
    }

    pub fn alive(&self, id: u32) -> bool {
        self.nodes.get(id as usize).is_some_and(|n| n.flags & DEAD == 0)
    }

    pub fn flags(&self, id: u32) -> u16 {
        self.nodes.get(id as usize).map(|n| n.flags).unwrap_or(DEAD)
    }

    pub fn parent(&self, id: u32) -> u32 {
        self.nodes.get(id as usize).map(|n| n.parent).unwrap_or(0)
    }

    pub fn name(&self, id: u32) -> &str {
        let n = &self.nodes[id as usize];
        &self.names[n.name_off as usize..n.name_off as usize + n.name_len as usize]
    }

    /// Full path of an item, or None if it (or a folder above it) was deleted.
    #[allow(dead_code)]
    pub fn path(&self, id: u32) -> Option<String> {
        self.path_where(id, false)
    }

    /// Like `path`, but with `skip_hidden` also None when a folder above is hidden
    /// (so AppData and friends stay out of results unless hidden items are shown).
    fn path_where(&self, id: u32, skip_hidden: bool) -> Option<String> {
        let mut parts: Vec<&str> = Vec::new();
        let mut cur = id;
        for _ in 0..4096 {
            if cur == 0 {
                let mut p = self.root.clone();
                for (i, part) in parts.iter().rev().enumerate() {
                    if i > 0 {
                        p.push('\\');
                    }
                    p.push_str(part);
                }
                return Some(p);
            }
            let n = self.nodes.get(cur as usize)?;
            if n.flags & DEAD != 0 || (skip_hidden && cur != id && n.flags & (HIDDEN | SYSTEM) != 0) {
                return None;
            }
            parts.push(self.name(cur));
            cur = n.parent;
        }
        None
    }

    /// Name search. `scope` (lower-case, ending in `\`) keeps only results under that folder.
    /// Returns the best `limit` hits and how many matched in all.
    pub fn search(
        &self,
        q: &Query,
        scope: Option<&str>,
        show_hidden: bool,
        limit: usize,
        stop: &dyn Fn() -> bool,
    ) -> (Vec<Hit>, usize) {
        let mut hits = Vec::new();
        let mut total = 0;
        for (i, n) in self.nodes.iter().enumerate().skip(1) {
            if i % 65536 == 0 && stop() {
                break;
            }
            if n.flags & DEAD != 0 || (!show_hidden && n.flags & (HIDDEN | SYSTEM) != 0) {
                continue;
            }
            let name = &self.names[n.name_off as usize..n.name_off as usize + n.name_len as usize];
            if !q.wants_item(n.flags & DIR != 0, name) || !q.matches_name(name) {
                continue;
            }
            let Some(path) = self.path_where(i as u32, !show_hidden) else {
                continue;
            };
            if let Some(scope) = scope {
                if !starts_with_ci(&path, scope) {
                    continue;
                }
            }
            total += 1;
            hits.push(Hit {
                rank: q.rank(name),
                name: name.to_string(),
                path,
                is_dir: n.flags & DIR != 0,
                hidden: n.flags & (HIDDEN | SYSTEM) != 0,
                cloud: n.flags & CLOUD != 0,
                line: None,
            });
            // Keep memory bounded on very broad searches: trim to the best ones as we go.
            if hits.len() >= limit * 4 {
                sort_hits(&mut hits);
                hits.truncate(limit);
            }
        }
        sort_hits(&mut hits);
        hits.truncate(limit);
        (hits, total)
    }

    /// Children lists for every folder (only built when needed, e.g. by the drive cache).
    pub fn children_map(&self) -> std::collections::HashMap<u32, Vec<u32>> {
        let mut map: std::collections::HashMap<u32, Vec<u32>> = std::collections::HashMap::new();
        for (i, n) in self.nodes.iter().enumerate().skip(1) {
            if n.flags & DEAD == 0 {
                map.entry(n.parent).or_default().push(i as u32);
            }
        }
        map
    }

    /// Worth compacting when a large share of memory is from deleted or renamed items.
    pub fn needs_compact(&self) -> bool {
        self.garbage > 1_000_000 && self.garbage > self.names.len() / 3
    }

    /// Drop deleted items and old names. Returns the old-id -> new-id map (u32::MAX = gone).
    pub fn compact(&mut self) -> Vec<u32> {
        let mut map = vec![u32::MAX; self.nodes.len()];
        let mut nodes = Vec::with_capacity(self.nodes.len());
        let mut keys = Vec::with_capacity(self.nodes.len());
        let mut names = String::with_capacity(self.names.len() - self.garbage.min(self.names.len()));
        for (i, n) in self.nodes.iter().enumerate() {
            if i != 0 && n.flags & DEAD != 0 {
                continue;
            }
            map[i] = nodes.len() as u32;
            let name = &self.names[n.name_off as usize..n.name_off as usize + n.name_len as usize];
            nodes.push(Node {
                parent: n.parent,
                name_off: names.len() as u32,
                name_len: n.name_len,
                flags: n.flags,
            });
            names.push_str(name);
            keys.push(self.keys[i]);
        }
        for n in nodes.iter_mut() {
            let p = map[n.parent as usize];
            n.parent = if p == u32::MAX { 0 } else { p };
        }
        self.nodes = nodes;
        self.keys = keys;
        self.names = names;
        self.garbage = 0;
        map
    }

    // ---- Saving and loading ----

    const MAGIC: &'static [u8; 4] = b"CXI2";

    pub fn save(&self, w: &mut impl Write) -> io::Result<()> {
        w.write_all(Self::MAGIC)?;
        write_str(w, &self.root)?;
        for m in self.meta {
            w.write_all(&m.to_le_bytes())?;
        }
        w.write_all(&(self.nodes.len() as u64).to_le_bytes())?;
        w.write_all(&(self.names.len() as u64).to_le_bytes())?;
        for n in &self.nodes {
            w.write_all(&n.parent.to_le_bytes())?;
            w.write_all(&n.name_off.to_le_bytes())?;
            w.write_all(&n.name_len.to_le_bytes())?;
            w.write_all(&n.flags.to_le_bytes())?;
        }
        for k in &self.keys {
            w.write_all(&k.to_le_bytes())?;
        }
        w.write_all(self.names.as_bytes())
    }

    pub fn load(r: &mut impl Read) -> io::Result<Self> {
        let bad = || io::Error::new(io::ErrorKind::InvalidData, "not an index file");
        let mut magic = [0u8; 4];
        r.read_exact(&mut magic)?;
        if &magic != Self::MAGIC {
            return Err(bad());
        }
        let root = read_str(r)?;
        let mut meta = [0u64; 4];
        for m in meta.iter_mut() {
            *m = read_u64(r)?;
        }
        let count = read_u64(r)? as usize;
        let names_len = read_u64(r)? as usize;
        if count > 200_000_000 || names_len > 8_000_000_000 {
            return Err(bad());
        }
        let mut raw = vec![0u8; count * 12];
        r.read_exact(&mut raw)?;
        let nodes = raw
            .as_chunks::<12>()
            .0
            .iter()
            .map(|c| Node {
                parent: u32::from_le_bytes(c[0..4].try_into().unwrap()),
                name_off: u32::from_le_bytes(c[4..8].try_into().unwrap()),
                name_len: u16::from_le_bytes(c[8..10].try_into().unwrap()),
                flags: u16::from_le_bytes(c[10..12].try_into().unwrap()),
            })
            .collect::<Vec<_>>();
        let mut raw = vec![0u8; count * 8];
        r.read_exact(&mut raw)?;
        let keys = raw.as_chunks::<8>().0.iter().map(|c| u64::from_le_bytes(*c)).collect();
        let mut names = vec![0u8; names_len];
        r.read_exact(&mut names)?;
        let names = String::from_utf8(names).map_err(|_| bad())?;
        // Every name must sit on character boundaries inside the buffer.
        for n in &nodes {
            let (a, b) = (n.name_off as usize, n.name_off as usize + n.name_len as usize);
            if b > names.len() || !names.is_char_boundary(a) || !names.is_char_boundary(b) || n.parent as usize >= count
            {
                return Err(bad());
            }
        }
        Ok(Index {
            root,
            nodes,
            names,
            keys,
            garbage: 0,
            meta,
        })
    }
}

/// Names are capped so the length fits in 16 bits (Windows allows 255 characters anyway).
fn truncate(name: &str) -> &str {
    if name.len() <= 1024 {
        return name;
    }
    let mut end = 1024;
    while !name.is_char_boundary(end) {
        end -= 1;
    }
    &name[..end]
}

pub fn sort_hits(hits: &mut [Hit]) {
    hits.sort_by(|a, b| {
        b.rank
            .cmp(&a.rank)
            .then_with(|| a.path.len().cmp(&b.path.len()))
            .then_with(|| a.path.cmp(&b.path))
    });
}

/// Case-insensitive "starts with" where `prefix` is already lower-case.
pub fn starts_with_ci(s: &str, prefix: &str) -> bool {
    if s.len() < prefix.len() {
        return false;
    }
    if s.is_ascii() && prefix.is_ascii() {
        return s.as_bytes()[..prefix.len()].eq_ignore_ascii_case(prefix.as_bytes());
    }
    s.to_lowercase().starts_with(prefix)
}

fn write_str(w: &mut impl Write, s: &str) -> io::Result<()> {
    w.write_all(&(s.len() as u32).to_le_bytes())?;
    w.write_all(s.as_bytes())
}

fn read_str(r: &mut impl Read) -> io::Result<String> {
    let mut len = [0u8; 4];
    r.read_exact(&mut len)?;
    let len = u32::from_le_bytes(len) as usize;
    if len > 4096 {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "bad string"));
    }
    let mut buf = vec![0u8; len];
    r.read_exact(&mut buf)?;
    String::from_utf8(buf).map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "bad string"))
}

fn read_u64(r: &mut impl Read) -> io::Result<u64> {
    let mut b = [0u8; 8];
    r.read_exact(&mut b)?;
    Ok(u64::from_le_bytes(b))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Index {
        let mut ix = Index::new("C:\\");
        let users = ix.add(0, "Users", DIR, 0);
        let me = ix.add(users, "Sam", DIR, 0);
        let docs = ix.add(me, "Documents", DIR, 0);
        ix.add(docs, "Budget 2026.xlsx", 0, 0);
        ix.add(docs, "budget-old.xlsx", HIDDEN, 0);
        ix.add(me, "Notes about budget.txt", CLOUD, 0);
        ix
    }

    #[test]
    fn paths_and_search() {
        let ix = sample();
        let q = Query::new("budget");
        let (hits, total) = ix.search(&q, None, false, 10, &|| false);
        assert_eq!(total, 2);
        assert_eq!(hits[0].path, "C:\\Users\\Sam\\Documents\\Budget 2026.xlsx");
        assert!(hits.iter().any(|h| h.cloud));
        let (hits, total) = ix.search(&q, Some("c:\\users\\sam\\documents\\"), true, 10, &|| false);
        assert_eq!(total, 2);
        assert!(hits.iter().all(|h| h.path.contains("Documents")));
    }

    #[test]
    fn rename_remove_compact_and_save() {
        let mut ix = sample();
        ix.rename(4, 3, "Forecast 2027.xlsx", 0);
        ix.remove(2); // Sam: everything below is gone too
        assert!(ix.path(4).is_none());
        let q = Query::new("forecast");
        assert_eq!(ix.search(&q, None, true, 10, &|| false).1, 0);

        let mut ix = sample();
        ix.remove(5);
        ix.meta = [1, 2, 3, 4];
        let map = ix.compact();
        assert_eq!(map[5], u32::MAX);
        let mut buf = Vec::new();
        ix.save(&mut buf).unwrap();
        let back = Index::load(&mut buf.as_slice()).unwrap();
        assert_eq!(back.len(), ix.len());
        assert_eq!(back.meta, [1, 2, 3, 4]);
        assert_eq!(
            back.path(4).as_deref(),
            Some("C:\\Users\\Sam\\Documents\\Budget 2026.xlsx")
        );
        assert!(Index::load(&mut &b"nope"[..]).is_err());
    }
}
