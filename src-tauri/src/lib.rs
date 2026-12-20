mod apps;
mod background;
#[cfg(test)]
mod data_safety_tests;
mod delete;
mod editor;
mod feedback;
mod fs_commands;
mod fs_ops;
mod hotkey;
mod perf;
mod places;
mod search;
mod shell_menu;
mod terminal;
mod thumbnail;
mod tutorial;
mod unsaved;
mod updates;
mod watch;

use tauri::Manager;

/// Part of the screen the window takes when the app starts (width and height).
const START_SIZE: f64 = 0.6;

/// Size the window to 60% of its screen (without the taskbar), centered, then show it
/// (unless `show` is false). The window starts hidden (tauri.conf.json) so it doesn't jump.
pub(crate) fn size_to_screen(win: &tauri::WebviewWindow, show: bool) {
    let monitor = win
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| win.primary_monitor().ok().flatten());
    if let Some(m) = monitor {
        let area = m.work_area();
        let w = (area.size.width as f64 * START_SIZE) as u32;
        let h = (area.size.height as f64 * START_SIZE) as u32;
        let x = area.position.x + ((area.size.width - w) / 2) as i32;
        let y = area.position.y + ((area.size.height - h) / 2) as i32;
        let _ = win.set_size(tauri::PhysicalSize::new(w, h));
        let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
    }
    if show {
        let _ = win.show();
    }
}

pub fn run() {
    // The search helper and its installer run without a window.
    if search::run_cli() {
        return;
    }
    hotkey::on_start();
    tauri::Builder::default()
        // Must be the first plugin: a second start hands its folder to this one and exits.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            background::second_start(app, args)
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(terminal::Terminals::default())
        .manage(watch::Watches::default())
        .manage(updates::Updates::default())
        .manage(editor::OpenedFiles::default())
        .manage(unsaved::Unsaved::default())
        .setup(|app| {
            if updates::take_show_marker(app.handle()) {
                background::show_after_update();
            }
            if let Some(win) = app.get_webview_window("main") {
                // Started at Windows sign-in ("Keep ready in the background"): stay hidden.
                size_to_screen(&win, !background::started_hidden());
            }
            watch::watch_drives(app.handle().clone());
            // Off the main thread: a few file deletes must not delay the first window.
            #[cfg(windows)]
            std::thread::spawn(search::helper::remove_old_user_files);
            Ok(())
        })
        .on_window_event(|win, event| {
            // "Keep ready in the background": closing the main window only hides it.
            // A window with unsaved text in an editor tab waits for the save question (#4).
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if win.label() == "main" && background::keep_ready() {
                    api.prevent_close();
                    let _ = win.hide();
                } else if unsaved::hold_close(win) {
                    api.prevent_close();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            fs_commands::list_dir,
            places::sidebar_sources,
            places::set_drive_label,
            feedback::app_info,
            feedback::open_feedback,
            fs_commands::quick_access,
            fs_commands::file_info,
            fs_commands::read_text_preview,
            editor::read_text_file,
            editor::save_text_file,
            unsaved::set_unsaved,
            unsaved::close_answered,
            fs_commands::create_folder,
            fs_commands::rename_path,
            fs_commands::delete_to_trash,
            delete::delete_permanently,
            tutorial::tutorial_folder,
            apps::list_apps,
            apps::launch_app,
            apps::app_icon,
            apps::uninstall_app,
            apps::uninstall_plan,
            fs_ops::paste_items,
            fs_ops::create_file,
            fs_ops::compress_to_zip,
            fs_ops::set_keep_on_device,
            fs_ops::open_with,
            fs_ops::show_properties,
            fs_ops::open_new_window,
            fs_ops::initial_path,
            fs_ops::open_windows_terminal,
            shell_menu::shell_menu_items,
            shell_menu::shell_menu_invoke,
            shell_menu::shell_menu_show,
            thumbnail::shell_thumbnail,
            thumbnail::shell_icon,
            hotkey::hotkey_status,
            hotkey::set_hotkey,
            search::search_start,
            search::search_cancel,
            search::instant::instant_search_status,
            search::instant::enable_instant_search,
            search::instant::disable_instant_search,
            terminal::list_shells,
            terminal::term_spawn,
            terminal::term_write,
            terminal::term_resize,
            terminal::term_kill,
            terminal::term_stop_children,
            watch::watch_folders,
            perf::startup_done,
            perf::shown_done,
            perf::memory_use,
            background::set_keep_ready,
            terminal::term_count,
            updates::update_check,
            updates::update_install,
            updates::update_cancel,
            updates::open_release_notes,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Column Explorer");
}
