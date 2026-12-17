//! A practice folder for the tutorial. It lives in the app's own data folder, so
//! renaming, moving and deleting things in it never touches the user's files.

use std::fs;
use std::path::{Path, PathBuf};

const FOLDER_NAME: &str = "Tutorial Playground";

/// `%LOCALAPPDATA%\Column Explorer\Tutorial Playground` (or the temp folder as a fallback).
pub fn root() -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("Column Explorer").join(FOLDER_NAME)
}

/// True when `path` is inside the practice folder (deletes there skip the Recycle Bin).
pub fn contains(path: &Path) -> bool {
    contains_in(&root(), path)
}

/// `contains` for any practice folder `root`, so tests can use a temporary folder.
/// Both paths are resolved first: `..` and folder links cannot point out of the folder.
pub(crate) fn contains_in(root: &Path, path: &Path) -> bool {
    let Ok(root) = fs::canonicalize(root) else {
        return false;
    };
    match fs::canonicalize(path) {
        Ok(p) => p != root && p.starts_with(&root),
        Err(_) => false,
    }
}

const START_HERE: &str = "Welcome to the practice folder!\r\n\
\r\n\
Everything in here is a copy made just for the tutorial.\r\n\
Rename, move, copy or delete anything you like. Your own files are never touched.\r\n\
\r\n\
Press Ctrl+K at any time to see every keyboard shortcut.\r\n\
Use \"Reset practice folder\" in the tutorial card to start over.\r\n";

const SVG_COLORS: [(&str, &str); 4] = [
    ("Sunset.svg", "#f97316"),
    ("Lake.svg", "#0ea5e9"),
    ("Forest.svg", "#16a34a"),
    ("Night sky.svg", "#4338ca"),
];

fn picture(color: &str) -> String {
    format!(
        "<svg xmlns='http://www.w3.org/2000/svg' width='640' height='420' viewBox='0 0 640 420'>\
<rect width='640' height='420' fill='{color}'/>\
<circle cx='500' cy='110' r='60' fill='#fff' opacity='0.85'/>\
<path d='M0 420 L180 220 L300 330 L420 200 L640 420 Z' fill='#000' opacity='0.25'/>\
</svg>"
    )
}

fn write(path: PathBuf, text: &str) -> std::io::Result<()> {
    fs::write(path, text)
}

fn build(root: &Path) -> std::io::Result<()> {
    fs::create_dir_all(root)?;
    write(root.join("1 - Start here.txt"), START_HERE)?;
    write(root.join("Rename me.txt"), "Select me and press F2 to rename.\r\n")?;
    write(root.join("Delete me.txt"), "Select me and press Delete.\r\n")?;
    write(
        root.join("Move me.txt"),
        "Cut me with Ctrl+X, open the Archive folder and paste with Ctrl+V.\r\n",
    )?;

    let projects = root.join("Projects");
    for (name, files) in [
        (
            "Harbour View Tower",
            vec![
                ("Schedule.txt", "Week 1: site prep\r\nWeek 2: foundations\r\n"),
                ("Budget.csv", "Item,Cost\r\nConcrete,12000\r\nSteel,18500\r\n"),
            ],
        ),
        (
            "Maple Street Depot",
            vec![(
                "Notes.md",
                "# Maple Street Depot\r\n\r\n- Order irrigation parts\r\n- Call the city inspector\r\n",
            )],
        ),
        (
            "Riverside Park",
            vec![("Plant list.csv", "Plant,Qty\r\nMaple,12\r\nFern,40\r\n")],
        ),
    ] {
        let dir = projects.join(name);
        fs::create_dir_all(&dir)?;
        for (f, text) in files {
            write(dir.join(f), text)?;
        }
    }

    let photos = root.join("Photos");
    fs::create_dir_all(&photos)?;
    for (name, color) in SVG_COLORS {
        write(photos.join(name), &picture(color))?;
    }

    let notes = root.join("Notes");
    fs::create_dir_all(&notes)?;
    write(
        notes.join("Meeting notes.txt"),
        "Monday meeting\r\n- Review the schedule\r\n- Plan site visits\r\n",
    )?;
    write(notes.join("To do.md"), "# To do\r\n\r\n- [ ] Learn the arrow keys\r\n- [ ] Try type-to-search\r\n- [ ] Open the shortcuts list with Ctrl+K\r\n")?;
    write(
        notes.join("Shopping list.txt"),
        "Gloves\r\nSafety glasses\r\nMarking paint\r\n",
    )?;

    let archive = root.join("Archive");
    fs::create_dir_all(archive.join("2025"))?;
    write(
        archive.join("2025").join("Old report.txt"),
        "An old report you can safely delete.\r\n",
    )?;
    Ok(())
}

/// Make the practice folder if it's missing (or rebuild it when `reset`), and return its path.
#[tauri::command]
pub fn tutorial_folder(reset: bool) -> Result<String, String> {
    let root = root();
    if reset && root.exists() {
        // Only ever removes our own folder, by its fixed name inside the app's data folder.
        debug_assert!(root.ends_with(FOLDER_NAME));
        fs::remove_dir_all(&root).map_err(|e| format!("Couldn't reset the practice folder: {e}"))?;
    }
    if reset || !root.exists() {
        build(&root).map_err(|e| format!("Couldn't create the practice folder: {e}"))?;
    }
    Ok(root.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_practice_tree() {
        let dir = std::env::temp_dir().join(format!("ce-tutorial-test-{}", std::process::id()));
        let root = dir.join(FOLDER_NAME);
        build(&root).unwrap();
        assert!(root
            .join("Projects")
            .join("Harbour View Tower")
            .join("Budget.csv")
            .is_file());
        assert!(root.join("Photos").join("Lake.svg").is_file());
        assert!(root.join("Rename me.txt").is_file());
        fs::remove_dir_all(&dir).unwrap();
    }
}
