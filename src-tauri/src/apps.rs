#![cfg_attr(not(windows), allow(dead_code))]
//! Installed apps, from the same list the Start menu uses (the shell's Apps folder).
//! It holds desktop programs and Store apps alike; each one is opened by its app id.

use serde::Serialize;
#[cfg(windows)]
use std::process::Command;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct App {
    name: String,
    /// The app's id in the Apps folder (an AppUserModelID or a program path).
    id: String,
}

#[cfg(windows)]
fn list() -> Result<Vec<App>, String> {
    use windows::core::HSTRING;
    use windows::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, CoUninitialize, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{
        BHID_EnumItems, IEnumShellItems, IShellItem, SHCreateItemFromParsingName, SIGDN_NORMALDISPLAY,
        SIGDN_PARENTRELATIVEPARSING,
    };

    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let result = (|| -> Result<Vec<App>, String> {
            let folder: IShellItem =
                SHCreateItemFromParsingName(&HSTRING::from("shell:AppsFolder"), None).map_err(|e| e.message())?;
            let items: IEnumShellItems = folder.BindToHandler(None, &BHID_EnumItems).map_err(|e| e.message())?;
            let mut apps = Vec::new();
            loop {
                let mut got = [None];
                let mut n = 0u32;
                if items.Next(&mut got, Some(&mut n)).is_err() || n == 0 {
                    break;
                }
                let Some(item) = got[0].take() else { break };
                let text = |kind| -> Option<String> {
                    let p = item.GetDisplayName(kind).ok()?;
                    let s = p.to_string().ok();
                    CoTaskMemFree(Some(p.0 as *const _));
                    s
                };
                if let (Some(name), Some(id)) = (text(SIGDN_NORMALDISPLAY), text(SIGDN_PARENTRELATIVEPARSING)) {
                    if !name.trim().is_empty() && !id.is_empty() {
                        apps.push(App { name, id });
                    }
                }
            }
            Ok(apps)
        })();
        CoUninitialize();
        result
    }
}

#[cfg(not(windows))]
fn list() -> Result<Vec<App>, String> {
    Ok(Vec::new())
}

/// Every installed app, sorted by name.
#[tauri::command]
pub async fn list_apps() -> Result<Vec<App>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut apps = std::thread::spawn(list)
            .join()
            .map_err(|_| "Couldn't read the app list.".to_string())??;
        apps.sort_by(|a, b| crate::fs_commands::natural_cmp(&a.name.to_lowercase(), &b.name.to_lowercase()));
        apps.dedup_by(|a, b| a.id == b.id);
        Ok(apps)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Start an app by its id, the same way the Start menu does.
#[tauri::command]
pub fn launch_app(id: String) -> Result<(), String> {
    if id.contains('"') {
        return Err("That doesn't look like an app id.".into());
    }
    std::process::Command::new("explorer.exe")
        .arg(format!("shell:AppsFolder\\{id}"))
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Couldn't start the app: {e}"))
}

/// An app's icon as a PNG data URL.
#[tauri::command]
pub async fn app_icon(id: String, size: i32) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        std::thread::spawn(move || {
            crate::thumbnail::shell_image(&format!("shell:AppsFolder\\{id}"), size.clamp(16, 256), false, true)
        })
        .join()
        .map_err(|_| "No icon.".to_string())?
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---- Uninstall ------------------------------------------------------------------

/// One program from the Windows "Installed apps" list (the registry's Uninstall keys).
#[derive(Debug, Clone)]
struct Installed {
    name: String,
    uninstall: String,
    location: String,
    icon: String,
}

/// Store apps are opened as `<package family>!<app>`; that family is what gets removed.
fn store_family(id: &str) -> Option<&str> {
    let (family, _) = id.split_once('!')?;
    let ok = !family.is_empty()
        && !id.contains('\\')
        && family.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c));
    ok.then_some(family)
}

/// The folder a desktop app's id points into, e.g. `google\chrome\application`.
fn id_folder(id: &str) -> Option<String> {
    let lower = id.to_lowercase().replace('/', "\\");
    if !lower.ends_with(".exe") {
        return None;
    }
    // Drop a leading known-folder GUID ("{6D80...}\") or drive, keep the rest of the folder.
    let rest = match lower.find("}\\") {
        Some(i) => &lower[i + 2..],
        None => lower.split_once(":\\").map(|(_, r)| r).unwrap_or(&lower),
    };
    let folder = rest.rsplit_once('\\')?.0;
    (folder.len() >= 3).then(|| folder.to_string())
}

/// Pick the installed program that best matches an app from the Apps list.
fn best_match<'a>(name: &str, id: &str, list: &'a [Installed]) -> Option<&'a Installed> {
    let name = name.trim().to_lowercase();
    let folder = id_folder(id);
    list.iter()
        .filter_map(|e| {
            let dn = e.name.trim().to_lowercase();
            let mut score = 0;
            if dn == name {
                score = 100;
            } else if let Some(f) = &folder {
                let loc = e.location.to_lowercase();
                let icon = e.icon.to_lowercase();
                if (!loc.is_empty() && loc.trim_end_matches('\\').contains(f.as_str())) || icon.contains(f.as_str()) {
                    score = 90;
                }
            }
            if score == 0 && name.len() >= 4 && dn.len() >= 4 {
                if dn.starts_with(&name) || name.starts_with(&dn) {
                    score = 70;
                } else if dn.contains(&name) || name.contains(&dn) {
                    score = 50;
                }
            }
            (score > 0).then_some((score, e))
        })
        .max_by_key(|(s, _)| *s)
        .map(|(_, e)| e)
}

