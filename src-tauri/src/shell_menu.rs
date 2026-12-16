//! The real Windows right-click menu for a file or folder, as Explorer builds it
//! from installed shell extensions (OneDrive, 7-Zip, Send to, ...).
//!
//! `shell_menu_items` lists its entries so the app can show a OneDrive submenu in
//! its own menu; `shell_menu_invoke` runs one of them by its label path; and
//! `shell_menu_show` pops up the whole native menu ("Show more options").
//! These run on the main thread (sync commands), which is where shell COM objects live.

use serde::Serialize;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ShellItem {
    pub label: String,
    pub children: Vec<ShellItem>,
}

#[cfg(windows)]
mod imp {
    use super::ShellItem;
    use windows::core::{Interface, HSTRING, PCSTR, PWSTR};
    use windows::Win32::Foundation::{HWND, LPARAM, POINT, WPARAM};
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{
        BHID_SFUIObject, IContextMenu, IContextMenu2, IShellItem, SHCreateItemFromParsingName, CMF_NORMAL,
        CMINVOKECOMMANDINFO,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CreatePopupMenu, DestroyMenu, GetCursorPos, GetMenuItemCount, GetMenuItemInfoW, TrackPopupMenuEx, HMENU,
        MENUITEMINFOW, MFT_SEPARATOR, MIIM_FTYPE, MIIM_ID, MIIM_STRING, MIIM_SUBMENU, SW_SHOWNORMAL, TPM_RETURNCMD,
        TPM_RIGHTBUTTON, WM_INITMENUPOPUP,
    };

    const FIRST_ID: u32 = 1;

    struct Menu {
        cm: IContextMenu,
        menu: HMENU,
    }

    impl Drop for Menu {
        fn drop(&mut self) {
            unsafe {
                let _ = DestroyMenu(self.menu);
            }
        }
    }

