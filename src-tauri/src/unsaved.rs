//! Unsaved changes in editor tabs (#4, decision 0014). A window with unsaved text does not close,
//! and the app does not quit, until the user answers the save question in that window.
//! Each window tells us when it has unsaved text (`set_unsaved`). Closing it, or Quit in the tray,
//! then sends it "close-asked" ("close" or "quit"), and it answers with `close_answered`.

use std::collections::BTreeSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Default)]
pub struct Unsaved {
    /// Labels of the windows that have unsaved text.
    windows: Mutex<BTreeSet<String>>,
    /// Quit in the tray is waiting for the windows' answers.
    quitting: AtomicBool,
}

impl Unsaved {
    fn set(&self, label: &str, unsaved: bool) {
        let mut w = self.windows.lock().unwrap_or_else(|e| e.into_inner());
        if unsaved {
            w.insert(label.to_owned());
        } else {
            w.remove(label);
        }
    }

    fn has(&self, label: &str) -> bool {
        self.windows.lock().unwrap_or_else(|e| e.into_inner()).contains(label)
    }

    /// The window to ask next; the main window first.
    fn next(&self) -> Option<String> {
        let w = self.windows.lock().unwrap_or_else(|e| e.into_inner());
        w.get("main").or_else(|| w.iter().next()).cloned()
    }
}

/// A window says whether it has unsaved text now.
#[tauri::command]
pub fn set_unsaved(window: tauri::Window, state: tauri::State<Unsaved>, unsaved: bool) {
    state.set(window.label(), unsaved);
}

/// Show a window and ask it about its unsaved text.
fn ask(app: &AppHandle, label: &str, why: &str) {
    if let Some(win) = app.get_webview_window(label) {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
    let _ = app.emit_to(label, "close-asked", why);
}

/// For the window's close button: true when the close must wait for the user's answer.
pub fn hold_close(win: &tauri::Window) -> bool {
    let app = win.app_handle();
    if !app.state::<Unsaved>().has(win.label()) {
        return false;
    }
    ask(app, win.label(), "close");
    true
}

/// Quit in the tray: quit now, or ask the next window with unsaved text first.
pub fn request_quit(app: &AppHandle) {
    let state = app.state::<Unsaved>();
    match state.next() {
        None => app.exit(0),
        Some(label) => {
            state.quitting.store(true, Ordering::SeqCst);
            ask(app, &label, "quit");
        }
    }
}

/// The window's answer: `proceed` is false when the user chose Cancel.
#[tauri::command]
pub fn close_answered(window: tauri::Window, app: AppHandle, state: tauri::State<Unsaved>, proceed: bool) {
    if !proceed {
        state.quitting.store(false, Ordering::SeqCst);
        return;
    }
    state.set(window.label(), false);
    if state.quitting.load(Ordering::SeqCst) {
        request_quit(&app);
    } else {
        // destroy, not close: close would ask again.
        let _ = window.destroy();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_the_main_window_first_then_the_others() {
        let u = Unsaved::default();
        assert_eq!(u.next(), None);
        u.set("win-2", true);
        u.set("main", true);
        assert_eq!(u.next().as_deref(), Some("main"));
        u.set("main", false);
        assert_eq!(u.next().as_deref(), Some("win-2"));
        assert!(u.has("win-2") && !u.has("main"));
        u.set("win-2", false);
        assert_eq!(u.next(), None);
    }
}