/// Split an UninstallString into the program and its arguments.
fn split_command(cmd: &str) -> (String, String) {
    let cmd = cmd.trim();
    if let Some(rest) = cmd.strip_prefix('"') {
        if let Some(end) = rest.find('"') {
            return (rest[..end].to_string(), rest[end + 1..].trim().to_string());
        }
    }
    let lower = cmd.to_lowercase();
    if let Some(i) = lower.find(".exe") {
        let cut = i + 4;
        return (cmd[..cut].to_string(), cmd[cut..].trim().to_string());
    }
    match cmd.split_once(' ') {
        Some((p, a)) => (p.to_string(), a.trim().to_string()),
        None => (cmd.to_string(), String::new()),
    }
}

#[cfg(windows)]
fn installed_programs() -> Vec<Installed> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY};
    use winreg::RegKey;
    const PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
    let mut out = Vec::new();
    for (hive, view) in [
        (HKEY_LOCAL_MACHINE, KEY_WOW64_64KEY),
        (HKEY_LOCAL_MACHINE, KEY_WOW64_32KEY),
        (HKEY_CURRENT_USER, 0),
    ] {
        let Ok(root) = RegKey::predef(hive).open_subkey_with_flags(PATH, KEY_READ | view) else {
            continue;
        };
        for sub in root.enum_keys().flatten() {
            let Ok(k) = root.open_subkey_with_flags(&sub, KEY_READ | view) else {
                continue;
            };
            let get = |v: &str| k.get_value::<String, _>(v).unwrap_or_default();
            let (name, uninstall) = (get("DisplayName"), get("UninstallString"));
            if name.is_empty() || uninstall.is_empty() {
                continue;
            }
            out.push(Installed {
                name,
                uninstall,
                location: get("InstallLocation"),
                icon: get("DisplayIcon"),
            });
        }
    }
    out
}

#[cfg(windows)]
fn shell_run(program: &str, args: &str) -> Result<(), String> {
    use windows::core::HSTRING;
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    // ShellExecute (not CreateProcess) so uninstallers that need admin rights get their UAC prompt.
    let r = unsafe {
        ShellExecuteW(
            None,
            &HSTRING::from("open"),
            &HSTRING::from(program),
            &HSTRING::from(args),
            None,
            SW_SHOWNORMAL,
        )
    };
    if r.0 as isize > 32 {
        Ok(())
    } else {
        Err(format!("Couldn't start the uninstaller ({program})."))
    }
}

/// What uninstalling an app will do, worked out before asking the user.
enum Plan {
    /// A Store app: removed directly by its package family.
    Store(String),
    /// A desktop program: its own uninstaller is started.
    Program(Installed),
    /// Not found: Windows' "Installed apps" page is opened instead.
    Settings,
}

#[cfg(windows)]
fn plan(id: &str, name: &str) -> Plan {
    if let Some(family) = store_family(id) {
        return Plan::Store(family.to_string());
    }
    match best_match(name, id, &installed_programs()) {
        Some(found) => Plan::Program(found.clone()),
        None => Plan::Settings,
    }
}

#[cfg(not(windows))]
fn plan(id: &str, _name: &str) -> Plan {
    match store_family(id) {
        Some(f) => Plan::Store(f.to_string()),
        None => Plan::Settings,
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UninstallPlan {
    /// "store", "program" or "settings".
    kind: &'static str,
    /// The name Windows lists it under (may differ from the Start menu name).
    target: String,
}

/// Describe what Uninstall will do for this app, for the confirmation popup.
#[tauri::command]
pub async fn uninstall_plan(id: String, name: String) -> Result<UninstallPlan, String> {
    tauri::async_runtime::spawn_blocking(move || match plan(&id, &name) {
        Plan::Store(_) => UninstallPlan {
            kind: "store",
            target: name,
        },
        Plan::Program(p) => UninstallPlan {
            kind: "program",
            target: p.name,
        },
        Plan::Settings => UninstallPlan {
            kind: "settings",
            target: name,
        },
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(windows)]
fn uninstall(id: &str, name: &str) -> Result<&'static str, String> {
    match plan(id, name) {
        Plan::Store(family) => {
            let script = format!(
                "$p = Get-AppxPackage -PackageFamilyName '{family}'; \
                 if (-not $p) {{ [Console]::Error.WriteLine('Windows does not let this app be uninstalled.'); exit 2 }}; \
                 $p | Remove-AppxPackage -ErrorAction Stop"
            );
            crate::fs_ops::run(Command::new("powershell.exe").args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                &script,
            ]))
            .map_err(|e| {
                if e.contains("0x80073CFA") || e.contains("part of Windows") {
                    "This app is part of Windows and can't be uninstalled.".to_string()
                } else {
                    e
                }
            })?;
            Ok("removed")
        }
        Plan::Program(found) => {
            let (mut program, mut args) = split_command(&found.uninstall);
            // Some MSI entries point at "modify" (/I); /X is the uninstall.
            if program.to_lowercase().ends_with("msiexec.exe") || program.eq_ignore_ascii_case("msiexec") {
                args = args.replacen("/I", "/X", 1).replacen("/i", "/X", 1);
                program = "msiexec.exe".into();
            }
            shell_run(&program, &args)?;
            Ok("started")
        }
        Plan::Settings => {
            shell_run("ms-settings:appsfeatures", "")?;
            Ok("settings")
        }
    }
}

#[cfg(not(windows))]
fn uninstall(_id: &str, _name: &str) -> Result<&'static str, String> {
    Err("Uninstalling is only available on Windows.".into())
}

/// Uninstall an app. Returns "removed" (Store app, gone now), "started" (the program's
/// own uninstaller is open) or "settings" (Windows' Installed apps page was opened).
#[tauri::command]
pub async fn uninstall_app(id: String, name: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || uninstall(&id, &name).map(str::to_string))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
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
}
