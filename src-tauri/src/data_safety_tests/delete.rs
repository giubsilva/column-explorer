//! Data safety tests for delete: the practice folder, the Recycle Bin and permanent delete.
//! Moved unchanged from `data_safety_tests.rs`.

use super::{junction, s, text, TempDir};
use crate::delete::{check_path, delete_all};
use crate::fs_commands::trash_items;
use crate::tutorial::contains_in;
use std::fs;
use std::path::Path;

// ---------------------------------------------------------------- delete

#[test]
fn the_practice_folder_check_is_strict() {
    // Deletes inside the practice folder skip the Recycle Bin, so this check guards real files.
    let t = TempDir::new("practice");
    let root = t.dir("Tutorial Playground");
    let inside = t.file("Tutorial Playground/Notes/a.txt", "x");
    let outside = t.file("Documents/b.txt", "y");
    t.dir("Tutorial Playground2");
    let link = root.join("Link to Documents");
    junction(&link, &t.0.join("Documents"));

    assert!(contains_in(&root, &inside));
    assert!(contains_in(&root, &root.join("Notes")));
    assert!(!contains_in(&root, &root), "the folder itself is not inside");
    assert!(
        !contains_in(&root, &t.0.join("Tutorial Playground2")),
        "same start of the name"
    );
    assert!(
        !contains_in(&root, &root.join("..").join("Documents")),
        "`..` leaves the folder"
    );
    assert!(!contains_in(&root, &link.join("b.txt")), "a link to a folder outside");
    assert!(!contains_in(&root, &root.join("missing.txt")));
    assert!(!contains_in(&t.0.join("no such folder"), &outside));
}

/// Moves a file to this PC's Recycle Bin, then empties it from there. CI runs it:
/// `cargo test -- --include-ignored`.
#[test]
#[ignore = "uses the Recycle Bin; CI runs it"]
fn delete_moves_files_to_the_recycle_bin() {
    let t = TempDir::new("trash");
    let name = format!("ce-trash-test-{}.txt", std::process::id());
    let f = t.file(&name, "x");

    // From another thread, as the app does it, so COM is started there too.
    let path = s(&f);
    std::thread::spawn(move || trash_items(vec![path]))
        .join()
        .unwrap()
        .unwrap();
    assert!(!f.exists());

    let found: Vec<_> = trash::os_limited::list()
        .unwrap()
        .into_iter()
        .filter(|i| i.name == name.as_str())
        .collect();
    assert_eq!(found.len(), 1, "the file is in the Recycle Bin, not deleted for good");
    trash::os_limited::purge_all(found).unwrap();
}

// ---------------------------------------------------------------- permanent delete (Shift+Delete)

#[test]
fn delete_permanently_removes_a_file_and_a_folder_tree() {
    let t = TempDir::new("perm-tree");
    let f = t.file("notes.txt", "x");
    let tree = t.dir("Sam");
    t.file("Sam/a/b/deep.txt", "x");
    delete_all(&[s(&f), s(&tree)]).unwrap();
    assert!(!f.exists());
    assert!(!tree.exists());
}

#[test]
fn delete_permanently_never_follows_a_link_inside_a_folder() {
    let t = TempDir::new("perm-inner-link");
    let kept = t.file("keep/important.txt", "keep me");
    let gone = t.dir("gone");
    junction(&gone.join("link"), &t.0.join("keep"));
    delete_all(&[s(&gone)]).unwrap();
    assert!(!gone.exists());
    assert_eq!(text(&kept), "keep me", "the link's target is untouched");
}

#[test]
fn delete_permanently_removes_only_a_selected_link() {
    let t = TempDir::new("perm-link");
    let kept = t.file("keep/important.txt", "keep me");
    let link = t.0.join("link");
    junction(&link, &t.0.join("keep"));
    delete_all(&[s(&link)]).unwrap();
    assert!(fs::symlink_metadata(&link).is_err(), "the link is gone");
    assert_eq!(text(&kept), "keep me", "the link's target is untouched");
}

#[test]
fn delete_permanently_removes_a_read_only_file() {
    let t = TempDir::new("perm-readonly");
    let f = t.file("locked.txt", "x");
    let mut perms = fs::metadata(&f).unwrap().permissions();
    perms.set_readonly(true);
    fs::set_permissions(&f, perms).unwrap();
    delete_all(&[s(&f)]).unwrap();
    assert!(!f.exists());
}

#[test]
fn delete_permanently_goes_on_after_a_failure_and_names_it() {
    let t = TempDir::new("perm-partial");
    let missing = t.0.join("missing.txt");
    let f = t.file("notes.txt", "x");
    let err = delete_all(&[s(&missing), s(&f)]).unwrap_err();
    assert!(err.contains("missing.txt"), "{err}");
    assert!(!f.exists(), "the other item is still deleted");
}

/// Checks only the path rule: these paths must never reach a delete call.
#[test]
fn delete_permanently_refuses_a_drive_a_partial_path_and_dot_dot() {
    for p in [
        "C:\\",
        "\\\\?\\C:\\",
        "notes.txt",
        "Sam\\notes.txt",
        "C:\\Users\\..\\Windows",
    ] {
        assert!(check_path(Path::new(p)).is_err(), "{p} must be refused");
    }
    assert!(check_path(Path::new("C:\\Users\\Sam\\notes.txt")).is_ok());
}
