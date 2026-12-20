# Rust side (Tauri 2): code map

## Commands (run in `src-tauri/`)

- Tests: `cargo test`
- One module's tests: `cargo test --lib search::index`
- A large module keeps its tests in a separate file: `apps.rs` → `apps/tests.rs`.
- Tests marked `#[ignore]` use the Recycle Bin. Only CI runs them (`-- --include-ignored`). Do not run them on your PC.
- Lint: `cargo clippy --all-targets -- -D warnings`
- Format: `cargo fmt`

## Where things are

| Module | Purpose | Tauri commands |
|---|---|---|
| `lib.rs` | App start, window size, command list | — |
| `fs_commands.rs` | List folders, file info, text preview, new folder, rename, Recycle Bin | `list_dir`, `quick_access`, `file_info`, `read_text_preview`, `create_folder`, `rename_path`, `delete_to_trash` |
| `delete.rs` | Permanent delete (Shift+Delete); never follows folder links | `delete_permanently` |
| `editor.rs` | Editor tab: open and save text files, change check, files opened this session (decision 0014) | `read_text_file`, `save_text_file` |
| `editor/text.rs` | Encodings and line endings: bytes to text and back | — |
| `unsaved.rs` | Windows with unsaved editor text: close and Quit wait for the save question | `set_unsaved`, `close_answered` |
| `fs_ops.rs` | Paste, new file, zip, Open with, Properties, new window | `paste_items`, `create_file`, `compress_to_zip`, `set_keep_on_device`, `open_with`, `show_properties`, `open_new_window`, `initial_path`, `open_windows_terminal` |
| `places.rs` | Sidebar places (cloud folders by path or known folder), drives (name, size), Linux distros | `sidebar_sources`, `set_drive_label` |
| `places/network.rs` | Network drive names and their shared folder, from this PC only (never the server) | — |
| `watch.rs` | Folder and drive change notices | `watch_folders` |
| `shell_menu.rs` | Windows' own right-click menu | `shell_menu_items`, `shell_menu_invoke`, `shell_menu_show` |
| `thumbnail.rs` | Shell icons and thumbnails | `shell_icon`, `shell_thumbnail` |
| `terminal.rs` | Terminals (ConPTY), prompt hook | `list_shells`, `term_spawn`, `term_write`, `term_resize`, `term_kill`, `term_stop_children`, `term_count` |
| `apps.rs` | Apps view: list, start, uninstall | `list_apps`, `launch_app`, `app_icon`, `uninstall_plan`, `uninstall_app` |
| `background.rs` | Keep ready in the background, tray, single instance | `set_keep_ready` |
| `hotkey.rs` | Global shortcut (Ctrl+Alt+E) | `hotkey_status`, `set_hotkey` |
| `perf.rs` | Start-up timings, memory use | `startup_done`, `shown_done`, `memory_use` |
| `feedback.rs` | App and Windows versions; opens the GitHub feedback pages (fixed addresses only) | `app_info`, `open_feedback` |
| `tutorial.rs` | Tutorial playground folder | `tutorial_folder` |
| `updates.rs` | Update check, signed download and install (decision 0012); release notes page (fixed address) | `update_check`, `update_install`, `update_cancel`, `open_release_notes` |
| `win_e.rs` | Not used and not compiled. Delete it in a cleanup pull request. | — |
| `data_safety_tests.rs` | Tests only: paste, move, rename, new folder; shared test helpers | — |
| `data_safety_tests/delete.rs` | Tests only: practice folder, Recycle Bin, permanent delete | — |
| `data_safety_tests/editor.rs` | Tests only: editor encodings, line endings, save checks | — |

## Search (`src/search/`)

| Module | Purpose |
|---|---|
| `mod.rs` | Search commands, engine choice: `search_start`, `search_cancel` |
| `instant.rs` | Instant search on and off, helper command lines: `instant_search_status`, `enable_instant_search`, `disable_instant_search` |
| `drives.rs` | Drive kinds (which engine), list of drives, index folder |
| `matcher.rs` | `Query`: words, quoted phrases, file types |
| `index.rs` | Name index in memory, save and load |
| `ntfs.rs` | Reads the NTFS master file table (instant search) |
| `helper/mod.rs` | Elevated helper, app side: status, turn on and off, pipe requests, `VERSION` |
| `helper/install.rs` | Install and uninstall (runs elevated), paths the helper trusts |
| `helper/service.rs` | The helper itself: indexes NTFS drives, follows changes, answers the pipe |
| `crawl.rs` | Drive cache for drives without the helper |
| `walk.rs` | Folder walk, content search, skips build and cache folders |
| `wsearch.rs` | Windows Search index (OLE DB) |
| `docs.rs` | Text from Word, Excel, PowerPoint and PDF |

## Rules

- Register each new command in `lib.rs` and add it to `src/lib/api.ts`.
- A new Tauri or plugin API call from the UI needs its permission in `capabilities/default.json`. See decision 0005.
- Check every name a user types with `fs_commands::check_name`.
- Slow work (disk, network, shell) runs off the main thread.
- Network drives can hang. Never ask an offline share for data while the sidebar waits.
- A copy never follows a link. Use `fs_ops::copy_tree`: it copies junctions and symbolic links as links.
- A permanent delete never follows a link. Use `delete::delete_one`: it removes the link, not its target.
- Save editor text only through `editor::save`. It replaces the file in one step and stops if another program changed it.
- Quit only through `unsaved::request_quit`. Do not call `app.exit` directly: unsaved editor text would be lost.
- To compare two folders, resolve them first (`fs::canonicalize`). Do not compare path text.
- Each `unsafe` block gets a `// SAFETY:` comment.
- If you change the helper's pipe protocol or where it keeps files, increase `VERSION` in `helper/mod.rs`.
- Elevated code (`--install-search-helper`, `--search-helper`) must not read or write paths the user can change: no `%LOCALAPPDATA%`, `%TEMP%` or environment variables. Start system programs with `system_exe`. See decision 0006.
- After an icon change, run `touch build.rs` and `cargo clean --release -p column-explorer` before a release build.
