# Architecture

How the parts of Column Explorer fit together. For file-level detail, see the code maps:
`src/CLAUDE.md` (UI) and `src-tauri/CLAUDE.md` (Rust).

## Parts

| Part | Technology | Job |
|---|---|---|
| Window and UI | React 19 + TypeScript in WebView2 (Edge engine) | Everything the user sees |
| Native layer | Rust, Tauri 2, `windows` crate | Disk, shell, terminals, search, Windows APIs |
| Search helper | Same `.exe` with a command-line flag, run as an elevated scheduled task | Reads the NTFS master file table for instant name search |
| Installer | NSIS (Tauri bundler), per-user install | Installs to the user's profile; no admin rights needed |

The UI calls Rust through Tauri commands (`invoke`). All calls go through `src/lib/api.ts`.
Rust sends events back for changes: `dir-changed`, `drives-changed`, terminal output.
Before a window with unsaved editor text closes, or the app quits, Rust sends `close-asked` to that window (`src-tauri/src/unsaved.rs`).

## Threads

- Tauri commands that touch the disk, the shell or the network run off the window's main thread.
- Each drive is asked for its details on its own thread, with a 1.5 s limit.
- Content search walks run at background priority.
- Folder watching uses one non-recursive watcher per open folder. Bursts of changes are merged.

## Data the app stores

| Where | What |
|---|---|
| WebView `localStorage` | Settings and state: `theme`, `view`, `showHidden`, `showPreview`, `sidebarWidth`, `textSize`, `iconSize`, `pinned`, `folderSorts`, `sort`, `profiles`, `restoreSession`, `shellIntegration`, `keepReady`, `openTextInTab`, `galleryThumb`, `previewContents`, `searchKind`, `searchOnly`, `searchTypes`, `searchContents`, `session` and `sessionOwner` (open tabs), updates (`updateChecks`, `updateLastCheck`, `updateSkipped`, `updateNotes`, `lastRunVersion`), and caches (`cache.places`, `cache.shells`, `cache.sources`) |
| `%LOCALAPPDATA%\Column Explorer\index\` | Search index files of the app (drive cache). Written without admin rights. |
| `C:\Program Files\Column Explorer\Search helper\` | Only when instant search is on: the helper exe, its index (`index\`), the path of the app that installed it, and an install error if any. Only admins can change this folder. |
| `%LOCALAPPDATA%\Column Explorer\Tutorial Playground\` | Sample files for the tutorial |
| `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, value `Column Explorer` | Only when "Keep ready in the background" is on. The uninstaller removes it. |
| Scheduled task `Column Explorer Search` | Only when instant search is turned on. Turning it off, or uninstalling the app, removes the task. |

The app identifier is `com.giuliano.column-explorer`. Changing it would move the WebView data, so users would lose their settings.

## Network

The app sends no data anywhere and has no tracking. It reads network drives only when the user opens them.
The update check asks GitHub Releases for `latest.json`, at most once a day (`src-tauri/src/updates.rs`, decision 0012).
It downloads the installer only when the user selects Install. Releases are built from tags (decision 0011).

## Security model

- Content Security Policy in `tauri.conf.json`: scripts only from the app; pictures and media from the app, files and `data:`; connections only to Tauri IPC.
- Permissions for the UI (`src-tauri/capabilities/default.json`): events, open a path, reveal in Explorer. Nothing else from Tauri.
- The UI can open any path and read any file through the asset protocol. A file explorer needs both.
- Reasons and the test results: `docs/decisions/0005-csp-and-permissions.md`.
- Updates: only Rust talks to GitHub. An update runs only if its signature matches the public key in `tauri.conf.json` (decision 0012).
- The search helper runs elevated. It talks to the app over a named pipe and only answers search, status and quit requests. Only the user's account, SYSTEM and admins can open the pipe.
- Elevated code uses only folders that admins alone can change, and paths the user cannot redirect. See `docs/decisions/0006-elevated-search-helper.md`.

## Performance budgets

Measured on the owner's PC with a release build. A change that goes over a budget needs a reason in its pull request.

| Measure | Now (0.4.0) | Budget |
|---|---|---|
| Normal start, launch to first folder drawn | about 0.78 s | 1.0 s |
| Open while kept ready in the background | about 0.03 s | 0.1 s |
| Main JavaScript loaded at start | 348 KB | 400 KB |
| List `C:\Windows\System32` | about 10 ms | 50 ms |
| Installer size | about 5.3 MB | 8 MB |

Set the environment variable `COLUMN_EXPLORER_PERF_LOG` to a file path to log start-up timings.
