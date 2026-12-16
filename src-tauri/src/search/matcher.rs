//! Name and content matching for search. Names: every space-separated word of the
//! query must appear in the name (any order, ignoring case), like Everything.
//! Contents: every word must appear somewhere in the text, also in any order, ignoring case.
//! Words in "double quotes" stay together: that phrase must appear as typed (names and text).

/// A query, lower-cased and split into words once, then matched many times.
#[derive(Clone, Debug)]
pub struct Query {
    /// The search terms: single words, and quoted phrases kept whole ("site plan" is one
    /// term, so it matches only those words together in that order).
    pub words: Vec<String>,
    /// The whole query, lower-cased, without quotes.
    pub phrase: String,
    /// Which kinds of item to return.
    pub only: Only,
    /// File types wanted: lower-case extensions without the dot. Empty: any type.
    pub exts: Vec<String>,
}

/// The "All / Folders / Files" filter.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Only {
    #[default]
    All,
    Folders,
    Files,
}

impl Only {
    pub fn parse(s: &str) -> Self {
        match s {
            "folders" => Only::Folders,
            "files" => Only::Files,
            _ => Only::All,
        }
    }
    pub fn as_str(self) -> &'static str {
        match self {
            Only::All => "all",
            Only::Folders => "folders",
            Only::Files => "files",
        }
    }
}

impl Query {
    pub fn new(text: &str) -> Self {
        let lower = text.trim().to_lowercase();
        let phrase = lower.replace('"', " ").split_whitespace().collect::<Vec<_>>().join(" ");
        // Every other piece between quotes is a phrase (an unclosed quote runs to the end).
        let mut words = Vec::new();
        for (i, part) in lower.split('"').enumerate() {
            if i % 2 == 1 {
                let p = part.split_whitespace().collect::<Vec<_>>().join(" ");
                if !p.is_empty() {
                    words.push(p);
                }
            } else {
                words.extend(part.split_whitespace().map(str::to_string));
            }
        }
        Query {
            words,
            phrase,
            only: Only::All,
            exts: Vec::new(),
        }
    }

    pub fn with_only(mut self, only: Only) -> Self {
        self.only = only;
        self
    }

    pub fn with_exts(mut self, exts: Vec<String>) -> Self {
        self.exts = exts
            .iter()
            .map(|e| e.trim().trim_start_matches('.').to_lowercase())
            .filter(|e| !e.is_empty())
            .collect();
        self
    }

    /// Does the filter allow this item? With file types chosen, only files of those types.
    pub fn wants_item(&self, is_dir: bool, name: &str) -> bool {
        if !self.wants(is_dir) {
            return false;
        }
        self.exts.is_empty()
            || (!is_dir
                && name
                    .rsplit_once('.')
                    .is_some_and(|(_, ext)| self.exts.iter().any(|x| x.eq_ignore_ascii_case(ext))))
    }

    /// Does the filter allow this kind of item?
    pub fn wants(&self, is_dir: bool) -> bool {
        match self.only {
            Only::All => true,
            Only::Folders => is_dir,
            Only::Files => !is_dir,
        }
    }

    pub fn is_empty(&self) -> bool {
        self.words.is_empty()
    }

    /// True when every word is somewhere in `name`.
    pub fn matches_name(&self, name: &str) -> bool {
        !self.words.is_empty() && self.words.iter().all(|w| icontains(name, w))
    }

    /// Higher is better: whole-name matches, then names starting with the query, then shorter names.
    pub fn rank(&self, name: &str) -> i32 {
        let lower = name.to_lowercase();
        let stem = lower.rsplit_once('.').map(|(s, _)| s).unwrap_or(&lower);
        let mut score = 0;
        if stem == self.phrase || lower == self.phrase {
            score += 1000;
        } else if lower.starts_with(&self.phrase) {
            score += 500;
        } else if self.words.first().is_some_and(|w| lower.starts_with(w.as_str())) {
            score += 200;
        }
        score - (name.len() as i32).min(200)
    }
}

