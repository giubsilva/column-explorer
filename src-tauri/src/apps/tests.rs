use super::*;

fn prog(name: &str, location: &str, icon: &str) -> Installed {
    Installed {
        name: name.into(),
        uninstall: "x".into(),
        location: location.into(),
        icon: icon.into(),
    }
}

#[test]
fn store_ids() {
    assert_eq!(
        store_family("Microsoft.WindowsCalculator_8wekyb3d8bbwe!App"),
        Some("Microsoft.WindowsCalculator_8wekyb3d8bbwe")
    );
    assert_eq!(
        store_family(r"{6D809377-6AF0-444B-8957-A3773F02200E}\Google\Chrome\Application\chrome.exe"),
        None
    );
    assert_eq!(store_family("bad'name!App"), None);
}

#[test]
fn matches_programs() {
    let list = vec![
        prog("Google Chrome", r"C:\Program Files\Google\Chrome\Application", ""),
        prog(
            "Bluebeam Revu 21",
            "",
            r"C:\Program Files\Bluebeam Software\Bluebeam Revu\21\Revu\Revu.exe",
        ),
        prog("7-Zip 24.08 (x64)", r"C:\Program Files\7-Zip\", ""),
    ];
    let chrome = r"{6D809377-6AF0-444B-8957-A3773F02200E}\Google\Chrome\Application\chrome.exe";
    assert_eq!(
        best_match("Google Chrome", chrome, &list).unwrap().name,
        "Google Chrome"
    );
    assert_eq!(best_match("Chrome", chrome, &list).unwrap().name, "Google Chrome");
    assert_eq!(
        best_match("Bluebeam Revu 21", "x", &list).unwrap().name,
        "Bluebeam Revu 21"
    );
    assert_eq!(
        best_match(
            "7-Zip File Manager",
            r"{6D809377-6AF0-444B-8957-A3773F02200E}\7-Zip\7zFM.exe",
            &list
        )
        .unwrap()
        .name,
        "7-Zip 24.08 (x64)"
    );
    assert!(best_match("Calculator", "x", &list).is_none());
}

#[test]
fn splits_commands() {
    assert_eq!(
        split_command(r#""C:\a b\unins000.exe" /SILENT"#),
        (r"C:\a b\unins000.exe".into(), "/SILENT".into())
    );
    assert_eq!(
        split_command(r"MsiExec.exe /I{1234}"),
        ("MsiExec.exe".into(), "/I{1234}".into())
    );
    assert_eq!(
        split_command(r"C:\Program Files\App\uninstall.exe --remove"),
        (r"C:\Program Files\App\uninstall.exe".into(), "--remove".into())
    );
}