    fn build(path: &str) -> Result<Menu, String> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(path), None).map_err(|e| e.message())?;
            let cm: IContextMenu = item.BindToHandler(None, &BHID_SFUIObject).map_err(|e| e.message())?;
            let menu = CreatePopupMenu().map_err(|e| e.message())?;
            let m = Menu { cm, menu };
            m.cm.QueryContextMenu(m.menu, 0, FIRST_ID, 0x7FFF, CMF_NORMAL)
                .ok()
                .map_err(|e| e.message())?;
            Ok(m)
        }
    }

    /// Some extensions fill their submenus only when they are about to open.
    fn init_submenu(m: &Menu, sub: HMENU, index: u32) {
        if let Ok(cm2) = m.cm.cast::<IContextMenu2>() {
            unsafe {
                let _ = cm2.HandleMenuMsg(WM_INITMENUPOPUP, WPARAM(sub.0 as usize), LPARAM(index as isize));
            }
        }
    }

    struct Raw {
        label: String,
        id: u32,
        sub: Option<HMENU>,
    }

    fn items_of(menu: HMENU) -> Vec<Raw> {
        let mut out = vec![];
        let count = unsafe { GetMenuItemCount(Some(menu)) };
        for i in 0..count.max(0) as u32 {
            let mut buf = [0u16; 512];
            let mut info = MENUITEMINFOW {
                cbSize: std::mem::size_of::<MENUITEMINFOW>() as u32,
                fMask: MIIM_STRING | MIIM_SUBMENU | MIIM_ID | MIIM_FTYPE,
                dwTypeData: PWSTR(buf.as_mut_ptr()),
                cch: buf.len() as u32,
                ..Default::default()
            };
            if unsafe { GetMenuItemInfoW(menu, i, true, &mut info) }.is_err() {
                continue;
            }
            if info.fType.0 & MFT_SEPARATOR.0 != 0 {
                continue;
            }
            let len = info.cch as usize;
            let label = String::from_utf16_lossy(&buf[..len.min(buf.len())]).replace('&', "");
            if label.trim().is_empty() {
                continue;
            }
            let sub = if info.hSubMenu.is_invalid() {
                None
            } else {
                Some(info.hSubMenu)
            };
            out.push(Raw {
                label,
                id: info.wID,
                sub,
            });
        }
        out
    }

    fn tree(m: &Menu, menu: HMENU, depth: u32) -> Vec<ShellItem> {
        items_of(menu)
            .into_iter()
            .enumerate()
            .map(|(i, r)| {
                let children = match r.sub {
                    Some(sub) if depth < 3 => {
                        init_submenu(m, sub, i as u32);
                        tree(m, sub, depth + 1)
                    }
                    _ => vec![],
                };
                ShellItem {
                    label: r.label,
                    children,
                }
            })
            .collect()
    }

    fn find_id(m: &Menu, menu: HMENU, labels: &[String]) -> Option<u32> {
        let (first, rest) = labels.split_first()?;
        for (i, r) in items_of(menu).into_iter().enumerate() {
            if &r.label != first {
                continue;
            }
            if rest.is_empty() {
                return r.sub.is_none().then_some(r.id);
            }
            if let Some(sub) = r.sub {
                init_submenu(m, sub, i as u32);
                return find_id(m, sub, rest);
            }
        }
        None
    }

    fn invoke(m: &Menu, id: u32, hwnd: HWND) -> Result<(), String> {
        let info = CMINVOKECOMMANDINFO {
            cbSize: std::mem::size_of::<CMINVOKECOMMANDINFO>() as u32,
            hwnd,
            lpVerb: PCSTR((id - FIRST_ID) as usize as *const u8),
            nShow: SW_SHOWNORMAL.0,
            ..Default::default()
        };
        unsafe { m.cm.InvokeCommand(&info) }.map_err(|e| e.message())
    }

    pub fn items(path: &str) -> Result<Vec<ShellItem>, String> {
        let m = build(path)?;
        Ok(tree(&m, m.menu, 0))
    }

    pub fn invoke_label(path: &str, labels: &[String], hwnd: isize) -> Result<(), String> {
        let m = build(path)?;
        let id = find_id(&m, m.menu, labels).ok_or("That menu option isn't available for this item.")?;
        invoke(&m, id, HWND(hwnd as *mut _))
    }

    pub fn show(path: &str, hwnd: isize) -> Result<(), String> {
        let m = build(path)?;
        // Fill lazy submenus (Send to, OneDrive, ...) before the menu opens.
        for (i, r) in items_of(m.menu).into_iter().enumerate() {
            if let Some(sub) = r.sub {
                init_submenu(&m, sub, i as u32);
            }
        }
        let mut pt = POINT::default();
        unsafe {
            let _ = GetCursorPos(&mut pt);
        }
        let hwnd = HWND(hwnd as *mut _);
        let cmd = unsafe { TrackPopupMenuEx(m.menu, (TPM_RETURNCMD | TPM_RIGHTBUTTON).0, pt.x, pt.y, hwnd, None) };
        if cmd.0 > 0 {
            invoke(&m, cmd.0 as u32, hwnd)?;
        }
        Ok(())
    }
}

#[cfg(windows)]
fn hwnd_of(window: &tauri::WebviewWindow) -> isize {
    window.hwnd().map(|h| h.0 as isize).unwrap_or(0)
}

/// The Windows menu's entries for `path`, as a tree of labels.
#[tauri::command]
pub fn shell_menu_items(path: String) -> Result<Vec<ShellItem>, String> {
    #[cfg(windows)]
    {
        imp::items(&path)
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        Ok(vec![])
    }
}

/// Run the Windows menu entry found by following `labels` (e.g. ["OneDrive", "View online"]).
#[tauri::command]
pub fn shell_menu_invoke(window: tauri::WebviewWindow, path: String, labels: Vec<String>) -> Result<(), String> {
    #[cfg(windows)]
    {
        imp::invoke_label(&path, &labels, hwnd_of(&window))
    }
    #[cfg(not(windows))]
    {
        let _ = (window, path, labels);
        Err("Only available on Windows.".into())
    }
}

/// Show the full Windows right-click menu at the mouse pointer.
#[tauri::command]
pub fn shell_menu_show(window: tauri::WebviewWindow, path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        imp::show(&path, hwnd_of(&window))
    }
    #[cfg(not(windows))]
    {
        let _ = (window, path);
        Err("Only available on Windows.".into())
    }
}