/// Case-insensitive "contains" where `needle` is already lower-case.
/// ASCII names (most of them) take a fast path with no allocation.
pub fn icontains(hay: &str, needle: &str) -> bool {
    if needle.is_empty() {
        return true;
    }
    if hay.is_ascii() && needle.is_ascii() {
        let (h, n) = (hay.as_bytes(), needle.as_bytes());
        if n.len() > h.len() {
            return false;
        }
        let first = n[0];
        let upper = first.to_ascii_uppercase();
        let last_start = h.len() - n.len();
        let mut i = 0;
        while i <= last_start {
            // Jump to the next place the first letter appears (either case).
            match memchr::memchr2(first, upper, &h[i..=last_start]) {
                None => return false,
                Some(off) => i += off,
            }
            if h[i..i + n.len()].eq_ignore_ascii_case(n) {
                return true;
            }
            i += 1;
        }
        false
    } else {
        hay.to_lowercase().contains(needle)
    }
}

/// Text-like files whose contents are worth searching.
pub const TEXT_EXTENSIONS: &[&str] = &[
    "txt",
    "md",
    "markdown",
    "log",
    "csv",
    "tsv",
    "json",
    "jsonc",
    "xml",
    "yaml",
    "yml",
    "toml",
    "ini",
    "cfg",
    "conf",
    "env",
    "html",
    "htm",
    "css",
    "scss",
    "less",
    "js",
    "jsx",
    "mjs",
    "cjs",
    "ts",
    "tsx",
    "vue",
    "svelte",
    "py",
    "rb",
    "php",
    "java",
    "kt",
    "kts",
    "swift",
    "c",
    "h",
    "cpp",
    "hpp",
    "cc",
    "cs",
    "go",
    "rs",
    "lua",
    "pl",
    "r",
    "sql",
    "sh",
    "bash",
    "zsh",
    "ps1",
    "psm1",
    "bat",
    "cmd",
    "reg",
    "gradle",
    "properties",
    "dart",
    "scala",
    "m",
    "vb",
    "fs",
    "tex",
    "rst",
    "adoc",
    "srt",
    "vtt",
    "gitignore",
    "editorconfig",
    "dockerfile",
    "makefile",
];

/// Biggest file whose contents are searched.
pub const CONTENT_LIMIT: u64 = 4 * 1024 * 1024;

/// A text file's bytes as text: UTF-16 (Windows "Unicode", with its byte order mark) or
/// UTF-8 / ANSI. None for binary data.
fn decode(bytes: &[u8]) -> Option<String> {
    let utf16 = |rest: &[u8], le: bool| {
        let units = rest.as_chunks::<2>().0.iter().map(|&c| {
            if le {
                u16::from_le_bytes(c)
            } else {
                u16::from_be_bytes(c)
            }
        });
        char::decode_utf16(units)
            .map(|c| c.unwrap_or('\u{FFFD}'))
            .collect::<String>()
    };
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        return Some(utf16(rest, true));
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        return Some(utf16(rest, false));
    }
    let bytes = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    if memchr::memchr(0, &bytes[..bytes.len().min(8192)]).is_some() {
        return None;
    }
    Some(String::from_utf8_lossy(bytes).into_owned())
}

