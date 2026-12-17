//! "Ctrl+Alt+E opens Column Explorer": a keyboard shortcut set on the app's own Start
//! menu shortcut. Windows itself watches Start menu shortcut keys, so nothing extra
//! runs in the background, no admin rights are needed, and Windows+E is left alone.
//! The installer asks about this once (see windows/hooks.nsh); the View menu switches it.

#[cfg(windows)]
mod imp {
    use std::path::{Path, PathBuf};
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    const PREFS: &str = r"Software\Column Explorer";
    /// Ctrl+Alt+E as a shortcut hotkey: low byte = key, high byte = HOTKEYF_CONTROL | HOTKEYF_ALT.
    const HOTKEY: u16 = (0x02 | 0x04) << 8 | 0x45;
    /// The earlier Windows+E override (it doesn't work on current Windows 11): removed on start.
    const OLD_WIN_E: &str = r"Software\Classes\CLSID\{52205fd8-5dfb-447d-801a-d0b52f2e83e1}";

    fn prefs() -> Option<RegKey> {
        RegKey::predef(HKEY_CURRENT_USER)
            .create_subkey(PREFS)
            .ok()
            .map(|(k, _)| k)
    }

    pub fn wanted() -> bool {
        prefs()
            .and_then(|k| k.get_value::<u32, _>("Hotkey").ok())
            .is_some_and(|v| v == 1)
    }

    /// Start menu shortcuts (.lnk) under the user's Programs folder, two levels deep.
    fn start_menu_links() -> Vec<PathBuf> {
        let Some(appdata) = std::env::var_os("APPDATA") else {
            return vec![];
        };
        let root = PathBuf::from(appdata).join(r"Microsoft\Windows\Start Menu\Programs");
        let mut out = Vec::new();
        let mut dirs = vec![(root, 0)];
        while let Some((dir, depth)) = dirs.pop() {
            for e in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
                let p = e.path();
                if p.is_dir() && depth < 2 {
                    dirs.push((p, depth + 1));
                } else if p.extension().is_some_and(|x| x.eq_ignore_ascii_case("lnk")) {
                    out.push(p);
                }
            }
        }
        out
    }

    /// Set (or clear) the hotkey on every Start menu shortcut that opens this exe.
    /// Returns how many shortcuts were found.
    fn apply(on: bool) -> Result<usize, String> {
        use windows::core::{Interface, HSTRING};
        use windows::Win32::System::Com::{
            CoCreateInstance, CoInitializeEx, CoUninitialize, IPersistFile, CLSCTX_INPROC_SERVER,
            COINIT_APARTMENTTHREADED, STGM_READWRITE,
        };
        use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};
        let me = std::env::current_exe().map_err(|e| e.to_string())?;
        let same = |a: &Path| a.to_string_lossy().eq_ignore_ascii_case(&me.to_string_lossy());
        let links = start_menu_links();
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let mut found = 0;
            for link in links {
                let result = (|| -> windows::core::Result<bool> {
                    let sl: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
                    let file: IPersistFile = sl.cast()?;
                    file.Load(&HSTRING::from(link.as_os_str()), STGM_READWRITE)?;
                    let mut buf = [0u16; 1024];
                    sl.GetPath(&mut buf, std::ptr::null_mut(), 0)?;
                    let len = buf.iter().position(|&c| c == 0).unwrap_or(0);
                    if !same(Path::new(&String::from_utf16_lossy(&buf[..len]))) {
                        return Ok(false);
                    }
                    let want = if on { HOTKEY } else { 0 };
                    if sl.GetHotkey()? != want {
                        sl.SetHotkey(want)?;
                        file.Save(None, true)?;
                    }
                    Ok(true)
                })();
                if let Ok(true) = result {
                    found += 1;
                }
            }
            CoUninitialize();
            Ok(found)
        }
    }

    pub fn set(on: bool) -> Result<(), String> {
        let found = apply(on)?;
        if found == 0 && on {
            return Err(
                "The shortcut needs the installed app: install Column Explorer, then switch this on from there.".into(),
            );
        }
        if let Some(k) = prefs() {
            let _ = k.set_value("Hotkey", &(on as u32));
        }
        Ok(())
    }

    /// On a normal start: remove the old Windows+E override if it's ours, and put the
    /// hotkey back on the shortcut if an update recreated it without one.
    pub fn on_start() {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let cmd = hkcu
            .open_subkey(format!(r"{OLD_WIN_E}\shell\opennewwindow\command"))
            .and_then(|k| k.get_value::<String, _>(""))
            .unwrap_or_default()
            .to_lowercase();
        if cmd.contains("column-explorer") || cmd.contains("column explorer") {
            let _ = hkcu.delete_subkey_all(format!(r"{OLD_WIN_E}\shell\opennewwindow"));
            let _ = hkcu.delete_subkey(format!(r"{OLD_WIN_E}\shell"));
            let _ = hkcu.delete_subkey(OLD_WIN_E);
        }
        if let Some(k) = prefs() {
            let _ = k.delete_value("WinE");
        }
        if wanted() {
            let _ = apply(true);
        }
    }
}

#[tauri::command]
pub fn hotkey_status() -> bool {
    #[cfg(windows)]
    {
        imp::wanted()
    }
    #[cfg(not(windows))]
    {
        false
    }
}

#[tauri::command]
pub async fn set_hotkey(enabled: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || imp::set(enabled))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = enabled;
        Err("This only works on Windows.".into())
    }
}

/// Tidy-up work on a normal start, off the main thread.
pub fn on_start() {
    #[cfg(windows)]
    std::thread::spawn(imp::on_start);
}
