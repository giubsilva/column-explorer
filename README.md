# Column Explorer

A Windows file explorer built around a column view: click a folder and its
contents open in a new column to the right. Built with Tauri 2, React and
TypeScript, with a small Rust layer for disk access.

![Column Explorer: folders open in columns, photo and text previews, type to filter, search everywhere, a photo gallery, the details view, the right-click menu, split screen and the light theme](docs/media/demo.gif)

The demo shows made-up folders and files.

## Install

1. Go to [Releases](https://github.com/giubsilva/column-explorer/releases).
2. Download `Column Explorer_X.Y.Z_x64-setup.exe` from the newest release.
3. Run it. The app installs for your Windows account only, so it needs no admin rights.

The installer is not code-signed yet. Windows SmartScreen can show "Windows protected your PC".
Select **More info**, then **Run anyway**.

Requires Windows 10 or 11 (64-bit).
## Using it

| Action | How |
| --- | --- |
| Open a folder in the next column | Click it, or press → |
| Move up and down / back a column | ↑ ↓ / ← |
| Open a file in its default app | Double-click or Enter |
| Rename | F2 |
| New folder | Ctrl+Shift+N |
| Move to Recycle Bin | Delete |
| Delete permanently (asks first, can't be undone) | Shift+Delete |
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

## Editing text files

Right-click a text file and select **Edit in tab**, or use **Edit in tab** in the preview.
The file opens in its own tab. Save with Ctrl+S; Ctrl+F finds text. A dot on the tab shows
unsaved changes, and the app asks before such a tab closes.

- The file keeps its encoding (UTF-8 or UTF-16) and its line endings (CRLF or LF).
- If another program changes or deletes the open file, a bar says so: **Reload** reads it
  again, **Keep my version** keeps your text. A save never replaces another program's
  changes without asking.
- Closing the window, Quit in the tray and installing an update ask about unsaved changes first.
- Editor tabs reopen at the next start (Settings → Reopen my tabs). The app reads each file
  again; it never stores your text.
- Files over 5 MB, read-only files and files in an older encoding open read-only.
  Files over 50 MB open only in their default app.
- Settings → **Open text files in a tab** makes double-click open .txt, .md, .json and .log
  files in a tab. It is off at first, so double-click opens the default app.

## Known limits

- A terminal and the folder pane don't follow each other. Use **Show folder** and **cd here** in the terminal header.
- **cd here** doesn't work in WSL Linux terminals yet.
- Restored terminals open in their last folder. Programs that ran in them (dev servers and so on) don't restart.
- There is no web browser tab.
- Ctrl+C doesn't stop `uvicorn --reload` and some other dev servers on Windows. Use the terminal's **Stop** button.
- A normal start takes about 0.7 s, because Windows has to start the WebView2 engine. "Keep ready in the background" avoids this.

The reasons are in [docs/decisions/](docs/decisions/0003-earlier-product-decisions.md).

## Privacy

The app sends no data anywhere. It has no tracking, no account and no ads.
It reads network drives only when you open them.

Once a day the app asks GitHub if a newer version is out. GitHub sees your IP address, as for any web page, but the app sends nothing about you, your PC or your files.
It downloads an update only when you select **Install and restart**, and it installs it only if its signature matches.
To turn the check off, go to **Settings → Updates**.

## Feedback and bugs

- Found a bug or have an idea? [Open an issue](https://github.com/giubsilva/column-explorer/issues/new/choose). You can write in any language.
- Have a question, or want to share what you think? Write in [Discussions](https://github.com/giubsilva/column-explorer/discussions).
- In the app, open Settings and go to **About and feedback**. "Report a problem" opens the bug form with your app and Windows versions filled in. The app sends nothing by itself: you see the form and decide to post it.
- Found a security problem? Read [SECURITY.md](SECURITY.md). Don't open a public issue.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, workflow and checks.
Planned work: [ROADMAP.md](ROADMAP.md). Changes in each version: [CHANGELOG.md](CHANGELOG.md).

## Licence

[MIT](LICENSE)