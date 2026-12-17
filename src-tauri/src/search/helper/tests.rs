use super::service::index_file;
use super::*;

#[test]
fn system_programs_use_the_system_folder() {
    let p = system_exe("schtasks.exe");
    assert!(p.is_absolute(), "{p:?}");
    assert!(
        p.to_string_lossy().to_lowercase().ends_with(r"\system32\schtasks.exe"),
        "{p:?}"
    );
    assert!(p.exists(), "{p:?}");
}

#[test]
fn program_files_ignores_environment_variables() {
    // The shell answer must not follow a value that the user can set.
    let before = program_files();
    std::env::set_var("ProgramW6432", r"C:\Users\Public\not-program-files");
    std::env::set_var("ProgramFiles", r"C:\Users\Public\not-program-files");
    let after = program_files();
    assert_eq!(before, after);
    assert!(!after.to_string_lossy().contains("not-program-files"));
    assert!(helper_dir().starts_with(&after));
    assert!(index_file('C').starts_with(helper_dir()));
    assert!(error_file().starts_with(helper_dir()));
}

#[test]
fn app_is_missing_only_when_its_drive_is_there() {
    let dir = std::env::temp_dir().join(format!("ce-helper-app-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let exe = dir.join("column-explorer.exe");
    std::fs::write(&exe, "x").unwrap();
    assert!(!app_missing(&exe), "exe present");
    std::fs::remove_file(&exe).unwrap();
    assert!(app_missing(&exe), "exe gone, drive present");
    std::fs::remove_dir_all(&dir).unwrap();
    assert!(app_missing(&exe), "folder gone too (uninstall removes it)");
    // A drive letter that is not connected: unknown, so the helper stays.
    let offline = (b'D'..=b'Z')
        .map(|c| c as char)
        .find(|c| !std::path::Path::new(&format!("{c}:\\")).exists());
    if let Some(c) = offline {
        assert!(!app_missing(std::path::Path::new(&format!(
            "{c}:\\Apps\\column-explorer.exe"
        ))));
    }
    assert!(!app_missing(std::path::Path::new("")));
    assert!(!app_missing(std::path::Path::new(r"relative\column-explorer.exe")));
}

#[test]
fn old_helper_files_are_removed_and_others_kept() {
    let dir = std::env::temp_dir().join(format!("ce-helper-old-{}", std::process::id()));
    std::fs::create_dir_all(dir.join("ntfs-D.bin")).unwrap(); // a folder with that name stays
    for f in [
        "ntfs-C.bin",
        "ntfs-C.tmp",
        "helper-error.txt",
        "volume-0001ABCD.bin",
        "notes.txt",
    ] {
        std::fs::write(dir.join(f), "x").unwrap();
    }
    remove_old_files_in(&dir);
    let mut left: Vec<String> = std::fs::read_dir(&dir)
        .unwrap()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();
    left.sort();
    assert_eq!(left, ["notes.txt", "ntfs-D.bin", "volume-0001ABCD.bin"]);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn parent_folder_is_removed_only_when_empty() {
    let dir = std::env::temp_dir().join(format!("ce-helper-parent-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("column-explorer.exe"), "x").unwrap();
    remove_if_empty(Some(&dir));
    assert!(dir.join("column-explorer.exe").exists(), "an app installed here stays");
    std::fs::remove_file(dir.join("column-explorer.exe")).unwrap();
    remove_if_empty(Some(&dir));
    assert!(!dir.exists(), "an empty folder goes");
    remove_if_empty(None);
}
