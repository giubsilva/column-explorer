//! Tests for the rule "the app must never lose user files": paste, move, rename, new folder,
//! delete and the practice folder. Each test works in its own temporary folder.

use crate::delete::{check_path, delete_all};
use crate::fs_commands::{create_folder, rename_path, trash_items};
use crate::fs_ops::paste_one;
use crate::tutorial::contains_in;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

/// A temporary folder that is removed when the test ends, also when it fails.
struct TempDir(PathBuf);

impl TempDir {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("ce-safety-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }

    fn file(&self, rel: &str, text: &str) -> PathBuf {
        let p = self.0.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(&p, text).unwrap();
        p
    }

    fn dir(&self, rel: &str) -> PathBuf {
        let p = self.0.join(rel);
        fs::create_dir_all(&p).unwrap();
        p
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        // remove_dir_all removes a folder link itself and never follows it.
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn text(p: &Path) -> String {
    fs::read_to_string(p).unwrap()
}

fn s(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

/// A folder link (junction) at `link` that points to `target`. Needs no admin rights.
fn junction(link: &Path, target: &Path) {
    let ok = Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(link)
        .arg(target)
        .output()
        .unwrap()
        .status
        .success();
    assert!(ok, "mklink /J failed");
}

// ---------------------------------------------------------------- paste

#[test]
fn paste_never_overwrites_a_file() {
    let t = TempDir::new("paste-file");
    let src = t.file("src/report.pdf", "new");
    let old = t.file("dest/report.pdf", "old");
    let dest = t.0.join("dest");

    let first = paste_one(&src, &dest, false).unwrap();
    let second = paste_one(&src, &dest, false).unwrap();

    assert_eq!(text(&old), "old", "the file already there is unchanged");
    assert_eq!(first.file_name().unwrap(), "report - Copy.pdf");
    assert_eq!(second.file_name().unwrap(), "report - Copy (2).pdf");
    assert_eq!(text(&first), "new");
}

#[test]
fn paste_never_overwrites_a_folder() {
    let t = TempDir::new("paste-folder");
    t.file("src/Photos/new.jpg", "new");
    let old = t.file("dest/Photos/old.jpg", "old");

    let pasted = paste_one(&t.0.join("src").join("Photos"), &t.0.join("dest"), false).unwrap();

    assert_eq!(pasted.file_name().unwrap(), "Photos - Copy");
    assert_eq!(text(&old), "old");
    assert!(!t.0.join("dest/Photos/new.jpg").exists(), "the folders are not merged");
    assert_eq!(text(&pasted.join("new.jpg")), "new");
}

#[test]
fn a_name_that_starts_with_a_dot_keeps_it() {
    let t = TempDir::new("paste-dot");
    let src = t.file(".gitignore", "x");
    let copy = paste_one(&src, &t.0, false).unwrap();
    assert_eq!(copy.file_name().unwrap(), ".gitignore - Copy");
}

#[test]
fn moving_an_item_into_its_own_folder_changes_nothing() {
    let t = TempDir::new("move-same");
    let src = t.file("a.txt", "hi");

    let out = paste_one(&src, &t.0, true).unwrap();

    assert_eq!(out, src);
    assert_eq!(text(&src), "hi");
    assert_eq!(fs::read_dir(&t.0).unwrap().count(), 1, "no copy is made");
}

#[test]
fn a_folder_cannot_go_inside_itself() {
    let t = TempDir::new("into-itself");
    let app = t.0.join("Projects").join("App");
    let deep = app.join("src").join("deep");
    fs::create_dir_all(&deep).unwrap();
    // A folder link elsewhere that leads into the folder (#31).
    let side_door = t.0.join("Shortcut to src");
    junction(&side_door, &app.join("src"));
    for cut in [false, true] {
        assert!(paste_one(&app, &deep, cut).is_err());
        assert!(paste_one(&app, &app, cut).is_err());
        // Other spellings of the same folder: letter case, forward slashes (#31).
        let upper = PathBuf::from(s(&deep).to_uppercase());
        assert!(paste_one(&app, &upper, cut).is_err());
        let slashes = PathBuf::from(s(&deep).replace('\\', "/"));
        assert!(paste_one(&app, &slashes, cut).is_err());
        assert!(paste_one(&app, &side_door, cut).is_err());
    }
    assert!(deep.is_dir(), "nothing moved");
    assert_eq!(fs::read_dir(&deep).unwrap().count(), 0, "nothing was copied into it");
}

// ---------------------------------------------------------------- folder links (#31)

#[test]
fn a_link_back_up_is_copied_as_a_link() {
    let t = TempDir::new("link-loop");
    t.file("a/sub/f.txt", "hi");
    let a = t.0.join("a");
    junction(&a.join("sub").join("loop"), &a);
    let dest = t.dir("dest");

    let copy = paste_one(&a, &dest, false).unwrap();

    assert_eq!(text(&copy.join("sub/f.txt")), "hi");
    let link = copy.join("sub").join("loop");
    assert!(junction::exists(&link).unwrap(), "the copy has a link, not a folder");
    assert_eq!(
        fs::canonicalize(&link).unwrap(),
        fs::canonicalize(&a).unwrap(),
        "it points where the original points"
    );
    let mut names: Vec<String> = fs::read_dir(copy.join("sub"))
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    assert_eq!(names, ["f.txt", "loop"], "one level only, no nested copies");
    assert!(
        junction::exists(a.join("sub").join("loop")).unwrap(),
        "the original is unchanged"
    );
}

#[test]
fn a_link_to_a_folder_outside_copies_only_the_link() {
    let t = TempDir::new("link-out");
    t.file("Big/huge.bin", "lots of data");
    t.file("src/notes.txt", "x");
    junction(&t.0.join("src").join("Big"), &t.0.join("Big"));
    let dest = t.dir("dest");

    let copy = paste_one(&t.0.join("src"), &dest, false).unwrap();

    let link = copy.join("Big");
    assert!(junction::exists(&link).unwrap());
    // The file is seen through the link, but it was not copied: there is one real copy.
    assert_eq!(
        fs::canonicalize(link.join("huge.bin")).unwrap(),
        fs::canonicalize(t.0.join("Big/huge.bin")).unwrap()
    );
    assert_eq!(text(&copy.join("notes.txt")), "x");
}

#[test]
fn a_link_itself_can_be_copied() {
    let t = TempDir::new("link-alone");
    let target = t.dir("Target");
    let link = t.0.join("Link");
    junction(&link, &target);

    let copy = paste_one(&link, &target, false).unwrap();

    assert!(
        junction::exists(&copy).unwrap(),
        "a link pasted into its own target is a link"
    );
    assert_eq!(fs::canonicalize(&copy).unwrap(), fs::canonicalize(&target).unwrap());
}

#[test]
fn a_symbolic_link_is_copied_as_a_link() {
    let t = TempDir::new("symlink");
    let f = t.file("real.txt", "x");
    let link = t.0.join("link.txt");
    // Making a symbolic link needs Developer Mode or admin rights. CI has them.
    if std::os::windows::fs::symlink_file(&f, &link).is_err() {
        eprintln!("skipped: this account can't make symbolic links");
        return;
    }
    let dest = t.dir("dest");

    let copy = paste_one(&link, &dest, false).unwrap();

    assert!(fs::symlink_metadata(&copy).unwrap().file_type().is_symlink());
    assert_eq!(fs::read_link(&copy).unwrap(), fs::read_link(&link).unwrap());
}

#[test]
fn a_copy_stops_with_an_error_before_it_can_crash() {
    let t = TempDir::new("deep");
    let mut deep = t.0.join("top");
    for _ in 0..=crate::fs_ops::MAX_COPY_DEPTH + 1 {
        deep = deep.join("d");
    }
    fs::create_dir_all(&deep).unwrap();
    let dest = t.dir("dest");

    let err = paste_one(&t.0.join("top"), &dest, false).unwrap_err();

    assert!(err.contains("too many folders"), "{err}");
    assert!(deep.is_dir(), "the original is unchanged");
}

#[test]
fn a_move_that_fails_keeps_the_original() {
    use std::os::windows::fs::OpenOptionsExt;
    let t = TempDir::new("move-fail");
    let src = t.file("src/busy.txt", "keep me");
    let dest = t.dir("dest");

    // Another program has the file open and shares it with no one: rename and copy both fail.
    let lock = fs::OpenOptions::new().read(true).share_mode(0).open(&src).unwrap();
    assert!(paste_one(&src, &dest, true).is_err());
    assert!(paste_one(&src, &dest, false).is_err());
    drop(lock);

    assert_eq!(text(&src), "keep me");
}

// ---------------------------------------------------------------- rename and new folder

#[test]
fn rename_refuses_a_name_that_is_already_used() {
    let t = TempDir::new("rename-clash");
    let a = t.file("a.txt", "a");
    let b = t.file("b.txt", "b");

    assert!(rename_path(s(&a), "b.txt".into()).is_err());
    // Windows ignores case, so "B.TXT" is the same name.
    assert!(rename_path(s(&a), "B.TXT".into()).is_err());

    assert_eq!(text(&a), "a");
    assert_eq!(text(&b), "b");
}

#[test]
fn rename_can_change_only_the_case() {
    let t = TempDir::new("rename-case");
    let a = t.file("readme.txt", "x");

    let out = rename_path(s(&a), "README.txt".into()).unwrap();

    let names: Vec<String> = fs::read_dir(&t.0)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(names, ["README.txt"]);
    assert_eq!(text(Path::new(&out)), "x");
}

#[test]
fn new_folder_never_uses_a_name_that_is_already_used() {
    let t = TempDir::new("new-folder");
    // A file with the name counts too.
    t.file("New folder", "a file");

    let first = create_folder(s(&t.0), "New folder".into()).unwrap();
    let second = create_folder(s(&t.0), "New folder".into()).unwrap();

    assert!(first.ends_with("New folder (2)"));
    assert!(second.ends_with("New folder (3)"));
    assert_eq!(text(&t.0.join("New folder")), "a file");
}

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