/// Look for the query inside `bytes` (a text file's contents): every word must be in the
/// file, in any order, ignoring case (like name search). Returns the line number and a
/// trimmed copy of the line where the whole query appears, or else where its first word
/// does. None if a word is missing or the data is binary.
pub fn find_in_text(bytes: &[u8], q: &Query) -> Option<(usize, String)> {
    if q.words.is_empty() {
        return None;
    }
    let text = decode(bytes)?;
    // Lower-case once (ASCII text, most files, takes the quick way), then fast searches over it.
    let lower = if text.is_ascii() {
        text.to_ascii_lowercase()
    } else {
        text.to_lowercase()
    };
    let find = |needle: &str| memchr::memmem::find(lower.as_bytes(), needle.as_bytes());
    let first = find(&q.words[0])?;
    if !q.words[1..].iter().all(|w| find(w).is_some()) {
        return None;
    }
    let at = if q.words.len() > 1 {
        find(&q.phrase).unwrap_or(first)
    } else {
        first
    };
    // Lower-casing keeps every line break, so the line number found in `lower` is right for `text`.
    let line_no = memchr::memchr_iter(b'\n', &lower.as_bytes()[..at]).count() + 1;
    let mut line = text.split('\n').nth(line_no - 1).unwrap_or("").trim().to_string();
    if line.chars().count() > 160 {
        line = line.chars().take(160).collect::<String>() + "…";
    }
    Some((line_no, line))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_match_any_order() {
        let q = Query::new("report 2026");
        assert!(q.matches_name("Quarterly Report - 2026.xlsx"));
        assert!(q.matches_name("2026 REPORT.pdf"));
        assert!(!q.matches_name("Report 2025.pdf"));
        assert!(Query::new("été").matches_name("Photos d'Été.jpg"));
        assert!(!Query::new("").matches_name("anything"));
    }

    #[test]
    fn quoted_phrases() {
        let q = Query::new(r#"budget "Site  Plan" 2026"#);
        assert_eq!(q.words, vec!["budget", "site plan", "2026"]);
        assert_eq!(q.phrase, "budget site plan 2026");
        assert!(q.matches_name("2026 Budget - site plan.pdf"));
        assert!(
            !q.matches_name("2026 budget plan for site.pdf"),
            "the phrase must stay together"
        );
        let text = b"The site plan was approved.\nThe plan for the site is late.";
        assert_eq!(
            find_in_text(text, &Query::new(r#""plan for the site""#)),
            Some((2, "The plan for the site is late.".into()))
        );
        assert_eq!(find_in_text(text, &Query::new(r#""site is approved""#)), None);
        // An unclosed quote runs to the end; empty quotes are ignored.
        assert_eq!(Query::new(r#"a "b c"#).words, vec!["a", "b c"]);
        assert!(Query::new(r#""""#).is_empty());
    }

    #[test]
    fn file_types() {
        let q = Query::new("plan").with_exts(vec![".PDF".into(), "xlsx".into(), " ".into()]);
        assert_eq!(q.exts, vec!["pdf", "xlsx"]);
        assert!(q.wants_item(false, "Site plan.PDF"));
        assert!(q.wants_item(false, "plan.xlsx"));
        assert!(!q.wants_item(false, "plan.docx"));
        assert!(!q.wants_item(false, "plan"));
        assert!(!q.wants_item(true, "plan.pdf"), "folders aren't a file type");
        assert!(
            Query::new("plan").wants_item(true, "plans"),
            "no types chosen: anything"
        );
    }

    #[test]
    fn icontains_edges() {
        assert!(icontains("abcABC", "cab"));
        assert!(icontains("x", "x"));
        assert!(!icontains("ab", "abc"));
        assert!(icontains("Hello World", "o w"));
    }

    #[test]
    fn ranking() {
        let q = Query::new("budget");
        assert!(q.rank("budget.xlsx") > q.rank("budget summary.xlsx"));
        assert!(q.rank("budget summary.xlsx") > q.rank("old budget.xlsx"));
    }

    #[test]
    fn content_lines() {
        let q = |s: &str| Query::new(s);
        let text = b"first line\nThe Quick brown fox\nlast";
        assert_eq!(
            find_in_text(text, &q("quick brown")),
            Some((2, "The Quick brown fox".into()))
        );
        assert_eq!(find_in_text(b"bin\0ary quick", &q("quick")), None);
        assert_eq!(find_in_text(text, &q("zebra")), None);
        // Words in any order, even on different lines; the line shown is the first word's.
        assert_eq!(
            find_in_text(text, &q("brown quick")),
            Some((2, "The Quick brown fox".into()))
        );
        assert_eq!(find_in_text(text, &q("last first")), Some((3, "last".into())));
        assert_eq!(find_in_text(text, &q("quick zebra")), None);
        // Windows "Unicode" (UTF-16 with a byte order mark) and UTF-8 with a byte order mark.
        let mut u16le = vec![0xFF, 0xFE];
        for c in "one\r\nConcrete pour\r\n".encode_utf16() {
            u16le.extend(c.to_le_bytes());
        }
        assert_eq!(
            find_in_text(&u16le, &q("pour concrete")),
            Some((2, "Concrete pour".into()))
        );
        assert_eq!(
            find_in_text(b"\xEF\xBB\xBFConcrete", &q("concrete")),
            Some((1, "Concrete".into()))
        );
        // Accents: the line number stays right after lower-casing.
        assert_eq!(
            find_in_text("a\nPhotos d'\u{c9}t\u{e9}\n".as_bytes(), &q("été")),
            Some((2, "Photos d'Été".into()))
        );
    }
}
