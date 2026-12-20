//! Data safety tests for the editor tab: encodings and line endings stay the same,
//! a save never replaces changes by another program without a clear choice, and it leaves no temporary files.

use super::{s, TempDir};
use crate::editor::{
    decode, encode, open, save, split_lines, EditorError, Encoding, Limits, LineEnding, OpenedFiles, ReadOnlyReason,
    SaveRequest, TextFile, LIMITS,
};
use std::fs;
use std::path::Path;

fn request(path: &Path, f: &TextFile, text: &str) -> SaveRequest {
    SaveRequest {
        path: s(path),
        text: text.to_owned(),
        encoding: f.encoding,
        line_ending: f.line_ending,
        size: f.size,
        modified: f.modified,
        overwrite: false,
    }
}

fn names_in(dir: &Path) -> Vec<String> {
    let mut v: Vec<String> = fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    v.sort();
    v
}

// ---------------------------------------------------------------- encodings

#[test]
fn every_encoding_and_line_ending_round_trips_byte_for_byte() {
    let text = "# Notes\nCafé, naïve, 日本, ✓ 🙂\n\nLast line";
    for encoding in [Encoding::Utf8, Encoding::Utf8Bom, Encoding::Utf16Le, Encoding::Utf16Be] {
        for ending in [LineEnding::Crlf, LineEnding::Lf] {
            let bytes = encode(text, encoding, ending).unwrap();
            let decoded = decode(&bytes).unwrap();
            assert_eq!(decoded.encoding, encoding);
            assert!(!decoded.lossy);
            let (lines, found, mixed) = split_lines(&decoded.text);
            assert_eq!(
                (lines.as_str(), found, mixed),
                (text, ending, false),
                "{encoding:?} {ending:?}"
            );
            assert_eq!(
                encode(&lines, encoding, found).unwrap(),
                bytes,
                "{encoding:?} {ending:?}"
            );
        }
    }
}

#[test]
fn byte_order_marks_are_found() {
    assert_eq!(decode(b"\xEF\xBB\xBFhi").unwrap().encoding, Encoding::Utf8Bom);
    assert_eq!(decode(b"\xFF\xFEh\0i\0").unwrap().text, "hi");
    assert_eq!(decode(b"\xFE\xFF\0h\0i").unwrap().text, "hi");
    assert_eq!(decode(b"plain").unwrap().encoding, Encoding::Utf8);
}

#[test]
fn nul_characters_mean_not_text() {
    assert_eq!(decode(b"ab\0cd").err(), Some(EditorError::Binary));
    assert_eq!(decode(b"\xEF\xBB\xBFab\0").err(), Some(EditorError::Binary));
    assert_eq!(decode(b"\xFF\xFEh\0\0\0").err(), Some(EditorError::Binary));
    // An odd number of bytes is not UTF-16.
    assert_eq!(decode(b"\xFF\xFEh\0i").err(), Some(EditorError::Binary));
}

#[test]
fn old_code_page_text_opens_read_only() {
    let dir = TempDir::new("editor-ansi");
    let p = dir.0.join("old.txt");
    fs::write(&p, b"caf\xE9\r\nSam\r\n").unwrap();
    let f = open(&s(&p), false, &OpenedFiles::default(), LIMITS).unwrap();
    assert_eq!(f.encoding, Encoding::Ansi);
    assert_eq!(f.read_only, Some(ReadOnlyReason::Encoding));
    assert!(f.text.starts_with("caf") && f.text.ends_with("\nSam\n"));
    // Saving it would change characters, so encode refuses.
    assert_eq!(
        encode(&f.text, Encoding::Ansi, LineEnding::Crlf).err(),
        Some(EditorError::ReadOnly)
    );
}

#[test]
fn bad_bytes_after_a_byte_order_mark_open_read_only() {
    let dir = TempDir::new("editor-lossy");
    let p = dir.0.join("bad.txt");
    fs::write(&p, b"\xEF\xBB\xBFok \xFF\xFE end").unwrap();
    let f = open(&s(&p), false, &OpenedFiles::default(), LIMITS).unwrap();
    assert_eq!(f.read_only, Some(ReadOnlyReason::Encoding));
}

#[test]
fn mixed_line_endings_are_reported() {
    let (text, ending, mixed) = split_lines("a\r\nb\r\nc\nd");
    assert_eq!((text.as_str(), ending, mixed), ("a\nb\nc\nd", LineEnding::Crlf, true));
    let (_, ending, mixed) = split_lines("one line");
    assert_eq!((ending, mixed), (LineEnding::Crlf, false));
}

// ---------------------------------------------------------------- open

#[test]
fn only_real_files_open() {
    let dir = TempDir::new("editor-notfile");
    let opened = OpenedFiles::default();
    assert_eq!(
        open(&s(&dir.0), false, &opened, LIMITS).err(),
        Some(EditorError::NotFile)
    );
    assert_eq!(
        open("notes.txt", false, &opened, LIMITS).err(),
        Some(EditorError::NotFile)
    );
    assert_eq!(
        open(r"\\.\COM1", false, &opened, LIMITS).err(),
        Some(EditorError::NotFile)
    );
    assert_eq!(
        open(&s(&dir.0.join("gone.txt")), false, &opened, LIMITS).err(),
        Some(EditorError::Missing)
    );
}

#[test]
fn large_files_open_read_only_and_very_large_files_do_not_open() {
    let dir = TempDir::new("editor-large");
    let p = dir.file("app.log", &"0123456789\n".repeat(10)); // 110 bytes
    let opened = OpenedFiles::default();
    let small = Limits {
        read_only_over: 100,
        max_open: 1000,
    };
    assert_eq!(
        open(&s(&p), false, &opened, small).unwrap().read_only,
        Some(ReadOnlyReason::Large)
    );
    let tiny = Limits {
        read_only_over: 10,
        max_open: 100,
    };
    assert_eq!(
        open(&s(&p), false, &opened, tiny).err(),
        Some(EditorError::TooLarge { size: 110 })
    );
}

