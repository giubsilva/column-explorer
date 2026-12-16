# Column Explorer: changes, updates and versions

The newest version is at the top. Installers are kept in `installer\`.
A fresh build lands in `src-tauri\target\release\bundle\nsis\`.

The copy in this folder on the PC is the source of truth. A copy kept in the cloud
or in a chat can be older than this one, so always merge an update into these files,
never extract it over them (that nearly happened with the tabs and terminals update).

How to log a change: add a line under **Unreleased** as you work. When an installer
is built, rename **Unreleased** to the version number and date, and start a new
**Unreleased** above it. Bump the version in all three files at once: `package.json`,
`src-tauri\Cargo.toml` and `src-tauri\tauri.conf.json`.

---

## Planned
See [ROADMAP.md](ROADMAP.md): the move to GitHub, feedback and issues, automatic
update notices, user feedback to fix, and the text editor tab.

## Decisions and known limits
- **No automatic syncing between a terminal and the folder pane.** This was left out
  on purpose, so moving around in one never changes the other by accident. Use
  **Show folder** and **cd here** in the terminal header instead.
- **"cd here" doesn't work in WSL Linux terminals** yet, because the app can't tell
  when a command is running there.
- **Restored terminals** reopen the shell in its last folder, but programs that were
  running in them (dev servers, etc.) aren't restarted.
- **No web browser tab.** It was considered and left out. Only the WebView2 (Edge)
  engine could be embedded, at about 100 MB per tab, and with limits on drawing
  menus over it.
- **Ctrl+C doesn't stop `uvicorn --reload`** and some other dev servers on Windows.
  This is a known Windows issue with how those programs handle Ctrl+C. Use the
  terminal's **Stop** button.
- **A normal start takes about 0.7 s at best,** because Windows has to start the
  WebView2 engine. "Keep ready in the background" avoids this (about 0.03 s).

## Unreleased
- Project moved to git. Added ROADMAP.md. Installers and zips are left out of the
  repository and will go on GitHub Releases.

## 0.4.0 (2026-12-16): faster start

Installer: `installer\Column Explorer_0.4.0_x64-setup.exe` (also in `src-tauri\target\release\bundle\nsis\`)

### Start-up times (measured on this PC, launch → first folder drawn)
| | 0.3.1 | 0.4.0 |
| --- | --- | --- |
| Normal start (4 runs) | 964, 859, 1023, 791 ms (about **0.91 s**) | 884, 736, 747, 766 ms (about **0.78 s**) |
| Opening while kept ready in the background (3 runs) | not available | 27, 38, 31 ms (about **0.03 s**) |
| Main JavaScript loaded at start | 712 KB | 348 KB |

The remaining ~0.7 s of a normal start is mostly Windows starting the WebView2 (Edge)
engine. Only "Keep ready in the background" avoids that. These runs came right after
other runs, so a first start after a reboot is slower in both versions.

### Added
- **Settings → Start-up → "Keep ready in the background"** (off by default). It
  starts the app hidden when you sign in to Windows, adds a tray icon (click it to
  open, right-click for Quit), and makes closing the window hide it instead of
  quitting. Next to the option, Settings shows the times measured on this PC (normal
  start, opening from the background, time saved) and the memory the app uses now.
- **Only one copy of the app runs.** Starting it again (Start menu, Ctrl+Alt+E,
  "Open in Column Explorer") shows the running window, and a folder passed in opens
  there as a new tab. "Open in new window" now opens a window in the same app, at once.
- **Start-up timing:** each start's time is kept (the last 5 normal starts and the
  last 5 opens from the background) for Settings. Set the environment variable
  `COLUMN_EXPLORER_PERF_LOG` to a file path to also log every measurement to it.

### Changed
- The first folder no longer waits for the drives, cloud folders and terminal list.
  The sidebar draws last time's lists at once, then refreshes them.
- Each drive is asked for its name and size on its own thread. A drive that takes
  longer than 1.5 s (sleeping USB, card reader, offline network drive) is listed
  without its name and size instead of holding up the others.
- Folder listing, drives, Quick Access, file info and the shell list now run off
  the window's main thread, so they no longer queue behind each other or freeze
  the window.
- The terminal, search, settings and shortcuts code loads when first needed. The
  terminal code also loads in the background 1.5 s after start, so the first
  terminal still opens at once.

### Technical
- New: `src-tauri/src/background.rs` (sign-in entry, tray, single instance, new
  windows), `src-tauri/src/perf.rs` (timings and memory), `src/perf.ts`.
- Cargo: `tray-icon` feature, `tauri-plugin-single-instance`, and the Windows
  features `Win32_System_SystemInformation` and `Win32_System_ProcessStatus`.
- The sign-in entry is the value "Column Explorer" under
  `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`. The uninstaller removes it.
- Capabilities now also cover the `win-*` windows.
- Backup of the files from before this version:
  `..\column-explorer-backup-before-0.4.0\`
- Checks: `npx tsc --noEmit` and `cargo check` passed, and the release build
  succeeded. I tested the hidden start, the second start (it hands over and exits)
  and opening from the background. I haven't clicked through the tray icon or the
  Settings panel by hand yet.

## 0.3.1 (2026-12-16): tabs and terminals

Installer: `installer\Column Explorer_0.3.1_x64-setup.exe` (also in `src-tauri\target\release\bundle\nsis\`)

### Added
- **Tab names:** terminal tabs name themselves after the running command
  (`npm run dev`) or the folder. Folder tabs show the folder name.
- **Renaming tabs:** double-click a tab, press Shift+F2, or right-click → Rename tab.
  F2 on its own still renames the selected file or folder.
  A renamed tab keeps its name until you choose "Use automatic name".
- **Tab colours:** right-click → Tab colour. This adds a coloured top line and a dot.
- **Pinned tabs:** they stay on the left, and Ctrl+W or middle-click won't close them.
- **Session restore:** tabs, split screen, names, colours and pins come back at the
  next start. Restored terminals start one at a time, beginning with the tab on screen.
- **Terminal profiles:** saved presets with a shell, starting folder, colour scheme
  and name. Find them under ⚙ in the top bar, the ▾ next to +, or the right-click
  Terminal menu.
- **Terminal colour schemes:** right-click a terminal tab → Colour scheme. There are
  6 schemes, plus "Match app theme".
- **Shell icons on tabs:** PowerShell, Command Prompt, Linux (WSL), and a globe for ssh.
- **A second window starts fresh:** only the first window restores the saved session.
- **Terminal header buttons:** "Show folder", "cd here" (only while the shell waits
  at its prompt), new tab here, and split here.
- **Stop button:** force-stops a program that ignores Ctrl+C (such as uvicorn
  `--reload`) and leaves the shell open.
- **Ctrl+\` from a terminal:** opens another terminal in the split. Ctrl+Shift+\`
  opens one in a new tab.

### Fixed
- The + (new tab) button now shows when a terminal tab is selected. The ▾ next to
  it opens a terminal or profile.
- Ctrl+C couldn't stop a dev server. The new Stop button handles this.

### Technical
- New files: `src/session.ts`, `src/termTitle.ts`, `src/terminalSchemes.ts`,
  `src/components/SettingsPanel.tsx`.
- Rust: `terminal.rs` adds the PowerShell/cmd prompt hook (shell integration, can be
  turned off in Settings) and `term_stop_children`. `Cargo.toml` adds the
  `Win32_System_Diagnostics_ToolHelp` feature.
- The update zip was made from an older copy of the app, so I merged it by hand
  instead of overwriting. Kept from the newer code: folder watching, drive space
  bars, the window at 60% of the screen, search by file type, zip and PDF search,
  and the 15 Dec icons.
- Backup of the files from before the merge:
  `..\column-explorer-backup-before-0.3.0\`
- Checks: `npx tsc --noEmit` passed, `cargo check` passed.

---

## 0.3.0 (2026-12-15)
- Folder watching: open folders and the sidebar drives update by themselves.
- Drive used-space bars. Rename a drive from the sidebar.
- Each folder remembers its own sort order.
- Search: Type filter, results grouped by type, and contents search in Word, Excel,
  PowerPoint and PDF. Uses Windows Search where available.
- The window opens centred at 60% of the screen. Large folders draw only visible rows.
- New app icon.

## 0.2.2 (2026-11-30)
- Fixes after 0.2.1 (details not recorded).

## 0.2.1 (2026-11-30)
- Fixes after 0.2.0 (details not recorded).

## 0.2.0 (2026-11-30)
- Second release (details not recorded).

## 0.1.0 (2026-11-29)
- First release: column view file explorer built with Tauri.
