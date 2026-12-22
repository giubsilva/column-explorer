# Changelog

All changes that users can see, newest version first.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [semantic versioning](https://semver.org).

To find one version, search for `^## `. Do not read the whole file.
Planned work is in [ROADMAP.md](ROADMAP.md). Reasons for decisions are in [docs/decisions/](docs/decisions/).
Entries for 0.4.0 and older keep their original wording.

## [Unreleased]

## [0.8.0] - 2026-12-21: colours and editing for code files

### Added
- Code files opened with **Edit in tab** now have colours: JavaScript, TypeScript, Python, Rust, C, C++, C#, Java, Go, HTML, CSS, XML, YAML, TOML, INI, PowerShell and SQL. Code blocks in Markdown files get colours too. The status line shows the language. Double-click still opens code files in their default app. (#106)
- Basic code editing in the editor tab: Tab and Shift+Tab indent and outdent lines, new lines keep the indent, brackets and quotes close by themselves, Ctrl+/ comments lines, and Ctrl+Shift+[ and Ctrl+Shift+] fold and unfold code blocks. To move out of the text with Tab, press Ctrl+M (the status line shows "Tab moves focus"), or press Esc and then Tab. (#106)

### Fixed
- Files that end in `.markdown` now open in the editor tab, like `.md` files. Right-click shows **Edit in tab**, and double-click opens them in a tab when that setting is on. Search also lists them under **Text & code**. (#105)

## [0.7.0] - 2026-12-20: text editor tab

### Added
- Edit text files in a tab. Right-click a text file and select **Edit in tab**, or use the button in the preview. Save with Ctrl+S. A dot on the tab shows unsaved changes, and the app asks before such a tab closes. (#4)
- The editor keeps each file's encoding and line endings. If another program changed the file after you opened it, the app asks before it replaces those changes. Files over 5 MB, read-only files and files in an older encoding open read-only. (#4)
- Settings → Text files → **Open text files in a tab**: double-click opens .txt, .md, .json and .log files in an editor tab. It is off at first. (#4)
- An open editor tab notices when another program changes or deletes its file. A bar offers **Reload** or **Keep my version**. (#4)
- Editor tabs reopen at the next start, with "Reopen my tabs" on. The app reads the file again; it never stores the text. (#4)
- Unsaved changes are never lost by closing the window, Quit in the tray or installing an update: the app asks first. (#4)

### Fixed
- The sidebar now shows the personal OneDrive when a work or school OneDrive is also signed in. Before, only the work or school one showed. (#100)
- Some views no longer show old content for one frame: a restored tab shown for the first time, the search results after you change the search, the path box after you move, and the preview after you pick another file. (#24)

### Changed
- The app now includes the full licence text of each package its window uses (`third-party-licenses.md`). The window's code is also a little smaller. (#25)

## [0.6.0] - 2026-12-19: update notices

From this version on, the app updates itself when you choose. Versions 0.5.0 and older can't: install 0.6.0 by hand once.

### Added
- The app tells you when a new version is out. A note at the bottom of the window offers What's new, **Install and restart**, Later and Skip this version. Nothing is downloaded until you choose to install, and the update is installed only if its signature matches. If terminals are open, the app asks first, because the restart closes them. After the update, a one-time note says so. (#2)
- Settings has a new **Updates** section: turn automatic checks on or off, select **Check now**, and see your version and when the app last checked. A skipped version can still be installed there. (#2)

### Changed
- Each release is now built on GitHub from the published source code, and its installer and update files are signed. Before, the installer was built on the owner's PC. (#2)

## [0.5.0] - 2026-12-19: safer copies, screen readers, feedback

The first release on [GitHub Releases](https://github.com/giubsilva/column-explorer/releases).

### Added
- Questions and general feedback now have their own place: GitHub Discussions. The new-issue page and the README link to it. (#6)
- Project files for contributors: CONTRIBUTING, Code of Conduct, security policy, issue and pull request forms, architecture notes, glossary and decision records.
- Screen readers now hear the file lists. Each column is a list named after its folder, and it tells which items are selected and the position of each item ("3 of 12"). The details view is a table: it tells the sort order of each column. An empty folder or an error is read as the list's description. (#34)
- Screen readers now follow the keyboard in the file lists: when you move with the arrow keys, you hear each item. The "See all" photo grid is read as a list, and it tells which photo is shown. (#68)
- Screen readers now hear the tab bar as tabs, with each tab's name and which tab is open. Pinned tabs, which show no title, also have a name. (#34)
- Screen readers now say the name of each text box: the box to rename a file or folder ("Name"), the box to rename a tab ("Tab name") and the search box ("Search for"). The search panel's Clear button and its busy sign also have names. (#34)
- Shift+Delete deletes the selected items permanently, without the Recycle Bin, as in Windows Explorer. It always asks first, and the question starts on Cancel, so Enter alone never deletes. Shift+right-click an item to find "Delete permanently" in its menu. A folder link (junction or symbolic link) loses only the link: the folder it points to stays. (#47)
- Send feedback from the app: Settings has a new "About and feedback" section with the app and Windows versions, and buttons to report a problem, suggest an idea or ask a question. Each opens the GitHub page in your browser. A problem report has the versions filled in. The app sends nothing by itself: you see the page and decide to post it. The keyboard shortcuts panel (Ctrl+K) also has "Report a problem". (#6)

### Changed
- Delete now asks in the app's own dialog, which screen readers read, instead of a plain browser box. It starts on "Move to Recycle Bin", so Enter still confirms, and Esc cancels. When any confirm dialog closes, the keyboard goes back to where it was. (#34)
- With many tabs open, the + and ⌄ buttons stay in view after the tabs. Before, they scrolled away with the tabs. The Tab key no longer stops on each tab's × button: select it with the mouse, or press Ctrl+W. (#34)
- The source code is now public on GitHub under the MIT licence. Installers will be published on GitHub Releases.
- The README now covers install, known limits, privacy and feedback. Developer setup moved to CONTRIBUTING.

### Fixed
- Mapped network drives now show their names in the sidebar, as in Windows Explorer: the name you gave the drive, or else the shared folder and its server, such as "photos (\\nas)". Before, each one showed as "Network drive". Point to a network drive to see its full path. You can also rename a network drive from its right-click menu. The new name is kept on this PC, and Windows Explorer shows it too. The app never contacts the server to get or change these names, so an offline drive doesn't slow down the sidebar. (#5)
- Moving a large folder to the Recycle Bin no longer freezes the window while Windows works on it.
- With more tabs than fit, you can now reach every tab. ‹ › arrows appear at the ends of the tabs, the mouse wheel scrolls them, and the open tab always scrolls into view. Before, the hidden tabs could only be reached with a touchpad or Shift and the wheel.
- Copying a folder that contains a folder link (a junction or symbolic link) now copies the link itself, pointing to the same place, as Windows' `robocopy` does. Before, the copy followed the link: a link back to a folder above made many nested copies, and a link to a large folder copied all of it. (#31)
- Pasting a folder into itself is refused also when the path is spelled another way (forward slashes, a short name, a folder link or a `subst` drive). Before, this could close the app. (#31)
- A copy of very deeply nested folders stops with a message instead of closing the app. (#31)
- In the column view, → now also moves into an empty folder, so Ctrl+V and Ctrl+Shift+N work there with the keyboard only. Before, they acted on the folder above.
- Bigger and smaller text or icons no longer jump to the smallest size when the saved size is larger than the largest choice. (#32)

### Security
- The window now has a Content Security Policy: only the app's own scripts run, and nothing loads from the internet. The window may use fewer Tauri functions. (#22)
- New file names are checked the same way as folder names and renames. Windows' reserved names (CON, NUL, COM1, …) and names that end with a dot are refused.
- Instant search: the helper that runs with admin rights now keeps all its files in its own folder under Program Files, which only admins can change, and starts Windows programs by their full path. Select **update** in the search footer once to install the new helper. (GHSA-6jqv-78f7-82xm, GHSA-5fm5-98wr-r5h6)
- Uninstalling the app now also turns instant search off and removes its helper. If that step is skipped, the helper removes itself at the next sign-in. (GHSA-3qjq-ww99-vvj7)
- Updated the JSON library (serde_json 1.0.157) for three published advisories: RUSTSEC-2026-0649, RUSTSEC-2026-0650 and RUSTSEC-2026-0659. Also updated crates whose versions were withdrawn (serde, pin-project-lite, sha2).
## [0.4.0] - 2026-12-16: faster start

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

## [0.3.1] - 2026-12-16: tabs and terminals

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

## [0.3.0] - 2026-12-15
- Folder watching: open folders and the sidebar drives update by themselves.
- Drive used-space bars. Rename a drive from the sidebar.
- Each folder remembers its own sort order.
- Search: Type filter, results grouped by type, and contents search in Word, Excel,
  PowerPoint and PDF. Uses Windows Search where available.
- The window opens centred at 60% of the screen. Large folders draw only visible rows.
- New app icon.

## [0.2.2] - 2026-11-30
- Fixes after 0.2.1 (details not recorded).

## [0.2.1] - 2026-11-30
- Fixes after 0.2.0 (details not recorded).

## [0.2.0] - 2026-11-30
- Second release (details not recorded).

## [0.1.0] - 2026-11-29
- First release: column view file explorer built with Tauri.
