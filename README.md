# Column Explorer

A Windows file explorer built around a column view: click a folder and its
contents open in a new column to the right. Built with Tauri 2, React and
TypeScript, with a small Rust layer for disk access.

## One-time setup (Windows)

1. **Visual Studio C++ Build Tools**: install from
   https://visualstudio.microsoft.com/visual-cpp-build-tools/ and tick
   "Desktop development with C++".
2. **Rust**: install from https://rustup.rs (accept the defaults).
3. **Node.js LTS**: from https://nodejs.org (skip if `node -v` already works).
4. WebView2 is already part of Windows 10/11.

Open a new terminal after installing so the tools are on your PATH.

## Run it

```powershell
cd "file-explorer"
npm install
npm run tauri dev
```

The first `tauri dev` compiles the Rust side and takes a few minutes; after
that it starts in seconds and React changes reload live.

To build an installer: `npm run tauri build` (output in
`src-tauri/target/release/bundle/`).

## Using it

| Action | How |
| --- | --- |
| Open a folder in the next column | Click it, or press → |
| Move up and down / back a column | ↑ ↓ / ← |
| Open a file in its default app | Double-click or Enter |
| Rename | F2 |
| New folder | Ctrl+Shift+N |
| Move to Recycle Bin | Delete |
| Back / Forward / Up | Alt+← / Alt+→ / Alt+↑ |
| Go to a path | Ctrl+L, type it, Enter |
| Filter the current folder | Ctrl+F |
| Show hidden files | Ctrl+H |
| Refresh | F5 |

Right-click an item for Open, Show in Windows Explorer, Copy path, Rename,
Pin to sidebar and Move to Recycle Bin. Pinned folders, the theme and the
hidden-files setting are remembered between runs.

Sort (toolbar or Alt+S, or a column header in Details) sorts only the selected
column. Each folder remembers its own sort order; a folder never sorted uses
the default.

Open folders update by themselves when files change outside the app (a
download, another program), and drives appear and disappear in the sidebar as
USB sticks are plugged in or removed. Each local and USB drive shows a used-space
bar (orange from 85% full, red from 95%). Right-click a sidebar item for Expand,
Open in new tab or window, Pin, New, Properties and Windows' full menu; drives
also get Format, Eject, Pin to Start (from Windows' own menu) and Rename.

The window opens at 60% of the screen, centred. Folders with more than 300
items draw only the rows in view, so very large folders open and scroll quickly.

### Search (Ctrl+Shift+F)

- **Where:** this folder, the whole drive, or every drive (Alt+1/2/3).
- **Words** match in any order; `"words in quotes"` must appear together, as typed.
- **Type** (before searching): only PDF, Excel, Word, … files. Faster, and the
  results aren't crowded out by other files.
- **Results** are grouped by type, A to Z (Other last), best match first. The
  chips above them show one type, then one extension of it (Excel → .csv).
- **Contents** (Alt+C) also looks inside files: text and code, Word, Excel,
  PowerPoint and PDF (with the page). Where Windows Search indexes the folder
  (Documents, Desktop, …) the answer comes from its index at once; elsewhere the
  app reads the files itself, skipping build and cache folders (node_modules,
  .git, folders marked as caches). Old .doc/.xls/.ppt files and scanned PDFs are
  only found through Windows Search.
- **Instant search** (button in the footer) indexes NTFS drives for names, the
  way Everything does; it asks for admin rights once. "update" appears when the
  app has a newer version of it.

## Tabs and terminals

| Action | How |
| --- | --- |
| Rename a tab (locks the name) | Double-click it, Shift+F2, or right-click → Rename tab |
| Back to the automatic name | Right-click → Use automatic name (or rename to nothing) |
| Tab colour, pin, terminal colour scheme | Right-click the tab |
| New terminal or profile | ▾ next to the + button |
| Terminal profiles, session and shell-integration settings | ⚙ in the top bar |

Terminal tabs name themselves after the running command (`npm run dev`) or the
folder, using a small prompt hook in PowerShell and Command Prompt (Settings can
turn it off). In the terminal header, **Show folder** shows the terminal's folder in
the file pane, and **cd here** moves the terminal to the file pane's folder. It only
works while the shell waits at its prompt, so it never types into a running program.

Tabs, split screen, names, colours and pins are restored at the next start. Pinned
tabs stay on the left and Ctrl+W / middle-click don't close them. Restored
terminals start in their last folder: the visible ones right away, the others one
by one in the background.

## Project layout

```
src/                     React UI
  App.tsx                state: columns, history, keyboard, actions
  components/            Sidebar, Toolbar, ColumnView, DetailsView, SearchPanel,
                         Preview, ContextMenu, TabBar, TerminalPane, SettingsPanel
  session.ts             saves and restores tabs between runs
  termTitle.ts           terminal tab titles from the shell
  api.ts                 typed calls into Rust
  paths.ts               Windows path helpers
  folderSort.ts          each folder's remembered sort order
  fileTypes.ts           file types for search (filter and result groups)
  windowed.ts            long lists draw only the rows in view
src-tauri/
  src/fs_commands.rs     list folders, drives, rename, new folder, Recycle Bin
  src/places.rs          sidebar places, drives (size, free space, rename)
  src/watch.rs           folder and drive change notices
  src/search/            search: instant index (helper, ntfs), drive cache
                         (crawl), folder walk (walk), Windows Search (wsearch),
                         documents (docs: Word, Excel, PowerPoint, PDF)
  tauri.conf.json        window and security settings
  capabilities/          what the UI is allowed to call
```
