//! "Keep ready in the background" (Settings, off by default):
//! - the app starts hidden when you sign in to Windows (a value under HKCU\...\Run),
//! - a tray icon (Open, Quit),
//! - closing the main window hides it instead of quitting, so it opens again at once.
//!
//! Whatever the setting, only one copy of the app runs: starting it again (Start menu,
//! Ctrl+Alt+E, "Open in Column Explorer") shows the running window, and a folder passed
//! on the command line opens there as a new tab.

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const RUN_VALUE: &str = "Column Explorer";
const TRAY_ID: &str = "main-tray";

static KEEP_READY: AtomicBool = AtomicBool::new(false);
static NEXT_WINDOW: AtomicU32 = AtomicU32::new(1);

static SHOWN_AFTER_UPDATE: AtomicBool = AtomicBool::new(false);

/// The app was started with --background (at Windows sign-in): the window stays hidden.
/// Not at the first start after an update: see `updates::take_show_marker`.
pub fn started_hidden() -> bool {
    !SHOWN_AFTER_UPDATE.load(Ordering::Relaxed) && std::env::args().skip(1).any(|a| a == "--background")
}

/// Show the window at this start, whatever the arguments say.
pub fn show_after_update() {
    SHOWN_AFTER_UPDATE.store(true, Ordering::Relaxed);
}

/// A folder given on the command line (not an option such as --background).
pub fn path_arg(args: &[String]) -> Option<String> {
    args.iter()
        .skip(1)
        .find(|a| !a.starts_with("--") && std::path::Path::new(a.as_str()).exists())
        .cloned()
}

/// Closing the main window should hide it (the setting is on).
pub fn keep_ready() -> bool {
    KEEP_READY.load(Ordering::Relaxed)
}

/// Turn the setting on or off: the sign-in entry and the tray icon. The page calls this
/// at start with the saved choice too, which also fixes the entry if the app moved.
#[tauri::command]
pub fn set_keep_ready(app: AppHandle, on: bool) -> Result<(), String> {
    KEEP_READY.store(on, Ordering::Relaxed);
    set_run_entry(on)?;
    if on {
        if app.tray_by_id(TRAY_ID).is_none() {
            build_tray(&app).map_err(|e| e.to_string())?;
        }
    } else {
        let _ = app.remove_tray_by_id(TRAY_ID);
    }
    Ok(())
}

#[cfg(windows)]
fn set_run_entry(on: bool) -> Result<(), String> {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE};
    use winreg::RegKey;
    let key = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags(RUN_KEY, KEY_SET_VALUE)
        .map_err(|e| format!("Couldn't change the Windows start-up list: {e}"))?;
    if on {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        key.set_value(RUN_VALUE, &format!("\"{}\" --background", exe.display()))
            .map_err(|e| format!("Couldn't add the app to Windows start-up: {e}"))
    } else {
        match key.delete_value(RUN_VALUE) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(format!("Couldn't remove the app from Windows start-up: {e}")),
        }
    }
}

#[cfg(not(windows))]
fn set_run_entry(_on: bool) -> Result<(), String> {
    Ok(())
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    let open = MenuItem::with_id(app, "open", "Open Column Explorer", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &sep, &quit])?;
    let mut tray = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Column Explorer (ready in the background)")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            // Waits for the save question in any window with unsaved text (#4).
            "quit" => crate::unsaved::request_quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

/// Show the main window (from hiding, minimised or behind others), or a new window if it
/// was closed. Times the opening for Settings.
pub fn show_main(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        if let Some(w) = app.webview_windows().values().next() {
            let _ = w.unminimize();
            let _ = w.set_focus();
        } else {
            let _ = new_window(app, None);
        }
        return;
    };
    let hidden = !win.is_visible().unwrap_or(true);
    if hidden {
        crate::perf::mark_show_requested();
    }
    let _ = win.show();
    let _ = win.unminimize();
    let _ = win.set_focus();
    if hidden {
        let _ = win.emit_to("main", "app-shown", ());
    }
}

/// Another start of the app (Start menu, Ctrl+Alt+E, "Open in Column Explorer").
pub fn second_start(app: &AppHandle, args: Vec<String>) {
    match path_arg(&args) {
        Some(path) => match app.get_webview_window("main") {
            Some(_) => {
                show_main(app);
                let _ = app.emit_to("main", "open-path", path);
            }
            None => {
                let _ = new_window(app, Some(&path));
            }
        },
        None if args.iter().any(|a| a == "--background") => {}
        None => show_main(app),
    }
}

/// Percent-encode for a URL query value.
fn encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// Another window in this same app ("Open in new window"), starting at `path`.
pub fn new_window(app: &AppHandle, path: Option<&str>) -> Result<(), String> {
    let n = NEXT_WINDOW.fetch_add(1, Ordering::Relaxed);
    let url = match path {
        Some(p) => format!("index.html?path={}", encode(p)),
        None => "index.html".to_string(),
    };
    let win = WebviewWindowBuilder::new(app, format!("win-{n}"), WebviewUrl::App(url.into()))
        .title("Column Explorer")
        .inner_size(1200.0, 760.0)
        .min_inner_size(700.0, 400.0)
        .transparent(true)
        .disable_drag_drop_handler()
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;
    crate::size_to_screen(&win, false);
    // A little down and right of the window before it, so it's clearly a new one.
    if let Ok(pos) = win.outer_position() {
        let step = 32 * (n % 6) as i32;
        let _ = win.set_position(tauri::PhysicalPosition::new(pos.x + step, pos.y + step));
    }
    let _ = win.show();
    let _ = win.set_focus();
    Ok(())
}
