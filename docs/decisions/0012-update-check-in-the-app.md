# 0012. The app checks GitHub for updates

Status: accepted
Date: 2026-12-19
Issue: #2

## Context
Users did not know when a new version was out. They had to visit GitHub Releases and install by hand.
Decision 0011 gives each release signed update files and a `latest.json`.
Until now the app sent no network requests (README "Privacy").
The owner approved a clickable mockup of the notice and of Settings → Updates.

## Options
### A. No check: a link to GitHub Releases in Settings
- Pros: no network request.
- Cons: most users never look. Old versions with known problems stay in use.

### B. The app checks, and installs only when the user chooses
- Pros: users learn about a new version within a day. One select installs it. The signature is checked first.
- Cons: one web request a day to GitHub. More code with install rights.

### C. The app installs updates without asking
- Pros: everyone is on the newest version.
- Cons: a restart can stop work in a terminal. The user loses control.

## Decision
Option B, with the plugin `tauri-plugin-updater` (`src-tauri/src/updates.rs`, `src/updates/`):
- Checks are on by default. Settings → Updates turns them off.
- The main window checks 5 seconds after start-up, then at most once a day while the app stays open.
  Other windows check only when the user selects Check now.
- A check is one HTTPS request for `latest.json` on GitHub Releases. GitHub sees the IP address, as for any web page.
  The app sends no data about the user, the PC or its files.
- The check runs in Rust. The UI gets only the version and the notes. The Content Security Policy does not change.
- Nothing is downloaded until the user selects Install. The plugin checks the signature against the public key in `tauri.conf.json`. A file with a bad signature is never run.
- Before the install, the app asks if terminals are open: the restart closes them.
- The installer runs in passive mode: a small progress window, no questions. Then the app starts again.
- "Later" hides the notice until the next start or the next daily check. "Skip this version" hides it for that version only.
- A development build downloads and checks, but does not install.
- The notes in `latest.json` are the changelog section. The app shows them as text only: no HTML from the notes.

## Effects
- README "Privacy" names the check.
- New licence ISC for the HTTPS code (decision 0004).
- The updater restarts the app with the same arguments. With "Keep ready in the background", that is `--background`.
  A marker file in the app's data folder makes the window show at that first start.
- 0.5.0 and older have no update check. Their users install 0.6.0 by hand once.
- Losing the signing key stops all updates (decision 0011).