// ---------------------------------------------------------------- save

#[test]
fn save_keeps_the_encoding_and_line_endings() {
    let dir = TempDir::new("editor-keep");
    let p = dir.0.join("notes.txt");
    fs::write(&p, encode("one\ntwo", Encoding::Utf16Le, LineEnding::Crlf).unwrap()).unwrap();
    let opened = OpenedFiles::default();
    let f = open(&s(&p), false, &opened, LIMITS).unwrap();
    assert_eq!(
        (f.text.as_str(), f.encoding, f.line_ending),
        ("one\ntwo", Encoding::Utf16Le, LineEnding::Crlf)
    );
    let saved = save(&request(&p, &f, "one\ntwo\nthree"), &opened).unwrap();
    let bytes = fs::read(&p).unwrap();
    assert_eq!(
        bytes,
        encode("one\ntwo\nthree", Encoding::Utf16Le, LineEnding::Crlf).unwrap()
    );
    assert_eq!(saved.size, bytes.len() as u64);
    assert_eq!(names_in(&dir.0), ["notes.txt"], "no temporary file is left");
}

#[test]
fn save_refuses_a_file_the_editor_did_not_open() {
    let dir = TempDir::new("editor-notopened");
    let p = dir.file("other.txt", "keep me");
    let f = open(&s(&p), false, &OpenedFiles::default(), LIMITS).unwrap();
    assert_eq!(
        save(&request(&p, &f, "changed"), &OpenedFiles::default()).err(),
        Some(EditorError::NotOpened)
    );
    assert_eq!(fs::read_to_string(&p).unwrap(), "keep me");
}

#[test]
fn save_never_replaces_changes_by_another_program_without_a_choice() {
    let dir = TempDir::new("editor-changed");
    let p = dir.file("notes.txt", "first");
    let opened = OpenedFiles::default();
    let f = open(&s(&p), false, &opened, LIMITS).unwrap();
    fs::write(&p, "changed by Sam's other app").unwrap();
    let mut req = request(&p, &f, "mine");
    assert_eq!(save(&req, &opened).err(), Some(EditorError::Changed));
    assert_eq!(fs::read_to_string(&p).unwrap(), "changed by Sam's other app");
    req.overwrite = true;
    save(&req, &opened).unwrap();
    assert_eq!(fs::read_to_string(&p).unwrap(), "mine");
}

#[test]
fn a_second_save_uses_the_size_and_time_of_the_first() {
    let dir = TempDir::new("editor-twice");
    let p = dir.file("notes.txt", "a");
    let opened = OpenedFiles::default();
    let f = open(&s(&p), false, &opened, LIMITS).unwrap();
    let first = save(&request(&p, &f, "ab"), &opened).unwrap();
    let mut req = request(&p, &f, "abc");
    (req.size, req.modified) = (first.size, first.modified);
    save(&req, &opened).unwrap();
    assert_eq!(fs::read_to_string(&p).unwrap(), "abc");
}

#[test]
fn save_does_not_create_a_deleted_file_again_without_a_choice() {
    let dir = TempDir::new("editor-missing");
    let p = dir.file("notes.txt", "text");
    let opened = OpenedFiles::default();
    let f = open(&s(&p), false, &opened, LIMITS).unwrap();
    fs::remove_file(&p).unwrap();
    let mut req = request(&p, &f, "text again");
    assert_eq!(save(&req, &opened).err(), Some(EditorError::Missing));
    assert!(!p.exists());
    req.overwrite = true;
    save(&req, &opened).unwrap();
    assert_eq!(fs::read_to_string(&p).unwrap(), "text again");
    assert_eq!(names_in(&dir.0), ["notes.txt"]);
}

#[test]
fn read_only_files_open_read_only_and_are_never_saved() {
    let dir = TempDir::new("editor-readonly");
    let p = dir.file("locked.txt", "locked");
    let mut perms = fs::metadata(&p).unwrap().permissions();
    perms.set_readonly(true);
    fs::set_permissions(&p, perms.clone()).unwrap();
    let opened = OpenedFiles::default();
    let f = open(&s(&p), false, &opened, LIMITS).unwrap();
    assert_eq!(f.read_only, Some(ReadOnlyReason::Attribute));
    let mut req = request(&p, &f, "changed");
    req.overwrite = true;
    assert_eq!(save(&req, &opened).err(), Some(EditorError::ReadOnly));
    assert_eq!(fs::read_to_string(&p).unwrap(), "locked");
    // The test folder must be removable at the end.
    #[allow(clippy::permissions_set_readonly_false)]
    perms.set_readonly(false);
    fs::set_permissions(&p, perms).unwrap();
}

#[cfg(windows)]
#[test]
fn save_keeps_the_hidden_attribute() {
    use std::os::windows::fs::MetadataExt;
    const HIDDEN: u32 = 0x2;
    let dir = TempDir::new("editor-hidden");
    let p = dir.file("secret.txt", "a");
    let ok = std::process::Command::new("attrib")
        .arg("+h")
        .arg(&p)
        .status()
        .unwrap()
        .success();
    assert!(ok);
    let opened = OpenedFiles::default();
    let f = open(&s(&p), false, &opened, LIMITS).unwrap();
    save(&request(&p, &f, "b"), &opened).unwrap();
    assert_ne!(fs::metadata(&p).unwrap().file_attributes() & HIDDEN, 0);
    assert_eq!(fs::read_to_string(&p).unwrap(), "b");
}
